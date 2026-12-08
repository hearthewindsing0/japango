import { create } from 'zustand'
import { store } from '../game/store'

// The player's phone: texts with the people they know, and the plans
// they've made to meet (storylines design, "the phone"). People text you
// between visits: invites, reminders, small talk, follow-ups; some texts
// offer replies to pick. A plan is a place and a window of Tokyo time; the
// story engine checks whether you kept it.
//
// Kept in IndexedDB (store.ts) so it survives a reload and works offline.
// The story engine is what writes texts and plans; this is the inbox.

export interface TextReply {
  id: string
  ja: string
  en: string
}

export interface Text {
  id: string
  from: 'them' | 'me'
  ja: string
  en: string
  /** When it arrived (ms). */
  at: number
  /** Replies to pick from, until one is picked. */
  replies?: TextReply[]
  /** The reply picked. */
  chose?: string
}

export interface Plan {
  id: string
  person: string
  /** Where: a place id and its names. */
  place: string
  placeJa: string
  placeEn: string
  /** The window, ms since epoch. */
  from: number
  to: number
  /** What it's for, in English ("Study date"). */
  what: string
  status: 'set' | 'kept' | 'missed'
}

interface PhoneState {
  threads: Record<string, Text[]>
  plans: Record<string, Plan>
  /** Last time each thread was opened (ms). */
  seen: Record<string, number>
  loaded: boolean
}

export const usePhone = create<PhoneState>(() => ({ threads: {}, plans: {}, seen: {}, loaded: false }))

const texts = store<Text[]>('texts')
const plans = store<Plan>('plans')
const seen = store<number>('texts-seen')

/** Loads the phone from IndexedDB once. */
export const phoneReady = (async () => {
  try {
    const [t, p, s] = await Promise.all([texts.all(), plans.all(), seen.all()])
    usePhone.setState({ threads: Object.fromEntries(t), plans: Object.fromEntries(p), seen: Object.fromEntries(s), loaded: true })
  } catch {
    usePhone.setState({ loaded: true })
  }
})()

/** Whoever reacts to a reply being picked (the story engine). */
type ReplyListener = (person: string, text: Text, reply: TextReply) => void
const listeners = new Set<ReplyListener>()
export function onReply(fn: ReplyListener) {
  listeners.add(fn)
  return () => void listeners.delete(fn)
}

function saveThread(person: string, list: Text[]) {
  usePhone.setState((s) => ({ threads: { ...s.threads, [person]: list } }))
  void texts.set(person, list).catch(() => {})
}

/** A text arrives (or one the player sends). Same id twice is ignored. */
export function addText(person: string, t: Omit<Text, 'at'> & { at?: number }) {
  const list = usePhone.getState().threads[person] ?? []
  if (list.some((x) => x.id === t.id)) return
  saveThread(person, [...list, { ...t, at: t.at ?? Date.now() }])
}

/** The player picks a reply: it's sent as their text. */
export function pickReply(person: string, textId: string, replyId: string) {
  const list = usePhone.getState().threads[person] ?? []
  const text = list.find((t) => t.id === textId)
  const reply = text?.replies?.find((r) => r.id === replyId)
  if (!text || !reply || text.chose) return
  const now = Date.now()
  saveThread(person, [
    ...list.map((t) => (t.id === textId ? { ...t, chose: replyId } : t)),
    { id: `${textId}:${replyId}`, from: 'me', ja: reply.ja, en: reply.en, at: now },
  ])
  markSeen(person, now)
  for (const fn of listeners) fn(person, text, reply)
}

export function markSeen(person: string, at = Date.now()) {
  usePhone.setState((s) => ({ seen: { ...s.seen, [person]: at } }))
  void seen.set(person, at).catch(() => {})
}

export function setPlan(p: Plan) {
  usePhone.setState((s) => ({ plans: { ...s.plans, [p.id]: p } }))
  void plans.set(p.id, p).catch(() => {})
}

/** Texts from them since the thread was last opened. */
export function unreadOf(s: Pick<PhoneState, 'threads' | 'seen'>, person: string) {
  const since = s.seen[person] ?? 0
  return (s.threads[person] ?? []).filter((t) => t.from === 'them' && t.at > since).length
}

export function unreadTotal(s: Pick<PhoneState, 'threads' | 'seen'>) {
  return Object.keys(s.threads).reduce((n, p) => n + unreadOf(s, p), 0)
}
