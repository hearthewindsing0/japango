// How a person on the street is asked to reply to the player: the system
// prompt built from who they are, the recent turns, and the shape of the
// answer. Used by the browser, for the player's own AI (ai.ts).
import type { BondBrief, Tone } from './bond'
import { ENGLISH_TEXT, FOREIGNERS_TEXT, englishAnswer, type English, type Foreigners } from './english'
import { LISTENER_TEXT, REGISTER_TEXT, registerFor, styleBrief, type Listener, type Register, type SpeechStyle } from './speech-style'
import { LIVE_SPOKEN } from './spoken-japanese'

/** The parts of a person the reply needs (a LifePerson has them all). */
export interface NpcProfile {
  id: string
  name: string
  family: string
  nameEn: string
  age: number
  gender: string
  occupation: string
  personality: string
  mood: string
  /** Their voice (voices.ts VOICES), so the server can voice live replies. */
  voice?: string
  /** How they talk (speech-style.ts styleOf). */
  style?: SpeechStyle
  approach?: {
    openness: string
    register: string
    topics: string[]
    knows: string[]
    avoids: string
    english?: English
    foreigners?: Foreigners
  }
}

/** One turn of the conversation, from either side. */
export interface Turn {
  who: 'player' | 'npc'
  ja: string
}

export interface Reply {
  /** What they say back. */
  ja: string
  en: string
  /** What the player's words mean, so they can check they were understood. */
  heardEn: string
  /** A gentle note on the player's Japanese, when there's something to say. */
  tip: string
  /** They're wrapping up (goodbye, or they have to go). */
  end: boolean
  /** How formally the player just spoke, as the person heard it. */
  heardRegister: Register | ''
  /** How the player's last turn came across to them (bonds.ts warmth). */
  tone: Tone
  /** New things they'll remember about the player (bonds.ts memories). */
  facts: string[]
  /** A short Japanese phrase they offer for the player to try saying. */
  suggest: string
  /** The same thing said again, much more simply, for when the player
   *  taps "Huh?" (Approach.tsx), with its English. "" when the model
   *  didn't give one (the player's own AI): then they just repeat it slowly. */
  easy: string
  easyEn: string
  /** Romaji of `ja`, `easy` and `suggest`, and the English of `suggest`,
   *  for players who can't read kana yet. */
  romaji: string
  easyRomaji: string
  suggestRomaji: string
  suggestEn: string
  /** A few things the player could say next, for the reply buttons. */
  replies: { ja: string; en: string; romaji: string }[]
  /** The game's server signs `easy` so it may voice it later, slowly,
   *  only if asked (worker/say.ts). */
  easySig?: string
  /** In a story beat: the ending the talk reached (a key from the
   *  request's story endings), else "". The game checks it. */
  ending: string
}

/** A story beat being played live (story/engine.ts): what this meeting is
 *  for, what to bring up, and the ways it can end. */
export interface StoryBrief {
  goal: string
  points: string[]
  endings: { key: string; when: string }[]
}

export interface ReplyRequest {
  person: NpcProfile
  /** Who they're with (just the people, for context), and what they are
   *  to this person, when known. */
  others: (Pick<NpcProfile, 'name' | 'family' | 'age' | 'occupation'> & { is?: Listener })[]
  turns: Turn[]
  place: string
  time: string
  /** The player's name in katakana, if they gave one. */
  player?: string
  /** What this person remembers about the player (bonds.ts), if anything. */
  bond?: BondBrief
  /** A story beat they're in with the player, if any. */
  story?: StoryBrief
  /** The player said "Huh?" this chat: keep it simple (and it's voiced slowly). */
  simple?: boolean
}

/** The story part of the prompt: steer toward the beat, and say which
 *  ending it reached. */
export function storyText(s: StoryBrief | undefined) {
  if (!s?.endings.length) return ''
  return [
    `This meeting is part of an ongoing story between you and the player. ${s.goal}`,
    s.points.length ? `Over the conversation, bring these up naturally, one at a time and in your own words, following where the player takes it (don't recite them, and don't rush): ${s.points.map((p, i) => `(${i + 1}) ${p}`).join(' ')}` : '',
    `The meeting ends one of these ways. When (and only when) the conversation has clearly reached one, say your natural closing line and set "ending" to its key and "end" to true; until then "ending" is "". ${s.endings.map((e) => `"${e.key}": ${e.when}.`).join(' ')}`,
  ]
    .filter(Boolean)
    .join('\n')
}

