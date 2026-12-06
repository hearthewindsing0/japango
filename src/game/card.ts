// The browser side of the カエルカード (KAERU card), the game's tap-to-pay
// IC card (worker/card.ts). One shared store: the card window, the ticket
// gates and the bar all read and pay through it.
//
// The Worker holds the real balance. The gates need an answer at once
// (open or not, this very step), so they decide from the balance last
// heard and pay in the background; the Worker's answer then corrects it.
// Without the API (plain `vite` dev, offline) there's no card, and the
// gates just open.

import { mutationOptions, queryOptions, useQuery } from '@tanstack/react-query'
import { create } from 'zustand'
import { usePrefs } from '../state/prefs'
import { queryClient, runMutation } from '../query/client'
import { HttpError, getJson, sendJson } from '../query/http'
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

// The card is a query (['card']): the window, the gates and the bar all
// read it. Paying and charging are mutations that write the Worker's
// answer back into it.

/** Whether the last load made a brand new card (with its starter yen). */
let madeNew = false

async function getCard(signal?: AbortSignal): Promise<CardView | null> {
  try {
    const got = await getJson<{ card: CardView | null }>('/api/card', { credentials: 'same-origin', signal })
    if (got.card) return got.card
    const made = await sendJson<{ card: CardView; new?: boolean }>('/api/card', {}, 'POST', { credentials: 'same-origin', signal })
    madeNew ||= !!made.new
    return made.card ?? null
  } catch (e) {
    // No API here (local dev) or it's down: playing without a card.
    if (e instanceof HttpError) return null
    throw e
  }
}

export const cardQuery = () =>
  queryOptions({
    queryKey: ['card'],
    queryFn: ({ signal }) => getCard(signal),
    // The balance can change elsewhere (a Stripe webhook, another tab).
    staleTime: 60_000,
    refetchOnWindowFocus: true,
    structuralSharing: true,
    retry: 1,
  })

const KEY = cardQuery().queryKey
const LOADING: CardState = { status: 'loading' }
const NONE: CardState = { status: 'none' }
/** Card → state (a select: only worked out again when the card changes). */
const toState = (card: CardView | null): CardState => (card ? { status: 'ready', card } : NONE)

/** The card as it is right now, for code that can't wait (the gates). */
export function cardState(): CardState {
  const q = queryClient.getQueryState(KEY)
  return q?.status === 'pending' || !q ? LOADING : toState(q.data ?? null)
}

const set = (card: CardView | null | undefined) => queryClient.setQueryData(KEY, card ?? null)

export function useCard(): CardState {
  const q = useQuery({ ...cardQuery(), select: toState })
  // Failed to load: playing without a card, like no API.
  return q.data ?? (q.isError ? NONE : LOADING)
}

// ---- Taps at a reader ----
// Not server data: a moment to show on the reader's little screen.

const useTaps = create<{ last: Tap | null }>(() => ({ last: null }))
let tapId = 0

let tapTimer: ReturnType<typeof setTimeout> | undefined

/** Shows the tap on the reader's screen for a moment, with its beep. */
function tap(t: Omit<Tap, 'id'>) {
  useTaps.setState({ last: { ...t, id: ++tapId } })
  if (!usePrefs.getState().muted) beep(t.ok)
  clearTimeout(tapTimer)
  tapTimer = setTimeout(() => useTaps.setState({ last: null }), t.ok ? 2600 : 5000)
}

/** A short beep or two, like a reader: one high ピッ for yes, a lower
 *  triple ピピピ for no. */
function beep(ok: boolean) {
  try {
    const ctx = new AudioContext()
    const notes = ok ? [[2100, 0, 0.11]] : [[1300, 0, 0.09], [1300, 0.13, 0.09], [1300, 0.26, 0.09]]
    for (const [f, t, d] of notes) {
      const o = ctx.createOscillator()
      const g = ctx.createGain()
      o.type = 'square'
      o.frequency.value = f
      g.gain.setValueAtTime(0.0001, ctx.currentTime + t)
      g.gain.exponentialRampToValueAtTime(0.08, ctx.currentTime + t + 0.01)
      g.gain.exponentialRampToValueAtTime(0.0001, ctx.currentTime + t + d)
      o.connect(g).connect(ctx.destination)
      o.start(ctx.currentTime + t)
      o.stop(ctx.currentTime + t + d + 0.02)
    }
    setTimeout(() => void ctx.close(), 800)
  } catch {
    // no audio
  }
}


