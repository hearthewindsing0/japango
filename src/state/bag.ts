import { create } from 'zustand'
import { store } from '../game/store'

// What the player carries: things people give them or they buy that let
// them do new things (a Japanese phone, a TASPO card, a borrowed
// umbrella...). Mini stories hand these out, and having one opens the next
// story (storylines design, "Mini stories"). A pocket, not a collection:
// no counts, no completion.
//
// Kept in IndexedDB (store.ts). Bought things are also on the KAERU card's
// server ledger, so they can be restored from there later.

export interface Item {
  id: string
  ja: string
  en: string
  /** When they got it (ms). */
  at: number
  /** Anything item-specific, e.g. the phone's number. */
  note?: string
}

interface BagState {
  items: Record<string, Item>
  loaded: boolean
}

export const useBag = create<BagState>(() => ({ items: {}, loaded: false }))

const saved = store<Item>('bag')

export const bagReady = (async () => {
  try {
    useBag.setState({
      items: Object.fromEntries(await saved.all()),
      loaded: true,
    })
  } catch {
    useBag.setState({ loaded: true })
  }
})()

export function give(item: Omit<Item, 'at'> & { at?: number }) {
  const it = { ...item, at: item.at ?? Date.now() }
  useBag.setState((s) => ({ items: { ...s.items, [it.id]: it } }))
  void saved.set(it.id, it).catch(() => {})
  return it
}

export function take(id: string) {
  useBag.setState((s) => {
    const items = { ...s.items }
    delete items[id]
    return { items }
  })
  void saved.delete(id).catch(() => {})
}

export const hasItem = (id: string) => !!useBag.getState().items[id]
