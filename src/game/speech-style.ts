// How each person talks, and how that changes with who they're talking to.
//
// Japanese shifts register with the listener: the same shop clerk uses keigo
// with you, friendly です/ます with a regular and plain speech with a coworker;
// a junior employee is polite to their senpai, who answers casually. A
// person's speech style is their default to a stranger plus their habits
// (dialect, slang, sentence endings, fillers, what they call themselves);
// registerFor() works out what they use with each kind of listener, and
// styleBrief() turns that into the instructions the writers get: the
// conversation scripts (scripts/fetch-conversations.mjs), the people of the
// area (scripts/life/write-life.mjs), the live replies (npc-prompt.ts) and
// the passers-by's stock lines (passersby.ts).
//
// Written people carry a `style` from the life generator; everyone else gets
// one made up from their age, job and the English note on how they talk
// (styleOf), the same every time.

/** Lowest to highest. */
export const REGISTERS = ['rough', 'casual', 'polite', 'keigo'] as const
export type Register = (typeof REGISTERS)[number]

export const DIALECTS = ['standard', 'kansai', 'hakata', 'hiroshima', 'tohoku'] as const
export type Dialect = (typeof DIALECTS)[number]

/** Who someone is talking to. */
export const LISTENERS = [
  'stranger', // someone they don't know on the street (the player)
  'customer', // at work, serving them
  'regular', // a customer or neighbour they know a bit
  'acquaintance', // someone they know but aren't close to
  'friend',
  'partner',
  'family',
  'child',
  'junior', // kōhai, younger staff, people they manage
  'peer', // a coworker or classmate of about the same standing
  'senior', // senpai, boss, teacher, client
  'authority', // police, officials
] as const
export type Listener = (typeof LISTENERS)[number]

export interface SpeechStyle {
  /** How they talk to a stranger (and the player). */
  register: Register
  dialect: Dialect
  /** 0 none, 1 light (マジ, やばい), 2 lots of youth slang, 3 heavy. */
  slang: 0 | 1 | 2 | 3
  /** Sentence-ending habits, e.g. 〜っす, 〜じゃん, 〜わね. */
  endings: string[]
  /** Fillers and pet words, e.g. えーと, なんか, まあ. */
  fillers: string[]
  /** What they call themselves: 私, 僕, 俺, あたし, うち, わし. */
  self: string
  /** Mild swearing when annoyed or surprised (くそ, やべえ); never slurs. */
  swears: boolean
  /** Where they don't follow the usual rules (registerFor). */
  toward?: { to: Listener; register: Register }[]
  /** Their backchannels while someone else talks, e.g. うんうん, へえ, はい. */
  aizuchi?: string[]
  /** How fast they talk; also sets their voice's speed. */
  pace?: Pace
  /** Anything else about how they talk, in English: laughs a lot, trails
   *  off, talks over people, answers questions with questions... */
  quirks?: string
}

export const PACES = ['slow', 'normal', 'fast'] as const
export type Pace = (typeof PACES)[number]

const rank = (r: Register) => REGISTERS.indexOf(r)
const atLeast = (r: Register, floor: Register) => (rank(r) >= rank(floor) ? r : floor)

/** The register someone uses with a kind of listener. */
export function registerFor(style: SpeechStyle, to: Listener): Register {
  const own = style.toward?.find((t) => t.to === to)
  if (own) return own.register
  const base = style.register
  const rough = base === 'rough'
  switch (to) {
    case 'stranger':
      return base
    case 'customer':
    case 'authority':
    case 'senior':
      return atLeast(base, 'polite')
    case 'acquaintance':
      return atLeast(base, 'polite')
    case 'regular':
      // A clerk drops from keigo to friendly です/ます; a gruff owner is casual.
      return base === 'keigo' ? 'polite' : rough ? 'casual' : base
    case 'peer':
    case 'junior':
    case 'friend':
    case 'partner':
    case 'family':
      return rough ? 'rough' : 'casual'
    case 'child':
      return 'casual'
  }
}