export const useTap = () => useTaps((s) => s.last)

/** Card calls whose error answers still say something (402: too little). */
async function cardCall<T>(path: string, body: unknown): Promise<{ status: number; data: T | null }> {
  try {
    return { status: 200, data: await sendJson<T>(`/api/card${path}`, body, 'POST', { credentials: 'same-origin' }) }
  } catch (e) {
    return e instanceof HttpError ? { status: e.status, data: (e.body as T) ?? null } : { status: 0, data: null }
  }
}

/** Finds this browser's card, or gets a new one. Resolves `true` when the
 *  card is brand new (with its starter yen). */
export async function loadCard(): Promise<boolean> {
  await queryClient.fetchQuery(cardQuery())
  const fresh = madeNew
  madeNew = false
  return fresh
}

export type PayResult = { ok: true; paid: number } | { ok: false; reason: 'low'; need: number; balance: number } | { ok: false; reason: 'offline' }

type PayAnswer = { ok?: boolean; paid?: number; card?: CardView; error?: string; balance?: number; need?: number }

/** Paying for things by id (shop.ts). Money calls are never retried, and
 *  need the Worker there and then (no waiting to go online). */
const payMutation = mutationOptions({
  mutationKey: ['card', 'pay'],
  scope: { id: 'card' },
  networkMode: 'always',
  retry: 0,
  // Don't let a refetch land between the gate's guess and the answer.
  onMutate: () => queryClient.cancelQueries({ queryKey: KEY }),
  mutationFn: async (items: string[]): Promise<PayResult> => {
    const r = await cardCall<PayAnswer>('/pay', { items })
    if (r.data?.card) set(r.data.card)
    if (r.status === 200 && r.data?.ok) return { ok: true, paid: r.data.paid ?? 0 }
    if (r.status === 402) {
      const now = cardState()
      if (now.status === 'ready' && r.data?.balance != null) set({ ...now.card, balance: r.data.balance })
      return { ok: false, reason: 'low', need: r.data?.need ?? 0, balance: r.data?.balance ?? 0 }
    }
    return { ok: false, reason: 'offline' }
  },
})

/** Pays for things by id (shop.ts). With no card here (offline, local
 *  dev) it says 'offline' and the caller decides; nothing is taken. */
export async function pay(items: string[]): Promise<PayResult> {
  if (cardState().status !== 'ready') return { ok: false, reason: 'offline' }
  return runMutation(payMutation, items)
}

/** Pays at a register and shows it on the reader. */
export async function payAtShop(items: string[]) {
  const r = await pay(items)
  const now = cardState()
  const balance = now.status === 'ready' ? now.card.balance : 0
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
  const state = cardState()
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

/** Starts a Stripe Checkout for a pack: the Worker answers with its URL. */
const chargeMutation = mutationOptions({
  mutationKey: ['card', 'charge'],
  networkMode: 'always',
  retry: 0,
  mutationFn: (pack: PackId) => cardCall<{ url?: string; error?: string }>('/charge', { pack }),
})

/** Back from Checkout: asks the Worker to add the yen (once; the webhook
 *  may have already). */
const confirmMutation = mutationOptions({
  mutationKey: ['card', 'confirm'],
  scope: { id: 'card' },
  networkMode: 'always',
  retry: 2,
  mutationFn: (session: string) => cardCall<{ paid?: boolean; added?: number; card?: CardView }>('/confirm', { session }),
  onSuccess: (r) => void (r.data?.card && set(r.data.card)),
})

/** Sends the player to Stripe Checkout for a pack. `at`: where they are
 *  ("x,y" or "x,y,z" underground), to put them back there after. Resolves
 *  with an error message if it couldn't start (else the page goes away). */
export async function startCharge(pack: PackId, at?: string): Promise<string | null> {
  const r = await runMutation(chargeMutation, pack)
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
  const r = await runMutation(confirmMutation, session)
  if (!r.data?.paid) return 'pending'
  // Already added (the webhook got there first): still say how much.
  const last = r.data.card?.history.find((h) => h.kind === 'charge')
  return { added: r.data.added || last?.amount || 0 }
}
