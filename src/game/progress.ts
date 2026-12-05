// Saves found places and stamps to the game's API (Cloudflare D1), so they
// survive a cleared browser. The browser keeps its own copy too and stays
// the source of truth while offline; the two are merged (progress only
// grows). Players start as guests: a random id kept in this browser. Once
// they save into an account (account.ts), the id is the account's player,
// and only their signed-in session can use it.
import { useEffect, useRef } from 'react'

// Not 'japango.player': the saved character (avatar.ts) took that name,
// and overwrote the id with itself. An id still kept there moves over.
const KEY = 'japango.playerId'
const OLD_KEY = 'japango.player'
const UUID = /^[0-9a-f-]{36}$/

export function playerId() {
  try {
    let id = localStorage.getItem(KEY)
    const old = localStorage.getItem(OLD_KEY)
    if (!id && old && UUID.test(old)) {
      id = old
      localStorage.setItem(KEY, id)
    }
    if (!id || !UUID.test(id)) {
      id = crypto.randomUUID()
      localStorage.setItem(KEY, id)
    }
    return id
  } catch {
    return null
  }
}

/** The account's player id, after signing in (account.ts). Tells the game
 *  to load what that player has saved (japango:player). */
export function setPlayerId(id: string) {
  if (!UUID.test(id)) return
  try {
    if (localStorage.getItem(KEY) === id) return
    localStorage.setItem(KEY, id)
  } catch {
    return
  }
  window.dispatchEvent(new Event('japango:player'))
}

interface Saved {
  found: string[]
  stamps: string[]
}

async function call(init?: RequestInit): Promise<Saved | null> {
  const id = playerId()
  if (!id) return null
  try {
    const res = await fetch(init ? '/api/progress' : `/api/progress?player=${id}`, init)
    if (!res.ok || !res.headers.get('content-type')?.includes('json')) return null
    return (await res.json()) as Saved
  } catch {
    return null // no API here (local dev) or offline: the browser copy is enough
  }
}

/** Merges saved progress in once at start, then saves whenever it grows. */
export function useProgressSync(found: Set<string>, stamps: Set<string>, merge: (saved: Saved) => void) {
  const ready = useRef(false)
  const mergeRef = useRef(merge)
  mergeRef.current = merge

  useEffect(() => {
    const load = () =>
      call().then((saved) => {
        if (saved) mergeRef.current(saved)
        ready.current = true
      })
    void load()
    // Signed in: the account's player is loaded and merged in too.
    window.addEventListener('japango:player', load)
    return () => window.removeEventListener('japango:player', load)
  }, [])

  const size = found.size + stamps.size
  useEffect(() => {
    if (!ready.current || size === 0) return
    const id = playerId()
    if (!id) return
    // A little delay so a burst of finds goes up as one save.
    const t = setTimeout(
      () =>
        void call({
          method: 'PUT',
          headers: { 'content-type': 'application/json' },
          body: JSON.stringify({ player: id, found: [...found], stamps: [...stamps] }),
        }),
      1500,
    )
    return () => clearTimeout(t)
  }, [size, found, stamps])
}
