// People remember you. Each person you've talked to keeps a bond with you:
// how many times you've met, when you last did, how warm they feel about
// you, and a few short facts they remember (what you told them about
// yourself, plans you made). From that comes how well they know you, from
// a stranger to a close friend, and so how they greet you and how they
// talk to you (speech-style.ts: friends drop to casual speech).
//
// The browser keeps its own copy (localStorage) and stays the source of
// truth while offline; each person's bond is also saved to the game's API
// (D1, /api/bonds) so it survives a cleared browser. The newer copy of a
// bond wins.
//
// This is step 1 of the storylines design: arcs and meet-ups build on it.
import { addMemories, ago, levelOf, MAX_PUT, STEP, WARMTH, type Bond, type BondBrief } from './bond'
import { playerId } from './progress'
import { playerListener } from './npc-prompt'
import { registerFor, styleOf, type Register } from './speech-style'
import type { LifePerson } from './life'

export * from './bond'

// ---- Storage ----

const KEY = 'japango.bonds'
let bonds: Record<string, Bond> = load()

function load(): Record<string, Bond> {
  try {
    const all = JSON.parse(localStorage.getItem(KEY) ?? '{}') as Record<string, Bond>
    return all && typeof all === 'object' ? all : {}
  } catch {
    return {}
  }
}

function store() {
  try {
    localStorage.setItem(KEY, JSON.stringify(bonds))
  } catch {
    // Private window or full: fine until the page closes.
  }
  window.dispatchEvent(new Event('japango:bonds'))
}

export function bondOf(id: string): Bond | undefined {
  return bonds[id]
}

export function allBonds(): Readonly<Record<string, Bond>> {
  return bonds
}

/** Keeps the newer of each bond. */
export function mergeBonds(saved: Record<string, Bond>) {
  let changed = false
  for (const [id, b] of Object.entries(saved)) {
    if (!b || typeof b.updated !== 'number') continue
    if (!bonds[id] || bonds[id].updated < b.updated) {
      bonds[id] = b
      changed = true
    }
  }
  if (changed) store()
}

/** One meeting over: what it changed. `warmth` is the summed tone of your
 *  turns (or +1 for a friendly scripted chat); one meeting moves it at
 *  most STEP either way. */
export function meet(id: string, { warmth, facts }: { warmth: number; facts: string[] }, now = Date.now()) {
  const b = bonds[id]
  const step = Math.max(-STEP, Math.min(STEP, Math.round(warmth)))
  const next: Bond = {
    met: (b?.met ?? 0) + 1,
    first: b?.first ?? now,
    last: now,
    warmth: Math.max(WARMTH.min, Math.min(WARMTH.max, (b?.warmth ?? 0) + step)),
    memories: addMemories(b?.memories ?? [], facts, new Date(now)),
    updated: now,
  }
  bonds[id] = next
  store()
  void save(id, next)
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

async function save(id: string, b: Bond) {
  await saveMany({ [id]: b })
}

async function saveMany(people: Record<string, Bond>) {
  const player = playerId()
  if (!player) return
  try {
    await fetch('/api/bonds', {
      method: 'PUT',
      headers: { 'content-type': 'application/json' },
      body: JSON.stringify({ player, people }),
    })
  } catch {
    // Offline or local dev: the browser copy is enough.
  }
}

/** Once at start: bring in bonds saved from another visit. */
export async function syncBonds() {
  const player = playerId()
  if (!player) return
  try {
    const res = await fetch(`/api/bonds?player=${player}`)
    if (!res.ok || !res.headers.get('content-type')?.includes('json')) return
    const { people } = (await res.json()) as { people?: Record<string, Bond> }
    if (people) mergeBonds(people)
    // Anything only this browser has goes up too.
    const missing = Object.entries(bonds).filter(([id, b]) => !people?.[id] || people[id].updated < b.updated)
    if (missing.length) void saveMany(Object.fromEntries(missing.slice(0, MAX_PUT)))
  } catch {
    // No API here.
  }
}