export const REGISTER_TEXT: Record<Register, string> = {
  keigo: 'keigo: honorific and humble forms (いらっしゃいませ, 〜でございます, 〜いたします, 〜なさいます, おっしゃる, 少々お待ちください), very courteous',
  polite: 'polite です/ます speech, no slang',
  casual: 'casual plain forms with contractions (〜てる, 〜ちゃう, 〜じゃん, 〜けど, よ/ね/な, dropped particles)',
  rough: 'rough, blunt plain speech (〜だろ, 〜ぞ, 〜ぜ, 〜ねえ for ない, おい, うるせえ, めし), curt and short; never slurs',
}

export const DIALECT_TEXT: Record<Dialect, string> = {
  standard: '',
  kansai: 'Kansai-ben from Osaka (〜や for だ, 〜へん for ない, 〜やん, 〜ねん, ほんま, めっちゃ, あかん, せやな, おおきに); it shows even in polite speech (〜ですわ, ほんまに)',
  hakata: 'Hakata-ben from Fukuoka (〜と？ for questions, 〜けん for because, 〜ばい, 〜たい, よか, なんしよーと)',
  hiroshima: 'Hiroshima-ben (〜じゃ for だ, 〜けえ for because, 〜じゃろ, 〜けん, ぶち for very)',
  tohoku: 'a light Tōhoku accent and words (〜だべ, 〜べさ, んだ for そうだ, めんこい)',
}

export const SLANG_TEXT = [
  'no slang',
  'light slang (マジ, やばい, 超, めっちゃ)',
  'lots of youth slang (マジ, ガチ, それな, エモい, ウケる, 〜すぎ, ワンチャン, わかりみ)',
  'heavy current youth slang and clipped words (それな, ガチ, エモい, ぴえん, りょ, あざす, 〜み, ヤバ, ウケる)',
]

export const LISTENER_TEXT: Record<Listener, string> = {
  stranger: 'a stranger',
  customer: 'a customer at work',
  regular: 'a regular or neighbour they know a bit',
  acquaintance: 'an acquaintance',
  friend: 'a friend',
  partner: 'their partner',
  family: 'family',
  child: 'a child',
  junior: 'a junior (kōhai, younger staff)',
  peer: 'a coworker or classmate of the same standing',
  senior: 'a senior (senpai, boss, teacher, client)',
  authority: 'a police officer or official',
}

/** Their habits, in English, for a writer: everything but the register. */
export function habits(style: SpeechStyle) {
  return [
    style.dialect !== 'standard' ? `Speaks ${DIALECT_TEXT[style.dialect]}.` : '',
    style.slang ? `Uses ${SLANG_TEXT[style.slang]} in casual speech (dropped in polite speech).` : '',
    style.endings.length ? `Sentence-ending habits: ${style.endings.join(', ')}.` : '',
    style.fillers.length ? `Fillers and pet words: ${style.fillers.join(', ')}.` : '',
    style.self ? `Calls themself ${style.self}.` : '',
    style.swears ? 'Swears mildly when annoyed or surprised (くそ, やべえ, ちくしょう), never slurs.' : '',
    style.aizuchi?.length ? `Backchannels (aizuchi) while listening: ${style.aizuchi.join(', ')}.` : '',
    style.pace && style.pace !== 'normal' ? `Talks ${style.pace === 'fast' ? 'fast, in quick bursts' : 'slowly, taking their time'}.` : '',
    style.quirks ? `${style.quirks.replace(/\.?$/, '.')}` : '',
  ]
    .filter(Boolean)
    .join(' ')
}

/** How they talk to one listener, in English, for a writer. */
export function styleBrief(style: SpeechStyle, to: Listener, who = 'They') {
  const r = registerFor(style, to)
  return `${who} speak${who === 'You' || who === 'They' ? '' : 's'} to ${LISTENER_TEXT[to]} in ${REGISTER_TEXT[r]}. ${habits(style)}`.trim()
}

