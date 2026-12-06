import { create } from 'zustand'
import { persist } from 'zustand/middleware'
import { canStore, keptIn } from './local'

// Who is playing in this browser: a guest's random id, or the account's
// player after signing in (account.ts). Anything that loads per player
// reads it with usePlayer(s => s.id), so a switch to the account's player
// reloads it by itself.

const UUID = /^[0-9a-f-]{36}$/
// Not 'japango.player': the saved character (avatar.ts) took that name,
// and overwrote the id with itself. An id still kept there moves over.
const KEY = 'japango.playerId'
const OLD_KEY = 'japango.player'

interface PlayerState {
  id: string | null
}
export const usePlayer = create<PlayerState>()(
  persist(() => ({ id: null }), keptIn<PlayerState>({ id: { key: KEY, read: (r) => (UUID.test(r) ? r : undefined), write: (v) => v } })),
)

// A new guest (only where the browser can keep the id; else no saving).
if (!usePlayer.getState().id && typeof window !== 'undefined' && canStore()) {
  const old = localStorage.getItem(OLD_KEY)
  usePlayer.setState({ id: old && UUID.test(old) ? old : crypto.randomUUID() })
}

/** This browser's player id (null: this browser can't keep one). */
export const playerId = () => usePlayer.getState().id

/** The account's player id, after signing in. */
export function setPlayerId(id: string) {
  if (UUID.test(id)) usePlayer.setState({ id })
}
