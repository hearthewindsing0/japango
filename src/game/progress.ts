// Saves found places to the game's API (Cloudflare D1), so they
// survive a cleared browser. The browser keeps its own copy too and stays
// the source of truth while offline; the two are merged (progress only
// grows). Players start as guests: a random id kept in this browser. Once
// they save into an account (account.ts), the id is the account's player,
// and only their signed-in session can use it.
import { mutationOptions, queryOptions } from '@tanstack/react-query'
import { create } from 'zustand'
import { persist } from 'zustand/middleware'
import { queryClient, runMutation } from '../query/client'
import { getJson, sendJson } from '../query/http'
import { keptIn, type Field } from '../state/local'
import { playerId } from '../state/player'

// ---- This browser's copy ----

interface Progress {
  /** Places found. */
  found: Set<string>
}

const ids = (key: string): Field<Set<string>> => ({
  key,
  read: (r) => {
    try {
      const v = JSON.parse(r)
      return Array.isArray(v) ? new Set(v.filter((x) => typeof x === 'string')) : undefined
    } catch {
      return undefined
    }
  },
  write: (v) => JSON.stringify([...v]),
})

/** Places found, kept in this browser. (Old saves may still hold a
 *  japango.stamps list from the stamp rally; it's left alone, unused.) */
export const useProgress = create<Progress>()(persist(() => ({ found: new Set<string>() }), keptIn<Progress>({ found: ids('japango.found') })))

/** Walked up to a discovery. True when it's newly found. */
export function discover(id: string) {
  const { found } = useProgress.getState()
  if (found.has(id)) return false
  useProgress.setState({ found: new Set(found).add(id) })
  saveSoon()
  return true
}

/** Progress only grows: the server's copy adds to this one. */
function mergeSaved(saved: Saved) {
  const { found } = useProgress.getState()
  useProgress.setState({ found: new Set([...found, ...(saved.found ?? [])]) })
}

export interface Saved {
  found: string[]
}

/** What the server has for this player. */
export const progressQuery = (player: string) =>
  queryOptions({
    queryKey: ['progress', player],
    queryFn: ({ signal }) => getJson<Saved>(`/api/progress?player=${player}`, { signal }),
    // No API here (local dev) or offline: the browser copy is enough.
    retry: 1,
  })

/** Saves progress; the server keeps the union. One save at a time, and
 *  saves made offline go up once the browser is back online. */
const saveProgress = (player: string) =>
  mutationOptions({
    mutationKey: ['progress', player, 'save'],
    scope: { id: `progress:${player}` },
    mutationFn: (p: Saved) => sendJson<Saved>('/api/progress', { player, ...p }, 'PUT'),
    retry: 2,
    onSuccess: (saved) => queryClient.setQueryData(progressQuery(player).queryKey, saved),
  })

let saveTimer: ReturnType<typeof setTimeout> | undefined

/** Saves in a moment, so a burst of finds goes up as one save. */
function saveSoon() {
  clearTimeout(saveTimer)
  saveTimer = setTimeout(() => {
    const player = playerId()
    const { found } = useProgress.getState()
    if (player && found.size) void runMutation(saveProgress(player), { found: [...found] }).catch(() => {})
  }, 1500)
}

/** At start, and after switching to the account's player: brings in what
 *  the server has, and sends up what only this browser has. */
export async function syncProgress() {
  const player = playerId()
  if (!player) return
  try {
    mergeSaved(await queryClient.fetchQuery(progressQuery(player)))
  } catch {
    // No API here (local dev) or offline: the browser copy is enough.
  }
  saveSoon()
}
