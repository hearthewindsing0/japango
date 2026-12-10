// Storylines (storylets): an arc is a few meetings ("beats") with one
// person, each in a place and a window of Tokyo time. Inside a beat the
// talk is a small tree of lines and reply choices; where it ends decides
// the outcome, and the outcome decides what's next: a meet-up, a text,
// warmth, a number swapped. Arcs are written ahead of time (storylines
// design doc); the engine (engine.ts) keeps your progress.

export interface Line {
  ja: string
  en: string
}

export interface Choice extends Line {
  /** The next node, or an outcome key (ends the beat). */
  to: string
  /** How it lands with them, -2 (badly) to 2 (very well). */
  tone?: number
  /** Only offered when this holds (e.g. you have a phone). */
  if?: (ctx: StoryCtx) => boolean
}

export interface Node {
  /** What they say. */
  say: Line
  choices: Choice[]
}

/** What a beat's ending changes. */
export interface Outcome {
  /** What they say to close the beat. */
  say?: Line
  /** The beat after this one (the arc moves on), or stays on this one. */
  next?: string
  /** Flags to set on the arc. */
  flags?: string[]
  /** Warmth change (bonds.ts), on top of the tone of your choices. */
  warmth?: number
  /** You swap numbers (only if you have a phone). */
  contact?: boolean
  /** A meet-up for the next beat. */
  plan?: (now: number) => { place: string; placeJa: string; placeEn: string; from: number; to: number; what: string }
  /** Texts they send after (only reach you if you swapped numbers). */
  texts?: Line[]
  /** Something they remember about you (bond memory). */
  fact?: string
}

export interface StoryCtx {
  /** You have a Japanese phone. */
  phone: boolean
  /** The arc's flags. */
  flags: Set<string>
}

/** Where they are for a beat. */
export type Spot = { place: string; inside?: string }

export interface Beat {
  id: string
  title: string
  /** Where you find them. */
  at: Spot
  /** Whether they're there now: Tokyo minute of the day (0–1439),
   *  Tokyo weekday (0 Sunday), the arc's state. */
  when: (t: { minute: number; weekday: number; now: number }, s: ArcState) => boolean
  /** The first node (by the arc's flags, e.g. a second visit). */
  start: string | ((c: StoryCtx) => string)
  /** For live AI replies (npc-prompt.ts storyText): what the meeting is
   *  for, what to bring up, and when each outcome is reached. The AI picks
   *  the ending; the game checks it's one of these. */
  live: {
    goal: (c: StoryCtx) => string
    points: string[]
    endings: Record<string, string>
  }
  /** If you miss this beat's meet-up: their text, and a new meet-up. */
  missed?: { text: Line; plan: NonNullable<Outcome['plan']> }
  nodes: Record<string, Node>
  outcomes: Record<string, Outcome>
}

export interface Arc {
  id: string
  /** The person, by id (story:<name>). */
  person: string
  first: string
  beats: Record<string, Beat>
}

/** Your progress in one arc. */
export interface ArcState {
  beat: string
  flags: string[]
  /** Beats played: which ending, when. */
  done: { beat: string; outcome: string; at: number }[]
  /** The meet-up for the current beat, if one is set (phone plan id). */
  plan?: string
  updated: number
}
