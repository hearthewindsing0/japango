// The browser side of the カエルカード (KAERU card), the game's tap-to-pay
// IC card (worker/card.ts). One shared store: the card window, the ticket
// gates and the bar all read and pay through it.
//
// The Worker holds the real balance. The gates need an answer at once
// (open or not, this very step), so they decide from the balance last
// heard and pay in the background; the Worker's answer then corrects it.
// Without the API (plain `vite` dev, offline) there's no card, and the
// gates just open.

import { useSyncExternalStore } from 'react'
import { FARE_YEN, type PackId } from './shop'

export interface CardLine {
  amount: number
  kind: 'starter' | 'charge' | 'pay' | 'refund' | 'move'
  item: string | null
  at: string
}

export interface CardView {
  number: string
  balance: number
  max: number
  history: CardLine[]
  packs: readonly { id: string; yen: number; cents: number; tag?: string }[]
  /** Stripe is set up, so the card can be charged. */
  canCharge: boolean
}

export type CardState =
  | { status: 'loading' }
  /** No API here (local dev) or it's down: playing without a card. */
  | { status: 'none' }
  | { status: 'ready'; card: CardView }

/** A tap at a reader: a gate, a register. For the reader's little screen. */
export interface Tap {
  id: number
  ok: boolean
  /** Yen taken (0 going out of the gates). */
  paid: number
  balance: number
  /** Short of this much (when !ok). */
  need?: number
  where: 'gate-in' | 'gate-out' | 'shop'
}

let state: CardState = { status: 'loading' }
let lastTap: Tap | null = null
let tapId = 0
const listeners = new Set<() => void>()
const emit = () => listeners.forEach((l) => l())
const subscribe = (l: () => void) => (listeners.add(l), () => void listeners.delete(l))

function set(card: CardView | null | undefined) {
  state = card ? { status: 'ready', card } : { status: 'none' }
  emit()
}

function tap(t: Omit<Tap, 'id'>) {
  lastTap = { ...t, id: ++tapId }
  emit()
}

export const useCard = () => useSyncExternalStore(subscribe, () => state)
export const useTap = () => useSyncExternalStore(subscribe, () => lastTap)
export const cardState = () => state

async function api<T>(path: string, body?: unknown): Promise<{ status: number; data: T | null }> {
  try {
    const res = await fetch(`/api/card${path}`, {
      method: body === undefined ? 'GET' : 'POST',
      credentials: 'same-origin',
      headers: body === undefined ? undefined : { 'content-type': 'application/json' },
      body: body === undefined ? undefined : JSON.stringify(body),
    })
    if (!res.headers.get('content-type')?.includes('json')) return { status: 0, data: null }
    return { status: res.status, data: (await res.json()) as T }
  } catch {
    return { status: 0, data: null }
  }
}

/** Finds this browser's card, or gets a new one. Resolves `true` when the
 *  card is brand new (with its starter yen). */
export async function loadCard(): Promise<boolean> {
  const got = await api<{ card: CardView | null }>('')
  if (!got.data) return set(null), false
  if (got.data.card) return set(got.data.card), false
  const made = await api<{ card: CardView; new?: boolean }>('', {})
  set(made.data?.card)
  return !!made.data?.new
}

export type PayResult = { ok: true; paid: number } | { ok: false; reason: 'low'; need: number; balance: number } | { ok: false; reason: 'offline' }

/** Pays for things by id (shop.ts). With no card here (offline, local
 *  dev) it says 'offline' and the caller decides; nothing is taken. */
export async function pay(items: string[]): Promise<PayResult> {
  if (state.status !== 'ready') return { ok: false, reason: 'offline' }
  const r = await api<{ ok?: boolean; paid?: number; card?: CardView; error?: string; balance?: number; need?: number }>('/pay', { items })
  if (r.data?.card) set(r.data.card)
  if (r.status === 200 && r.data?.ok) return { ok: true, paid: r.data.paid ?? 0 }
  if (r.status === 402) {
    if (state.status === 'ready' && r.data?.balance != null) set({ ...state.card, balance: r.data.balance })
    return { ok: false, reason: 'low', need: r.data?.need ?? 0, balance: r.data?.balance ?? 0 }
  }
  return { ok: false, reason: 'offline' }
}