/** Their register with every kind of listener, one line, for a writer. */
export function registerLadder(style: SpeechStyle) {
  const seen = new Map<Register, Listener[]>()
  for (const l of LISTENERS) {
    const r = registerFor(style, l)
    seen.set(r, [...(seen.get(r) ?? []), l])
  }
  return [...seen].map(([r, ls]) => `${r} with ${ls.join(', ')}`).join('; ')
}

/** The kind of listener someone is, from an English relation ("coworker",
 *  "boss", "younger sister") and their ages. */
export function listenerFrom(is: string, myAge?: number, theirAge?: number): Listener {
  const s = is.toLowerCase()
  const older = myAge != null && theirAge != null ? theirAge - myAge : 0
  if (/boss|manager|director|senpai|senior|teacher|professor|client|supervisor|mentor|landlord|chief|head/.test(s)) return 'senior'
  if (/kohai|kōhai|junior|assistant|intern|subordinate|staff|employee|apprentice|trainee|student of|team member/.test(s)) return 'junior'
  if (/cowork|colleague|co-worker|teammate|business partner/.test(s)) return older >= 8 ? 'senior' : older <= -8 ? 'junior' : 'peer'
  if (/wife|husband|girlfriend|boyfriend|partner|fianc|spouse/.test(s)) return 'partner'
  if (/\b(son|daughter|grandchild|grandson|granddaughter)\b/.test(s) && older < 0) return 'child'
  if (/mother|father|\bmom|\bdad|parent|sister|brother|sibling|grand|aunt|uncle|cousin|\bson\b|daughter|family|niece|nephew/.test(s)) return 'family'
  if (/friend|bestie|buddy|classmate|roommate|flatmate|bandmate/.test(s)) return older >= 8 ? 'acquaintance' : 'friend'
  if (/regular|customer|neighbo/.test(s)) return 'regular'
  if (/police|officer|official/.test(s)) return 'authority'
  return older >= 10 ? 'senior' : 'acquaintance'
}

// ---- Styles for people with none written ----

/** The parts of a person styleOf reads. */
export interface StyleSource {
  id: string
  age: number
  gender: string
  occupation: string
  /** The life generator's English note on how they talk. */
  speech?: string
  style?: SpeechStyle
  approach?: { register?: string; openness?: string }
}

const SERVICE = /hotel|clerk|shop|staff|waiter|waitress|concierge|reception|bank|sales|flight|nurse|bartender|cashier|guide/i
const MANUAL = /construction|builder|carpenter|mover|delivery|driver|plumber|electrician|fisherman|chef|cook|security/i
const OFFICIAL = /police|officer|civil servant|embassy|diplomat/i

function seeded(s: string) {
  let h = 2166136261
  for (let i = 0; i < s.length; i++) h = Math.imul(h ^ s.charCodeAt(i), 16777619)
  let x = h >>> 0 || 1
  return () => ((x = (Math.imul(x, 1664525) + 1013904223) >>> 0) / 4294967296)
}

/** A person's speech style: the one written for them, or one made up from
 *  who they are. */
