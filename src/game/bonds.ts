// People remember you. Each person you've talked to keeps a bond with you:
// how many times you've met, when you last did, how warm they feel about
// you, and a few short facts they remember (what you told them about
// yourself, plans you made). From that comes how well they know you, from
// a stranger to a close friend, and so how they greet you and how they
// talk to you (speech-style.ts: friends drop to casual speech).
//
// The server (D1, /api/bonds) keeps the lasting copy, so it survives a
// cleared browser. The browser keeps one in IndexedDB (store.ts) for
// playing offline, with a queue of changes not yet uploaded that goes up
// when the game is back online. The newer copy of a bond wins.
//
// This is step 1 of the storylines design: arcs and meet-ups build on it.
import { mutationOptions, onlineManager, queryOptions } from '@tanstack/react-query'
import { queryClient, runMutation } from '../query/client'
import { getJson, sendJson } from '../query/http'
import { addMemories, ago, levelOf, MAX_PUT, STEP, WARMTH, type Bond, type BondBrief } from './bond'
import { create } from 'zustand'
import { durable, store } from './store'
import { playerListener } from './npc-prompt'
import { playerId } from '../state/player'
import { registerFor, styleOf, type Register } from './speech-style'
import type { LifePerson } from './life'

export * from './bond'

// ---- Storage ----

const saved = store<Bond>('bonds')
/** Where bonds were kept before IndexedDB; moved over once. */
const OLD_KEY = 'japango.bonds'
let bonds: Record<string, Bond> = {}

/** Settles once the saved bonds are loaded from IndexedDB. */
export const bondsReady = load()

async function load() {
  try {
    const old = typeof localStorage !== 'undefined' ? localStorage.getItem(OLD_KEY) : null
    if (old && (await durable())) {
      await saved.setMany(Object.entries(JSON.parse(old) as Record<string, Bond>))
      localStorage.removeItem(OLD_KEY)
    }
  } catch {
    // Unreadable old copy: the server copy still has it.
  }
  try {
    for (const [id, b] of await saved.all()) if (!bonds[id] || bonds[id].updated < b.updated) bonds[id] = b
  } catch {
    // Nothing saved, or no IndexedDB.
  }
  changed()
}

/** Bumped whenever bonds change, so the UI (the phone's contacts) can
 *  re-read them: useBonds((s) => s.v). */
export const useBonds = create(() => ({ v: 0 }))
const changed = () => useBonds.setState((s) => ({ v: s.v + 1 }))

/** Saves changed bonds (in the background). */
function keep(entries: [string, Bond][]) {
  void saved.setMany(entries).catch(() => {})
  changed()
}

export function bondOf(id: string): Bond | undefined {
  return bonds[id]
}

export function allBonds(): Readonly<Record<string, Bond>> {
  return bonds
}

/** Keeps the newer of each bond. */
export function mergeBonds(from: Record<string, Bond>) {
  const changed: [string, Bond][] = []
  for (const [id, b] of Object.entries(from)) {
    if (!b || typeof b.updated !== 'number') continue
    if (!bonds[id] || bonds[id].updated < b.updated) {
      bonds[id] = b
      changed.push([id, b])
    }
  }
  if (changed.length) keep(changed)
}

/** One meeting over: what it changed. `warmth` is the summed tone of your
 *  turns (or +1 for a friendly scripted chat); one meeting moves it at
 *  most STEP either way. */
export function meet(id: string, { warmth, facts, who, contact }: { warmth: number; facts: string[]; who?: Bond['who']; contact?: boolean }, now = Date.now()) {
  const b = bonds[id]
  const step = Math.max(-STEP, Math.min(STEP, Math.round(warmth)))
  const next: Bond = {
    met: (b?.met ?? 0) + 1,
    first: b?.first ?? now,
    last: now,
    warmth: Math.max(WARMTH.min, Math.min(WARMTH.max, (b?.warmth ?? 0) + step)),
    memories: addMemories(b?.memories ?? [], facts, new Date(now)),
    who: who ?? b?.who,
    contact: b?.contact ?? (contact ? now : undefined),
    updated: now,
  }
  bonds[id] = next
  keep([[id, next]])
  void queue([id])
  return next
}

// ---- What they remember, for the reply prompt (npc-prompt.ts) ----

/** Everything a person knows about you, or undefined for a stranger who
 *  hasn't heard of you either. */