/** Pays at a register and shows it on the reader. */
export async function payAtShop(items: string[]) {
  const r = await pay(items)
  const balance = state.status === 'ready' ? state.card.balance : 0
  if (r.ok) tap({ ok: true, paid: r.paid, balance, where: 'shop' })
  else if (r.reason === 'low') tap({ ok: false, paid: 0, balance: r.balance, need: r.need, where: 'shop' })
  return r
}

/** Ignore a held-down walk into a shut gate: one beep, not sixty. */
let lastNo = 0

/**
 * A ticket gate, as the player walks through a lane: may they pass?
 * Going in costs a ride (FARE_YEN), taken at once from the balance we
 * know and paid in the background. Coming out is free (the fare's paid).
 */
export function tapGate(station: string, inward: boolean): boolean {
  if (state.status !== 'ready') return true
  const card = state.card
  if (!inward) {
    tap({ ok: true, paid: 0, balance: card.balance, where: 'gate-out' })
    return true
  }
  if (card.balance < FARE_YEN) {
    const now = performance.now()
    if (now - lastNo > 1500) tap({ ok: false, paid: 0, balance: card.balance, need: FARE_YEN, where: 'gate-in' })
    lastNo = now
    return false
  }
  set({ ...card, balance: card.balance - FARE_YEN })
  tap({ ok: true, paid: FARE_YEN, balance: card.balance - FARE_YEN, where: 'gate-in' })
  void pay([`fare:${station}`])
  return true
}

const AT_KEY = 'japango.card.at'

/** Sends the player to Stripe Checkout for a pack. `at`: where they are
 *  ("x,y" or "x,y,z" underground), to put them back there after. Resolves
 *  with an error message if it couldn't start (else the page goes away). */
export async function startCharge(pack: PackId, at?: string): Promise<string | null> {
  const r = await api<{ url?: string; error?: string }>('/charge', { pack })
  if (r.data?.url) {
    try {
      if (at) sessionStorage.setItem(AT_KEY, at)
    } catch {
      // Back at the start, then.
    }
    window.location.assign(r.data.url)
    return null
  }
  if (r.data?.error === 'full') return 'That would put more on the card than it can hold.'
  return r.data?.error ?? 'Couldn’t reach the payment service.'
}

/** Back from Stripe Checkout: where the player was when they left (like
 *  ?at=), so the game can skip the title and put them back. */
export function chargeReturn(): string | null {
  if (!new URLSearchParams(location.search).has('card')) return null
  try {
    return sessionStorage.getItem(AT_KEY) ?? ''
  } catch {
    return ''
  }
}

/** Back from Stripe Checkout (?card=charged&session_id=...): adds the yen
 *  and tidies the address bar. Resolves with what happened, if anything. */
export async function finishCharge(): Promise<{ added: number } | 'cancelled' | 'pending' | null> {
  const url = new URL(window.location.href)
  const what = url.searchParams.get('card')
  if (!what) return null
  const session = url.searchParams.get('session_id')
  url.searchParams.delete('card')
  url.searchParams.delete('session_id')
  window.history.replaceState(null, '', url.pathname + url.search + url.hash)
  if (what === 'cancelled') return 'cancelled'
  if (what !== 'charged' || !session) return null
  const r = await api<{ paid?: boolean; added?: number; card?: CardView }>('/confirm', { session })
  if (r.data?.card) set(r.data.card)
  if (!r.data?.paid) return 'pending'
  // Already added (the webhook got there first): still say how much.
  const last = r.data.card?.history.find((h) => h.kind === 'charge')
  return { added: r.data.added || last?.amount || 0 }
}