export function styleOf(p: StyleSource): SpeechStyle {
  if (p.style && REGISTERS.includes(p.style.register)) return p.style
  const r = seeded(`style:${p.id}`)
  const note = `${p.speech ?? ''} ${p.occupation}`.toLowerCase()
  const female = p.gender.startsWith('f')
  const { age } = p
  const dialect: Dialect = /kansai|osaka|kyoto|kobe/.test(note)
    ? 'kansai'
    : /hakata|fukuoka|kyushu/.test(note)
      ? 'hakata'
      : /hiroshima/.test(note)
        ? 'hiroshima'
        : /tohoku|tōhoku|sendai|aomori|akita/.test(note)
          ? 'tohoku'
          : 'standard'
  const manual = MANUAL.test(note)
  const service = SERVICE.test(note)
  const official = OFFICIAL.test(note)
  const written = p.approach?.register
  let register: Register =
    written === 'keigo' || written === 'polite' || written === 'casual'
      ? written
      : age < 25 || (age < 32 && !service && !official && r() < 0.35)
        ? 'casual'
        : official || (service && r() < 0.6)
          ? 'keigo'
          : 'polite'
  // Gruff older men and some manual workers talk down to strangers.
  if (/rough|blunt|gruff|curt/.test(note) || (!female && manual && r() < 0.5) || (!female && age >= 68 && r() < 0.35)) register = register === 'keigo' ? 'polite' : 'rough'
  if (register === 'rough' && written === 'polite') register = 'polite'
  const slang: SpeechStyle['slang'] = /slang/.test(note) ? (age < 25 ? 3 : 2) : age < 20 ? (r() < 0.5 ? 3 : 2) : age < 25 ? (r() < 0.5 ? 2 : 1) : age < 35 && r() < 0.5 ? 1 : 0
  const endings: string[] = []
  const fillers: string[] = []
  let self = female ? '私' : age < 30 || manual ? '俺' : '僕'
  if (dialect === 'kansai') {
    endings.push('〜やん', '〜ねん')
    fillers.push('ほんま', 'めっちゃ')
    if (female && age < 40) self = 'うち'
  } else if (dialect === 'hakata') {
    endings.push('〜けん', '〜と？')
    fillers.push('よか')
  } else if (dialect === 'hiroshima') {
    endings.push('〜じゃけえ', '〜じゃろ')
    fillers.push('ぶち')
  } else if (dialect === 'tohoku') {
    endings.push('〜だべ')
    fillers.push('んだ')
  } else if (register === 'rough') {
    endings.push('〜だろ', age >= 60 ? '〜かい' : '〜ぞ')
    fillers.push('おい', 'まあ')
    if (age >= 68 && r() < 0.4) self = 'わし'
  } else if (manual && !female && age < 35) {
    endings.push('〜っす')
    fillers.push('マジっすか', 'うっす')
  } else if (age < 25) {
    endings.push(female ? '〜よね' : '〜っしょ', '〜じゃん')
    fillers.push('なんか', female ? 'てか' : 'マジで')
    if (female && slang >= 2 && r() < 0.5) self = 'あたし'
  } else if (age >= 60) {
    endings.push(female ? '〜わね' : '〜かね', female ? '〜のよ' : '〜だな')
    fillers.push(female ? 'あらまあ' : 'うーん', 'まあ')
  } else if (register === 'keigo') {
    endings.push('〜でございます', '〜ますね')
    fillers.push('えー', '恐れ入りますが')
    if (!female) self = '私'
  } else {
    endings.push(r() < 0.5 ? '〜ですね' : '〜かな', '〜よね')
    fillers.push(r() < 0.5 ? 'えーと' : 'あの', 'そうですね')
  }
  const swears = register === 'rough' || (!female && age < 30 && slang >= 2 && r() < 0.5)
  const aizuchi =
    dialect === 'kansai'
      ? ['うんうん', 'せやな', 'ほんまに']
      : register === 'keigo'
        ? ['はい', 'ええ', 'さようでございますか']
        : register === 'rough'
          ? ['おう', 'ああ', 'ふーん']
          : age < 25
            ? ['うんうん', 'まじで', 'わかる']
            : register === 'polite'
              ? ['はい', 'へえ', 'そうなんですね']
              : ['うん', 'へえ', 'そうそう']
  const pace: Pace = age >= 68 ? 'slow' : age < 25 && r() < 0.5 ? 'fast' : r() < 0.15 ? 'fast' : r() < 0.15 ? 'slow' : 'normal'
  const toward: SpeechStyle['toward'] = []
  // Some keep it polite even with friends and family.
  if (/always polite|formal with everyone|stiff/.test(note)) toward.push({ to: 'friend', register: 'polite' }, { to: 'peer', register: 'polite' })
  return { register, dialect, slang, endings, fillers, self, swears, toward, aizuchi, pace }
}