export function briefFor(p: LifePerson, now = Date.now()): BondBrief | undefined {
  const b = bonds[p.id]
  // Friends talk: someone in their circle may have mentioned you.
  const heard: string[] = []
  for (const r of p.relations ?? []) {
    const ob = bonds[r.id]
    if (!ob?.memories.length || levelOf(ob) < 2) continue
    for (const m of ob.memories.slice(-3)) heard.push(`${m.fact} (your ${r.is || 'friend'} told you)`)
  }
  if (!b && !heard.length) return undefined
  return {
    level: levelOf(b),
    met: b?.met ?? 0,
    ago: b ? ago(b.last, now) : '',
    warmth: b?.warmth ?? 0,
    memories: (b?.memories ?? []).map((m) => m.fact),
    heard: heard.slice(-6),
  }
}

// ---- Greeting someone you've met ----

/** What someone says when they see you again, by how they'd talk to you.
 *  Voiced in every voice (scripts/street-lines.mjs). */
export const AGAIN: Record<Register | 'friend', { ja: string; en: string }[]> = {
  keigo: [
    { ja: 'あ、先日はどうも。', en: 'Ah, thank you for the other day.' },
    { ja: 'またお会いしましたね。', en: 'We meet again.' },
  ],
  polite: [
    { ja: 'あ、また会いましたね！', en: 'Oh, we meet again!' },
    { ja: 'こんにちは。また会えましたね。', en: 'Hello. Good to see you again.' },
  ],
  casual: [
    { ja: 'あ、また会ったね！', en: 'Oh, it’s you again!' },
    { ja: 'あれ、また会ったね。', en: 'Huh, we keep running into each other.' },
  ],
  rough: [
    { ja: 'おう、また会ったな。', en: 'Hey, you again.' },
    { ja: 'お、またお前か。', en: 'Oh, it’s you again.' },
  ],
  friend: [
    { ja: 'お、元気だった？', en: 'Hey, how’ve you been?' },
    { ja: 'あ、やっほー！', en: 'Oh, hiya!' },
  ],
}

/** Their greeting if they know you, or null for a first meeting. */
export function againLine(p: LifePerson, turn: number) {
  const level = levelOf(bonds[p.id])
  if (level === 0) return null
  const r = registerFor(styleOf(p), playerListener({ level }))
  const bank = level >= 3 && r !== 'keigo' && r !== 'rough' ? AGAIN.friend : AGAIN[r]
  return bank[turn % bank.length]
}

// ---- Saving to the API ----
// Every change waits in an upload queue (also in IndexedDB) until the
// server has it, so a meeting while offline, or a failed save, goes up the
// next time the game is online.

const unsent = store<number>('bonds-unsent')

/** What the server remembers for this player, from earlier visits. */
export const bondsQuery = (player: string) =>
  queryOptions({
    queryKey: ['bonds', player],
    queryFn: ({ signal }) => getJson<{ people?: Record<string, Bond> }>(`/api/bonds?player=${player}`, { signal }),
    retry: 1,
  })

/** One batch up to the server. The upload queue above is what keeps
 *  unsent changes across visits; this is one try at sending a batch. */
const putBonds = mutationOptions({
  mutationKey: ['bonds', 'put'],
  scope: { id: 'bonds' },
  mutationFn: (body: { player: string; people: Record<string, Bond> }) => sendJson<unknown>('/api/bonds', body, 'PUT'),
  retry: 1,
})
let flushing = false
// Back online: send what waited.
onlineManager.subscribe((online) => online && void flush())

async function queue(ids: string[]) {
  await unsent.setMany(ids.filter((id) => bonds[id]).map((id) => [id, bonds[id].updated])).catch(() => {})
  void flush()
}

/** Uploads what's waiting, a batch at a time; stops at the first failure
 *  and tries again later (back online, next visit). */
export async function flush() {
  const player = playerId()
  if (!player || flushing) return
  flushing = true
  try {
    for (;;) {
      const waiting = [...(await unsent.all())].filter(([id]) => bonds[id]).slice(0, MAX_PUT)
      if (!waiting.length) break
      // A failed upload throws (and stops this round); offline, it waits.
      await runMutation(putBonds, { player, people: Object.fromEntries(waiting.map(([id]) => [id, bonds[id]])) })
      // Done, unless it changed again while uploading.
      for (const [id] of waiting) if ((await unsent.get(id)) === bonds[id]?.updated) await unsent.delete(id)
    }
  } catch {
    // Offline or no API here: it waits.
  } finally {
    flushing = false
  }
}

/** Once at start: bring in bonds saved from another visit, and upload
 *  whatever only this browser has. */
export async function syncBonds() {
  const player = playerId()
  if (!player) return
  await bondsReady
  try {
    const { people } = await queryClient.fetchQuery(bondsQuery(player))
    if (people) mergeBonds(people)
    const newer = Object.entries(bonds).filter(([id, b]) => !people?.[id] || people[id].updated < b.updated)
    if (newer.length) await unsent.setMany(newer.map(([id, b]) => [id, b.updated]))
  } catch {
    // Offline: just upload what's queued when we can.
  }
  void flush()
}