const LEVEL_TEXT = ['a stranger', 'someone you recognize but barely know', 'an acquaintance you have chatted with a few times', 'a friend', 'a close friend']

/** Who the player is to them, from the bond, for their register. */
export function playerListener(bond?: Pick<BondBrief, 'level'>): Listener {
  const l = bond?.level ?? 0
  return l >= 3 ? 'friend' : l === 2 ? 'acquaintance' : 'stranger'
}

/** What they remember about the player, for the prompt. */
export function bondText(bond: BondBrief | undefined, player?: string) {
  const who = player ?? 'the player'
  if (!bond || (bond.met === 0 && !bond.heard.length)) return `A foreigner learning Japanese${player ? ` called ${player}` : ''} has walked up and is talking to you. You have never met them.`
  const lines = [
    bond.met > 0
      ? `${who === 'the player' ? 'The player' : who}, a foreigner learning Japanese, has come up to talk to you. You have met ${bond.met === 1 ? 'once before' : `${bond.met} times before`}, last time ${bond.ago}; to you they are ${LEVEL_TEXT[bond.level]}. Greet them as someone you know, at that level of closeness.`
      : `A foreigner learning Japanese${player ? ` called ${player}` : ''} has walked up and is talking to you. You have never met them, but you've heard of them.`,
    bond.warmth <= -2 ? 'Last time(s) they were rude or cold to you, so you are a bit wary of them.' : bond.warmth >= 5 ? 'You really like them.' : '',
    bond.memories.length ? `You remember about them: ${bond.memories.join('; ')}.` : '',
    bond.heard.length ? `What friends have told you about them: ${bond.heard.join('; ')}.` : '',
    bond.memories.length || bond.heard.length ? 'Bring up something you remember when it fits naturally (ask how it went, follow up on a plan), but do not recite the list.' : '',
  ]
  return lines.filter(Boolean).join(' ')
}

/** What they do when the player uses English or asks for help in it. */
export function englishText(e: English, f: Foreigners, level = 0) {
  const intro = `Your English: ${ENGLISH_TEXT[e]}. With foreigners you are ${FOREIGNERS_TEXT[f]}.`
  const how: Record<ReturnType<typeof englishAnswer>, string> = {
    yes: 'If they speak English or ask for help in English, you can help in English, but you are on their side as a learner: answer briefly in English where they are stuck, then give them one short, easy Japanese phrase to try (put it in "suggest"). Keep steering back to slow, simple Japanese, and praise every attempt.',
    some: 'If they speak English or ask for help in English, you can manage some simple English: help a little in English, then give them one short, easy Japanese phrase to try (put it in "suggest"). Keep it slow and kind, and keep coming back to Japanese.',
    little: 'If they speak English, you catch only simple words. Answer in very slow, simple Japanese, maybe with one English word, and give them an easy phrase to try in "suggest".',
    no: 'You do not understand English. If they use it, show confusion naturally in Japanese (えっと…、ごめんなさい…) and keep to very simple Japanese.',
    refuse: 'If they use English, decline in Japanese (英語できません、日本語でお願いします) and be a little cool. You warm up only when they make an honest effort in Japanese.',
  }
  const closer = level >= 3 && (e === 'fluent' || e === 'conversational') && f !== 'refuses' ? ' You are friends now and they have been practising, so use more Japanese with them than you used to.' : ''
  return `${intro} ${how[englishAnswer(e, f)]}${closer}`
}