/** A style from untrusted input (the live chat request), or undefined. */
export function cleanStyle(v: unknown): SpeechStyle | undefined {
  const s = v as Partial<SpeechStyle> | null
  if (!s || typeof s !== 'object' || !REGISTERS.includes(s.register as Register)) return undefined
  const words = (a: unknown) =>
    Array.isArray(a)
      ? a
          .slice(0, 4)
          .filter((x): x is string => typeof x === 'string')
          .map((x) => x.slice(0, 12))
      : []
  return {
    register: s.register as Register,
    dialect: DIALECTS.includes(s.dialect as Dialect) ? (s.dialect as Dialect) : 'standard',
    slang: ([0, 1, 2, 3] as const).find((n) => n === s.slang) ?? 0,
    endings: words(s.endings),
    fillers: words(s.fillers),
    self: typeof s.self === 'string' ? s.self.slice(0, 4) : '',
    swears: s.swears === true,
    toward: Array.isArray(s.toward)
      ? s.toward
          .slice(0, 12)
          .filter((t) => LISTENERS.includes(t?.to) && REGISTERS.includes(t?.register))
          .map((t) => ({ to: t.to, register: t.register }))
      : [],
    aizuchi: words(s.aizuchi),
    pace: PACES.includes(s.pace as Pace) ? (s.pace as Pace) : undefined,
    quirks: typeof s.quirks === 'string' ? s.quirks.slice(0, 160) : undefined,
  }
}

/** The JSON schema of a style, for the writers' structured output. */
export const STYLE_SCHEMA = {
  type: 'object',
  additionalProperties: false,
  required: ['register', 'dialect', 'slang', 'endings', 'fillers', 'self', 'swears', 'toward', 'aizuchi', 'pace', 'quirks'],
  properties: {
    register: { type: 'string', enum: [...REGISTERS], description: 'How they talk to a stranger' },
    dialect: { type: 'string', enum: [...DIALECTS] },
    slang: { type: 'integer', enum: [0, 1, 2, 3], description: '0 none, 1 light, 2 lots of youth slang, 3 heavy' },
    endings: { type: 'array', items: { type: 'string' }, description: '1-3 sentence-ending habits in Japanese, e.g. 〜っす, 〜じゃん, 〜わね' },
    fillers: { type: 'array', items: { type: 'string' }, description: '1-3 fillers or pet words in Japanese, e.g. えーと, なんか, まあ' },
    self: { type: 'string', description: 'What they call themselves: 私, 僕, 俺, あたし, うち, わし...' },
    swears: { type: 'boolean', description: 'Mild swearing when annoyed (くそ, やべえ); never slurs' },
    toward: {
      type: 'array',
      description: 'Only where they break the usual pattern (e.g. stays polite with friends, or casual with their boss)',
      items: {
        type: 'object',
        additionalProperties: false,
        required: ['to', 'register'],
        properties: { to: { type: 'string', enum: [...LISTENERS] }, register: { type: 'string', enum: [...REGISTERS] } },
      },
    },
    aizuchi: { type: 'array', items: { type: 'string' }, description: '2-3 backchannels they make while listening, in Japanese, e.g. うんうん, へえ, はい, せやな' },
    pace: { type: 'string', enum: [...PACES], description: 'How fast they talk' },
    quirks: { type: 'string', description: 'One short English note on anything else about how they talk (laughs a lot, trails off, talks over people), or ""' },
  },
}

/** The register guide every writer gets. */
export const REGISTER_GUIDE = `Registers (how formally someone speaks; it depends on who they're talking to, as in real Japanese):
${REGISTERS.slice()
  .reverse()
  .map((r) => `- ${REGISTER_TEXT[r]}`)
  .join('\n')}
Usual shifts: keigo or polite with customers, strangers, seniors and officials; casual with friends, family, peers and juniors; a senior answers a junior casually while the junior stays polite; a clerk who uses keigo with a stranger is friendlier with a regular. Slang and dialect show most in casual speech. Make each speaker's voice distinct: their endings, fillers and what they call themselves should be recognisable.`
