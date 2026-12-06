import { create } from 'zustand'
import { persist, type PersistStorage } from 'zustand/middleware'
import type { AiSettings } from '../game/ai'

// How the player talks to people on the street: their own key, if they
// connected one, and whether they said yes to paying by card once the free
// replies run out. Components read it with useTalkSettings(s => ...); code outside
// React uses useTalkSettings.getState().
interface TalkState {
  /** The player's own key. Lives only in this browser (localStorage), never on our server. */
  ownKey: AiSettings | null
  /** Yes to paying by card. Not saved: asked again on the next visit. */
  payByCard: boolean
  setOwnKey: (s: AiSettings | null) => void
  setPayByCard: (on: boolean) => void
}

type Saved = Pick<TalkState, 'ownKey'>
const KEY = 'japango.ai'

// Reads the older format too (the bare AiSettings), so connected keys stay connected.
const storage: PersistStorage<Saved> = {
  getItem: (name) => {
    try {
      const raw = JSON.parse(localStorage.getItem(name) ?? 'null')
      if (!raw) return null
      if ('state' in raw) return raw
      return { state: { ownKey: raw.key ? (raw as AiSettings) : null }, version: 0 }
    } catch {
      return null
    }
  },
  setItem: (name, value) => {
    try {
      if (value.state.ownKey) localStorage.setItem(name, JSON.stringify(value))
      else localStorage.removeItem(name)
    } catch {
      // Private window: works until the page closes.
    }
  },
  removeItem: (name) => {
    try {
      localStorage.removeItem(name)
    } catch {
      // ignore
    }
  },
}

export const useTalkSettings = create<TalkState>()(
  persist(
    (set) => ({
      ownKey: null,
      payByCard: false,
      setOwnKey: (ownKey) => set({ ownKey: ownKey?.key ? ownKey : null }),
      setPayByCard: (payByCard) => set({ payByCard }),
    }),
    { name: KEY, storage, partialize: (s) => ({ ownKey: s.ownKey }) },
  ),
)
