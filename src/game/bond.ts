// What a person remembers about the player, as data: shared by the game
// (bonds.ts, which keeps and saves them), the reply prompt (npc-prompt.ts)
// and the Worker (worker/bonds.ts). No browser APIs
// here, so the Worker can use it.

export interface Memory {
  /** A short fact in plain English, e.g. "Player is from Ohio". */
  fact: string
  /** When they learned it (ISO date). */
  at: string
}

export interface Who {
  name: string
  nameEn: string
  job: string
  age: number
}

export interface Bond {
  met: number
  /** First and last meeting (ms since epoch). */
  first: number
  last: number
  /** How they feel about you, -5 (cold) to 10 (very warm). */
  warmth: number
  memories: Memory[]
  /** Who they are, as you last saw them, for the phone's contacts (a
   *  passer-by can't be looked up later). */
  who?: Who
  /** When you swapped phone numbers (ms): only contacts can text you or
   *  make plans with you. */
  contact?: number
  /** When this bond last changed (ms), to merge copies. */
  updated: number
}

/** How well someone knows you. */
export type Level = 0 | 1 | 2 | 3 | 4
export const LEVEL_NAME: Record<Level, { ja: string; en: string }> = {
  0: { ja: '初対面', en: 'stranger' },
  1: { ja: '顔見知り', en: 'recognizes you' },
  2: { ja: '知り合い', en: 'acquaintance' },
  3: { ja: '友達', en: 'friend' },
  4: { ja: '親友', en: 'close friend' },
}

export const MAX_MEMORIES = 12
/** People in one save (worker/bonds.ts). */
export const MAX_PUT = 50
export const WARMTH = { min: -5, max: 10 }
/** How much one meeting can move warmth either way. */
export const STEP = 2

export function levelOf(b: Bond | undefined): Level {
  if (!b || b.met < 1) return 0
  if (b.met >= 8 && b.warmth >= 6) return 4
  if (b.met >= 4 && b.warmth >= 3) return 3
  if (b.met >= 2 && b.warmth >= 0) return 2
  return 1
}


/** Warmth from how each of your turns came across (live replies). */
export const TONE = { warm: 1, neutral: 0, cold: -1, rude: -2 } as const
export type Tone = keyof typeof TONE

/** Adds facts, newest last, without repeats, keeping the newest few. */
export function addMemories(list: Memory[], facts: string[], now = new Date()): Memory[] {
  const out = [...list]
  const has = new Set(out.map((m) => m.fact.toLowerCase()))
  for (const f of facts) {
    const fact = f.trim().slice(0, 160)
    if (!fact || has.has(fact.toLowerCase())) continue
    has.add(fact.toLowerCase())
    out.push({ fact, at: now.toISOString().slice(0, 10) })
  }
  return out.slice(-MAX_MEMORIES)
}

export interface BondBrief {
  level: Level
  met: number
  /** How long since you last met, in words: "earlier today", "3 days ago". */
  ago: string
  warmth: number
  memories: string[]
  /** What friends of theirs have told them about you. */
  heard: string[]
}

export function ago(last: number, now = Date.now()) {
  const days = Math.floor((now - last) / 86_400_000)
  const sameDay = new Date(last).toDateString() === new Date(now).toDateString()
  if (sameDay) return 'earlier today'
  if (days <= 1) return 'yesterday'
  if (days < 7) return `${days} days ago`
  if (days < 14) return 'about a week ago'
  if (days < 60) return `${Math.round(days / 7)} weeks ago`
  return 'a few months ago'
}