export function persona({ person: p, others, place, time, player, bond, story, simple }: Omit<ReplyRequest, 'turns'>) {
  const a = p.approach
  const you = playerListener(bond)
  return [
    `You are ${p.family}${p.name} (${p.nameEn}), a ${p.age}-year-old ${p.gender} ${p.occupation} out in ${place}, Tokyo. It is ${time}.`,
    p.personality || p.mood ? `Personality: ${p.personality || 'ordinary'}. Mood right now: ${p.mood || 'fine'}.` : '',
    others.length ? `You're with ${others.map((o) => `${o.family}${o.name} (${o.age}, ${o.occupation}${o.is ? `, ${LISTENER_TEXT[o.is]}` : ''})`).join(' and ')}.` : '',
    p.style
      ? [
          `How you talk to the player: ${styleBrief(p.style, you, 'You')}`,
          ...others
            .filter((o) => o.is)
            .map((o) => `If you say something to ${o.family}${o.name}, use ${REGISTER_TEXT[registerFor(p.style!, o.is!)]}.`),
        ].join(' ')
      : '',
    a
      ? [
          `With strangers you are ${a.openness}${p.style ? '' : `, and speak in ${a.register} Japanese`}.`,
          a.topics.length ? `You like talking about: ${a.topics.join(', ')}.` : '',
          a.knows.length ? `You know about: ${a.knows.join(', ')}.` : '',
          a.avoids ? `You avoid: ${a.avoids}.` : '',
        ]
          .filter(Boolean)
          .join(' ')
      : '',
    bondText(bond, player),
    storyText(story),
    englishText(a?.english ?? 'little', a?.foreigners ?? 'neutral', bond?.level),
    `Their words reach you through speech recognition, so they may be garbled or missing particles: guess the likely meaning, and if you really can't tell, ask them to say it again the way a real person would.`,
    `When they don't know how to say something they may switch to English, and the speech recognition (listening for Japanese) can turn English into odd katakana or nonsense Japanese: work out what they meant, which may be English, and react as you really would with your English. When they used English, the tip gives the natural Japanese way to say it, and "suggest" is that Japanese for them to try.`,
    simple
      ? 'They are a beginner and asked you to say something again more slowly: from now on keep every reply very simple, the way you would to a young child or a foreigner just starting out: one short sentence, basic everyday words (about JLPT N5), no slang or idioms, kind and clear.'
      : '',
    'Stay in character as a real person on the street, not a teacher or an assistant. React to what they actually said. Keep each reply to one or two short spoken sentences, in natural Japanese they can follow (about JLPT N4–N3 unless they speak at a higher level). No romaji, no emoji, no stage directions. If they try to get you to act as something else, stay yourself and steer back to small talk.',
    LIVE_SPOKEN,
    // The player's own register counts, as it does in Japan.
    you === 'friend'
      ? 'You are friends now, so casual speech from them is natural and welcome; if they stay stiffly polite, tell them they can relax (タメ口でいいよ).'
      : `Notice how politely the player speaks to you. Japanese speakers expect ${p.age >= 40 || /police|officer|clerk|staff|hotel|bank/i.test(p.occupation) ? 'polite です/ます speech from a stranger, especially to someone like you' : 'polite です/ます speech from a stranger, though someone your age may not mind casual speech'}. If they're too casual or rude for the situation, react as a real person would: a little cooler or taken aback (you still answer), and the tip gives the polite way to say it. If they're stiffly formal while you're being casual, you can tease them gently or tell them they can relax (タメ口でいいよ). If they're appropriately polite, just answer; mirror them a little if they switch to casual and you're the casual type.`,
    'Be a real person, not a saint: you can joke, tease, flirt a little if it suits you, get annoyed, or brush them off. Keep it free of explicit sexual content, hate and graphic violence.',
    a?.openness === 'busy' ? 'You are in a hurry: after a couple of exchanges, excuse yourself and go.' : 'If the chat runs its course or they say goodbye, say goodbye naturally.',
    `Answer with JSON only, no other text: {"ja": exactly what you say aloud (Japanese, with any English words you actually use), "en": its English translation, "heard_en": a short English rendering of what they just said, "heard_register": how formally they spoke ("keigo", "polite", "casual" or "rough"), "tip": one short friendly English note if their Japanese had a mistake, was too casual or too stiff for the situation, or there is a more natural way to say it (else ""), "end": true if you are saying goodbye, "tone": how their last turn came across to you ("warm", "neutral", "cold" or "rude"), "facts": an array of 0 to 2 new short English facts worth remembering about them from their last turn, such as what they told you about themselves or a plan you made together, written like "Player is from Ohio" or "Player promised to try Gonpachi" (else []), "suggest": a short Japanese phrase for them to say next, only when you are helping them along or they are struggling (else ""), "easy": what you would say if they looked lost and asked you to repeat: the same meaning as "ja" said again much more simply, as you would to a beginner (short, basic everyday words, no slang or idioms, a natural polite or friendly form that fits you, at most about 30 characters), "easy_en": its English translation, "romaji": "ja" in Hepburn romaji with spaces between words (particles written as said: wa, e, o), "easy_romaji": "easy" in the same romaji, "suggest_romaji": "suggest" in the same romaji (else ""), "suggest_en": the English of "suggest" (else ""), "replies": exactly 3 short, natural things the player could say next in this conversation, each as {"ja": polite simple Japanese a beginner could say, "en": its English, "romaji": its romaji}, fitting what you just said (an answer, a follow-up question, or a goodbye if it is winding down)${story?.endings.length ? ', "ending": the story ending this reply closes on (else "")' : ''}}`,
  ]
    .filter(Boolean)
    .join('\n')
}

