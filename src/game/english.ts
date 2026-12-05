// How much English someone speaks, and how they feel about foreigners
// walking up to them. Beginners look for the people who can and will help
// in English (they still ask for a little Japanese, slowly and kindly);
// the rest answer in Japanese only, some politely, some by waving you off
// with 英語できません even when they could. No browser APIs here, so the
// Worker and scripts can use it too.

export type English = 'none' | 'little' | 'conversational' | 'fluent'
export type Foreigners = 'welcoming' | 'neutral' | 'reserved' | 'refuses'

export const ENGLISH_TEXT: Record<English, string> = {
  none: 'no English beyond a word or two',
  little: 'a little school English: single words and short set phrases, with effort',
  conversational: 'conversational English, a bit slow and with mistakes',
  fluent: 'fluent English',
}

export const FOREIGNERS_TEXT: Record<Foreigners, string> = {
  welcoming: 'happy to help a foreigner, patient and encouraging',
  neutral: 'polite to foreigners but not going out of your way',
  reserved: 'uneasy with foreigners; you keep it short',
  refuses: 'unwilling to speak English with foreigners; you stick to Japanese and may wave them off with 英語できません, whatever your English is really like',
}

/** Jobs where people tend to use English. */
const ENGLISH_JOBS = /bartender|bar staff|hotel|concierge|teacher|tutor|guide|translator|interpreter|consult|engineer|developer|designer|researcher|returnee|international|airline|flight|embassy|tourism|marketing|startup/i

function hash(s: string) {
  let h = 2166136261
  for (let i = 0; i < s.length; i++) h = Math.imul(h ^ s.charCodeAt(i), 16777619)
  return (h >>> 0) / 4294967296
}

export interface EnglishSource {
  id: string
  age: number
  occupation: string
  approach?: { english?: English; foreigners?: Foreigners; register?: string }
}

/** Their English and attitude: as written for them, or made up the same
 *  way every time from who they are. Most people in Roppongi know a little
 *  English and are polite but reserved; a few are fluent, a few won't. */
export function englishOf(p: EnglishSource): { english: English; foreigners: Foreigners } {
  const a = p.approach
  const age = p.age
  const score = hash(`${p.id}:en`) + (age < 35 ? 0.15 : age >= 60 ? -0.25 : 0) + (ENGLISH_JOBS.test(p.occupation) ? 0.35 : 0)
  const english: English = a?.english ?? (score > 1.02 ? 'fluent' : score > 0.82 ? 'conversational' : score > 0.35 ? 'little' : 'none')
  const warm = hash(`${p.id}:fo`) - (a?.register === 'casual' && age >= 45 ? 0.1 : 0)
  const foreigners: Foreigners = a?.foreigners ?? (warm < 0.08 ? 'refuses' : warm < 0.3 ? 'reserved' : warm < 0.75 ? 'neutral' : 'welcoming')
  return { english, foreigners }
}

/** How they answer "Do you speak English?". */
export type EnglishAnswer = 'yes' | 'some' | 'little' | 'no' | 'refuse'

export function englishAnswer(e: English, f: Foreigners): EnglishAnswer {
  if (f === 'refuses') return 'refuse'
  if (e === 'none') return 'no'
  if (e === 'little' || f === 'reserved') return 'little'
  return e === 'fluent' && f === 'welcoming' ? 'yes' : 'some'
}

/** Their answer, scripted (free mode). Voiced in every voice
 *  (scripts/street-lines.mjs). */
export const ENGLISH_LINES: Record<EnglishAnswer, { ja: string; en: string }[]> = {
  yes: [
    { ja: 'Yes, I can! でも、日本語の練習もしましょうね。', en: 'Yes, I can! But let’s practice some Japanese too.' },
    { ja: 'もちろん。Ask me anything. ゆっくり日本語でもいいですよ。', en: 'Of course. Ask me anything. Slow Japanese is fine too.' },
  ],
  some: [
    { ja: 'Yes, a little… ゆっくりなら大丈夫ですよ。', en: 'Yes, a little… If it’s slow, I’m fine.' },
    { ja: 'うーん、少しなら。Slowly, please.', en: 'Hmm, a little. Slowly, please.' },
  ],
  little: [
    { ja: 'えっと… a little… すこしだけ。', en: 'Um… a little… just a bit.' },
    { ja: '英語は、ちょっと…。ごめんなさい。', en: 'English is a bit… sorry.' },
  ],
  no: [
    { ja: 'すみません、英語はできないんです…', en: 'Sorry, I can’t speak English…' },
    { ja: 'ごめんなさい、英語はぜんぜん…。', en: 'Sorry, no English at all…' },
  ],
  refuse: [
    { ja: '英語、できません。', en: 'No English.' },
    { ja: 'あー、ノー、ノー。日本語で。', en: 'Ah, no, no. In Japanese.' },
  ],
}

/** For the talk prompt, once you know them. */
export const ENGLISH_BADGE: Record<English, string> = {
  none: 'no English',
  little: 'a little English',
  conversational: 'speaks English',
  fluent: 'fluent English',
}
