// Facial expressions for the modeled people (public/characters/base.glb).
// The face is a set of shape keys (morph targets) made in Blender by
// scripts/characters/build_base.py; an expression is a mix of them, and
// a few come with a body gesture. Weights blend smoothly, so expressions
// can be mixed (a little happy + embarrassed) and eased between.

export type Expression = 'neutral' | 'happy' | 'laughing' | 'annoyed' | 'embarrassed' | 'surprised' | 'sad' | 'angry' | 'thinking' | 'confused'

/** Morph target names in the model (see FACE_KEYS_* in build_base.py). */
export type FaceKey =
  | 'blink'
  | 'happy'
  | 'wide'
  | 'halfLid'
  | 'sadLid'
  | 'lookLeft'
  | 'lookRight'
  | 'lookUp'
  | 'lookDown'
  | 'browUp'
  | 'browAngry'
  | 'browWorried'
  | 'browDown'
  | 'blush'
  | 'smile'
  | 'laugh'
  | 'frown'
  | 'pout'
  | 'wavy'
  | 'mouthO'
  | 'aa'
  | 'ih'
  | 'ee'
  | 'oh'
  | 'ou'
  | 'sweat'

export const EXPRESSIONS: Record<Expression, Partial<Record<FaceKey, number>>> = {
  neutral: {},
  happy: { happy: 0.85, smile: 1, browUp: 0.35 },
  laughing: { happy: 1, laugh: 1, browUp: 0.6, blush: 0.4 },
  annoyed: { halfLid: 1, browDown: 0.6, browAngry: 0.35, pout: 1, lookLeft: 0.6 },
  embarrassed: { blush: 1, wavy: 1, browWorried: 0.9, lookDown: 0.6, sweat: 1 },
  surprised: { wide: 1, browUp: 1, mouthO: 1 },
  sad: { sadLid: 0.9, browWorried: 1, frown: 0.85, lookDown: 0.5 },
  angry: { browAngry: 1, halfLid: 0.35, frown: 1 },
  thinking: { browUp: 0.4, browDown: 0.3, pout: 0.7, lookUp: 0.8, lookRight: 0.5 },
  confused: { browWorried: 0.5, browUp: 0.3, wavy: 0.6, sweat: 0.8 },
}

/** Japanese names, so the compare page and later the chat can teach them. */
export const EXPRESSION_NAMES: Record<Expression, { ja: string; yomi?: string; en: string }> = {
  neutral: { ja: 'ふつう', en: 'Neutral' },
  happy: { ja: 'うれしい', en: 'Happy' },
  laughing: { ja: '笑う', yomi: 'わらう', en: 'Laughing' },
  annoyed: { ja: 'むっ', en: 'Annoyed' },
  embarrassed: { ja: '照れる', yomi: 'てれる', en: 'Embarrassed' },
  surprised: { ja: 'びっくり', en: 'Surprised' },
  sad: { ja: '悲しい', yomi: 'かなしい', en: 'Sad' },
  angry: { ja: '怒る', yomi: 'おこる', en: 'Angry' },
  thinking: { ja: '考える', yomi: 'かんがえる', en: 'Thinking' },
  confused: { ja: 'こまる', en: 'Confused' },
}

/** Animation clips in the model. */
export type Clip = 'Idle' | 'Walk' | 'Talk' | 'Nod' | 'Bow' | 'Wave' | 'Laugh' | 'Think' | 'Scratch' | 'Shrug' | (string & {})

/** One-shot gestures (play once, then back to idle or talk). */
export const GESTURES: { clip: Clip; ja: string; yomi?: string; en: string }[] = [
  { clip: 'Nod', ja: 'うなずく', en: 'Nod' },
  { clip: 'Bow', ja: 'お辞儀', yomi: 'おじぎ', en: 'Bow' },
  { clip: 'Wave', ja: '手を振る', yomi: 'てをふる', en: 'Wave' },
  { clip: 'Laugh', ja: '笑う', yomi: 'わらう', en: 'Laugh' },
  { clip: 'Think', ja: '考える', yomi: 'かんがえる', en: 'Think' },
  { clip: 'Scratch', ja: '頭をかく', yomi: 'あたまをかく', en: 'Scratch head' },
  { clip: 'Shrug', ja: '肩をすくめる', yomi: 'かたをすくめる', en: 'Shrug' },
]

/** The body gesture that goes with an expression, if any. */
export const GESTURE_FOR: Partial<Record<Expression, Clip>> = {
  laughing: 'Laugh',
  embarrassed: 'Scratch',
  thinking: 'Think',
  confused: 'Shrug',
  surprised: 'Nod',
}

/** Mouth shapes for talking (Japanese has five vowels: あいうえお). */
export const VISEMES: FaceKey[] = ['aa', 'ih', 'ou', 'ee', 'oh']
/** Keys that move the mouth; damped while talking so lips can flap. */
export const MOUTH_KEYS: FaceKey[] = ['smile', 'laugh', 'frown', 'pout', 'wavy', 'mouthO']

/** A face for a line of dialogue, read from its words and punctuation.
 *  A rough guess until lines carry their own mood. */
export function expressionFor(ja: string, en = ''): Expression {
  const t = ja + ' ' + en.toLowerCase()
  if (/[笑w]{1}$|ははは|あはは|ふふ|haha|lol/.test(t)) return 'laughing'
  if (/すみません|ごめん|恥ずかし|照れ|sorry|embarrass/.test(t)) return 'embarrassed'
  if (/えっ|えー[！!?？]|まじ|マジ|本当[？?]|ほんと[？?]|すごい|wow|really\?/.test(t)) return 'surprised'
  if (/うーん|えーと|ええと|そうですね|かな[。…]?$|hmm|let me think/.test(t)) return 'thinking'
  if (/困|わからない|分からない|not sure|confus/.test(t)) return 'confused'
  if (/残念|悲し|寂し|さびし|sad|miss/.test(t)) return 'sad'
  if (/うるさい|やめて|ちょっと[！!]|もう[！!]|annoy|stop/.test(t)) return 'annoyed'
  if (/ありがと|よろしく|いいね|いいです|楽し|おいし|好き|！|!|thank|great|love|nice/.test(t)) return 'happy'
  return 'neutral'
}