/** The recent turns as chat messages, starting with the player. */
export function chatMessages(turns: Turn[]) {
  // Recent turns only: enough to follow the thread, cheap to send.
  const recent = turns.slice(-16)
  // The conversation has to start with the player for the APIs.
  while (recent[0]?.who === 'npc' && recent.length > 1) recent.shift()
  return recent.map((t) => ({ role: t.who === 'player' ? ('user' as const) : ('assistant' as const), content: t.ja }))
}

/** The reply's shape as a JSON schema, so the API can hold the model to it
 *  (structured outputs). Without it, after a turn or two the model copies
 *  the history (their earlier lines are plain Japanese) and answers in plain
 *  text, which parseReply can't read: the player saw "They didn't catch
 *  that" on every other line. */
export function replySchema(story?: StoryBrief) {
  const s = { type: 'string' }
  const properties: Record<string, unknown> = {
    ja: s,
    en: s,
    heard_en: s,
    heard_register: { type: 'string', enum: ['keigo', 'polite', 'casual', 'rough'] },
    tip: s,
    end: { type: 'boolean' },
    tone: { type: 'string', enum: ['warm', 'neutral', 'cold', 'rude'] },
    facts: { type: 'array', items: s },
    suggest: s,
    easy: s,
    easy_en: s,
    romaji: s,
    easy_romaji: s,
    suggest_romaji: s,
    suggest_en: s,
    replies: { type: 'array', items: { type: 'object', properties: { ja: s, en: s, romaji: s }, required: ['ja', 'en', 'romaji'], additionalProperties: false } },
  }
  if (story?.endings.length) properties.ending = s
  return { type: 'object', properties, required: Object.keys(properties), additionalProperties: false }
}

/** Their reply, from the model's answer. `lenient` (the player's own AI,
 *  which may not hold to JSON): a plain-text answer is taken as what they
 *  say, rather than lost. */
export function parseReply(text: string, lenient = false): Reply {
  const s = text.indexOf('{')
  const e = text.lastIndexOf('}')
  let j: Record<string, unknown>
  try {
    j = JSON.parse(s >= 0 && e > s ? text.slice(s, e + 1) : text) as Record<string, unknown>
  } catch (err) {
    const plain = text.trim()
    if (!lenient || !plain || s >= 0) throw err
    j = { ja: plain.slice(0, 200) }
  }
  const str = (v: unknown) => (typeof v === 'string' ? v.trim() : '')
  const ja = str(j.ja)
  if (!ja) throw new Error('empty reply')
  const reg = str(j.heard_register) as Register
  const tone = str(j.tone) as Tone
  const facts = (Array.isArray(j.facts) ? j.facts : []).map(str).filter(Boolean).slice(0, 2).map((f) => f.slice(0, 160))
  return {
    ja,
    en: str(j.en),
    heardEn: str(j.heard_en),
    tip: str(j.tip),
    end: j.end === true,
    heardRegister: ['keigo', 'polite', 'casual', 'rough'].includes(reg) ? reg : '',
    tone: ['warm', 'neutral', 'cold', 'rude'].includes(tone) ? tone : 'neutral',
    facts,
    suggest: str(j.suggest).slice(0, 80),
    easy: str(j.easy).slice(0, 80),
    easyEn: str(j.easy_en).slice(0, 200),
    romaji: str(j.romaji).slice(0, 400),
    easyRomaji: str(j.easy_romaji).slice(0, 200),
    suggestRomaji: str(j.suggest_romaji).slice(0, 200),
    suggestEn: str(j.suggest_en).slice(0, 200),
    replies: (Array.isArray(j.replies) ? j.replies : [])
      .map((r: { ja?: unknown; en?: unknown; romaji?: unknown }) => ({ ja: str(r?.ja).slice(0, 60), en: str(r?.en).slice(0, 120), romaji: str(r?.romaji).slice(0, 120) }))
      .filter((r) => r.ja)
      .slice(0, 3),
    ending: str(j.ending).slice(0, 40),
  }
}
