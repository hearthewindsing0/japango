// "Huh?" in a conversation: the player didn't follow, and asks them to say
// it again. The first time they repeat it slowly (more simply, when the AI
// gave an easier way to say it), the way a real person would; asked again,
// the line's English shows, as a last resort. No browser APIs here, so the
// Worker can use the same lines (it voices only these, or lines it already
// voiced or signed: worker/say.ts).

import { clipPath } from './voices'

/** What the player says when they tap "Huh?": polite, and worth learning. */
export const HUH_ASK = { ja: 'すみません、もう一回お願いします。', en: 'Sorry, once more, please.', romaji: 'Sumimasen, mō ikkai onegai shimasu.' }

/** What they say before saying it again, by how they talk. */
export const HUH_PREFACE = {
  polite: { ja: 'あ、すみません。ゆっくり言いますね。', en: 'Oh, sorry. I’ll say it slowly.', romaji: 'A, sumimasen. Yukkuri iimasu ne.' },
  casual: { ja: 'あ、ごめん。ゆっくり言うね。', en: 'Oh, sorry. I’ll say it slowly.', romaji: 'A, gomen. Yukkuri iu ne.' },
} as const

export const HUH_PREFACES: readonly string[] = Object.values(HUH_PREFACE).map((l) => l.ja)

/** Where a line said slowly is kept in R2 (beside the normal clips). */
export const slowClipPath = (voice: string, text: string) => clipPath(`elevenlabs-slow:${voice}`, text)

/** How fast a slow line is said (ElevenLabs allows 0.7 to 1.2). */
export const SLOW_SPEED = 0.78
