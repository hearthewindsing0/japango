import type { PersistOptions, PersistStorage } from 'zustand/middleware'

// For stores whose fields were each kept under their own localStorage key
// before Zustand (japango.muted = '1', japango.player = {...}). Each field
// stays under its old key, in its old format, so nobody's saved game is
// lost and nothing needs moving over.
//
//   create<Prefs>()(persist(() => ({ muted: false }), keptIn({ muted: flag('japango.muted') })))

/** How one field is kept: its key, and how to read and write its text. */
export interface Field<V> {
  key: string
  /** undefined: not usable, keep the store's starting value. */
  read: (raw: string) => V | undefined
  /** null: take the key away. */
  write: (v: V) => string | null
}

/** '1' or '0'. */
export const flag = (key: string): Field<boolean> => ({ key, read: (r) => r === '1', write: (v) => (v ? '1' : '0') })

/** A one-time hint: shown until the key says 'done'. */
export const hint = (key: string): Field<boolean> => ({ key, read: (r) => r !== 'done', write: (v) => (v ? null : 'done') })

/** JSON, checked on the way in. */
export const json = <V>(key: string, check: (v: unknown) => V | undefined): Field<V | null> => ({
  key,
  read: (r) => {
    try {
      return check(JSON.parse(r))
    } catch {
      return undefined
    }
  },
  write: (v) => (v == null ? null : JSON.stringify(v)),
})

type Fields<S> = { [K in keyof S]?: Field<S[K]> }

/** Persist options for a store kept field by field under the given keys. */
export function keptIn<S, F extends Fields<S> = Fields<S>>(fields: F): PersistOptions<S, Partial<S>> {
  const entries = Object.entries(fields) as [keyof S & string, Field<unknown>][]
  const storage: PersistStorage<Partial<S>> = {
    getItem: () => {
      const state: Partial<S> = {}
      for (const [k, f] of entries) {
        try {
          const raw = localStorage.getItem(f.key)
          const v = raw == null ? undefined : f.read(raw)
          if (v !== undefined) state[k] = v as S[typeof k]
        } catch {
          // No storage (private window): starting values.
        }
      }
      return { state, version: 0 }
    },
    setItem: (_, { state }) => {
      for (const [k, f] of entries) {
        try {
          const out = f.write(state[k])
          if (out == null) localStorage.removeItem(f.key)
          else if (localStorage.getItem(f.key) !== out) localStorage.setItem(f.key, out)
        } catch {
          // Not saved: fine for this visit.
        }
      }
    },
    removeItem: () => {
      for (const [, f] of entries) {
        try {
          localStorage.removeItem(f.key)
        } catch {
          // ignore
        }
      }
    },
  }
  return {
    // Only a label here: each field has its own key.
    name: entries.map(([, f]) => f.key).join('+'),
    storage,
    partialize: (s) => Object.fromEntries(entries.map(([k]) => [k, s[k]])) as Partial<S>,
  }
}

/** Can this browser keep anything (not a locked-down private window)? */
export function canStore() {
  try {
    localStorage.setItem('japango.probe', '1')
    localStorage.removeItem('japango.probe')
    return true
  } catch {
    return false
  }
}
