// Conversations people have at the game's talking spots, written ahead of
// time by Claude. Writes public/talk/<area>.json (the scripts, with
// English); scripts/voice-conversations.mjs then voices each line with
// VOICEVOX, and scripts/build-dict.mjs splits the lines into words for
// furigana and word cards.
//
// Written for realism, with the strongest model, because it happens once:
//   1. A draft by Claude Opus, shown how real spoken Japanese works
//      (src/game/spoken-japanese.ts: rules plus short example scenes we
//      wrote) and a style sheet for each speaker (speech-style.ts).
//   2. A native-ear critic pass: every line scored "would a Tokyoite of
//      this age, in this relationship, actually say this?", with fixes.
//   3. A rewrite of the weak lines, then the critic again, up to --rounds
//      times (default 2) until every line scores 4 or more.
// The scores are kept with each scene (qa) so a person can spot-check the
// weakest lines first. Lines also carry how they're performed: the pause
// before them, cutting in, the listener's aizuchi during them, the tone of
// voice, and a reading for words a voice engine might misread.
//
// Signs in to the Claude API with workload identity federation (the
// ANTHROPIC_FEDERATION_RULE_ID, ANTHROPIC_ORGANIZATION_ID and
// ANTHROPIC_IDENTITY_TOKEN_FILE variables the Conversations workflow sets)
// or, failing that, an ANTHROPIC_API_KEY.
//
// Usage: bun scripts/fetch-conversations.mjs [--redo] [--only=<id>,<id>] [--preview] [--rounds=N]
// Scenes already written are kept; --redo writes them all again.
// --preview writes the scenes to public/talk/<area>.preview.json instead,
// leaving the live ones alone, so they can be compared before and after.
import Anthropic from '@anthropic-ai/sdk'
import { existsSync } from 'node:fs'
import { appendFile, mkdir, readFile, rm, writeFile } from 'node:fs/promises'
import { AREA } from './area.mjs'
import { VOICES } from './voices.mjs'
import { REGISTER_GUIDE, REGISTERS, registerFor, styleBrief } from '../src/game/speech-style.ts'
import { CRITIC_RUBRIC, EXEMPLARS, SPOKEN_RULES } from '../src/game/spoken-japanese.ts'

const MODEL = 'claude-opus-5-5'
/** Dollars per million tokens (input, output, cache write, cache read). */
const PRICE = { in: 4, out: 20, write: 5, read: 0.2 }
const arg = (name) => process.argv.find((a) => a.startsWith(`--${name}=`))?.slice(name.length + 3)
const REDO = process.argv.includes('--redo')
const only = arg('only')
  ?.split(',')
  .map((s) => s.trim())
  .filter((s) => s && s !== 'all')
const ONLY = only?.length ? only : undefined
const PREVIEW = process.argv.includes('--preview')
const ROUNDS = Number(arg('rounds') ?? 2)
const env = process.env
const federated = env.ANTHROPIC_FEDERATION_RULE_ID && env.ANTHROPIC_ORGANIZATION_ID && (env.ANTHROPIC_IDENTITY_TOKEN_FILE || env.ANTHROPIC_IDENTITY_TOKEN)
if (!federated && !env.ANTHROPIC_API_KEY) throw new Error('Set up workload identity federation (see .github/workflows/conversations.yml) or ANTHROPIC_API_KEY')
console.log(`Claude API: ${env.ANTHROPIC_API_KEY ? 'API key' : 'workload identity federation'}`)

// Where people stop and talk. The crossing spot is the pavement outside
// ALMOND, Roppongi's classic meeting point, on the corner of the crossing.
const map = JSON.parse(await readFile(`data/${AREA.id}.map.json`, 'utf8'))
const almond = (map.pois ?? []).find((p) => p.name === 'ALMOND') ?? map.spawn
const near = (x, y, r) =>
  (map.pois ?? [])
    .filter((p) => Math.hypot(p.x - x, p.y - y) < r && p.name)
    .map((p) => `${p.name}${p.nameEn && p.nameEn !== p.name ? ` (${p.nameEn})` : ''}${p.cu ? `, ${p.cu}` : ''}`)
const SPOTS = [
  {
    id: 'crossing',
    name: '六本木交差点',
    nameEn: 'Roppongi Crossing',
    x: Math.round(almond.x * 10) / 10,
    y: Math.round(almond.y * 10) / 10,
    about:
      'Roppongi Crossing (六本木交差点), where Roppongi-dori meets Gaien-Higashi-dori under the Shuto Expressway. The speakers stand on the pavement outside ALMOND (アマンド), the pink café that has been the classic Roppongi meeting point for decades. Roppongi Station exits are on every corner (Hibiya Line and Oedo Line). Tokyo Midtown is a few minutes north along Gaien-Higashi-dori, Roppongi Hills a few minutes west along Roppongi-dori.',
  },
]

// How each speaker talks (src/game/speech-style.ts): their register with a
// stranger, dialect, slang, habits.
const S = (register, o = {}) => ({ register, dialect: 'standard', slang: 0, endings: [], fillers: [], self: '私', swears: false, toward: [], aizuchi: [], pace: 'normal', ...o })

// What the conversations are about. `when` is the time of day they fit
// (morning 5-10, lunch 10-14, afternoon 14-17, evening 17-21, night 21-5);
// `weather` is 'any' or 'rain'. `cast` is the two speakers in order: who
// they are, how they talk, and what the other is to them (a listener kind
// from speech-style.ts), so the register follows the relationship: a junior
// polite to their senpai who answers casually, a clerk in keigo, friends in
// slang, an Osaka mother in Kansai-ben.
const SCENES = [
  {
    id: 'late-friend', spot: 'crossing', when: ['evening'], weather: 'any',
    seed: 'Two friends meet outside ALMOND for dinner. One arrives a few minutes late and apologises; they decide where to eat.',
    cast: [
      { about: 'woman, 24, shop assistant in Roppongi Hills, bubbly', to: 'friend', style: S('casual', { slang: 2, endings: ['〜じゃん', '〜よね'], fillers: ['なんか', 'てか'], aizuchi: ['うんうん', 'わかる', 'えー'], pace: 'fast', quirks: 'Stretches words when excited (ごめーん, やばーい) and laughs at her own jokes.' }) },
      { about: 'woman, 25, office worker, teasing but warm', to: 'friend', style: S('polite', { slang: 1, endings: ['〜よ', '〜でしょ'], fillers: ['えー', 'もう'], self: 'あたし', aizuchi: ['ふーん', 'はいはい', 'うん'], quirks: 'Teases with a straight face, then gives in.' }) },
    ],
  },
  {
    id: 'lunch-senpai', spot: 'crossing', when: ['lunch'], weather: 'any',
    seed: 'A senior and a junior from the same sales team choose lunch: ramen or curry nearby, and worry about the queue. The junior calls him 先輩 and stays polite; he answers casually and treats her.',
    cast: [
      { about: 'man, 34, sales team senior (senpai), easygoing', to: 'junior', style: S('polite', { slang: 1, endings: ['〜だな', '〜じゃん'], fillers: ['まあ', 'よし', 'んー'], self: '俺', aizuchi: ['おう', 'うん', 'あー'], pace: 'slow', quirks: 'Answers in short phrases; makes decisions out loud.' }) },
      { about: 'woman, 23, new employee in her first year', to: 'senior', style: S('polite', { slang: 1, endings: ['〜ですよね', '〜っけ'], fillers: ['あの', 'えっと'], aizuchi: ['はい', 'そうですね', 'へえ'], quirks: 'Hedges with あの and trails off rather than ask directly.' }) },
    ],
  },
  {
    id: 'no-umbrella', spot: 'crossing', when: ['evening', 'night'], weather: 'rain',
    seed: 'It started raining. An older lady waiting at the crossing has no umbrella; a young man she does not know suggests the convenience store and walks her there under his umbrella.',
    cast: [
      { about: 'woman, 72, lives in Roppongi, gracious and old-fashioned', to: 'stranger', style: S('polite', { endings: ['〜わね', '〜のよ', '〜かしら'], fillers: ['あらまあ', 'まあ'], aizuchi: ['ええ', 'まあ', 'そうなの'], pace: 'slow', quirks: 'Old-Tokyo refined speech; thanks people more than once.' }) },
      { about: 'man, 28, office worker, kind', to: 'stranger', style: S('polite', { endings: ['〜ですよ', '〜ましょうか'], fillers: ['あ', 'えっと'], self: '僕', aizuchi: ['はい', 'いえいえ'], quirks: 'A little shy; offers help in half-sentences (よかったら…).' }) },
    ],
  },
  {
    id: 'last-train', spot: 'crossing', when: ['night'], weather: 'any',
    seed: 'After drinks, two old friends debate catching the last train or going to karaoke until the first train.',
    cast: [
      { about: 'man, 27, IT engineer, a bit tipsy, loud', to: 'friend', style: S('casual', { slang: 2, endings: ['〜じゃね？', '〜っしょ'], fillers: ['マジで', 'いや'], self: '俺', swears: true, aizuchi: ['な', 'だろ', 'いや'], pace: 'fast', quirks: 'A bit drunk: loud, repeats himself, talks over his friend.' }) },
      { about: 'man, 27, bank clerk, sensible but gives in', to: 'friend', style: S('polite', { slang: 1, endings: ['〜だろ', '〜って'], fillers: ['いやいや', 'まあ'], self: '俺', aizuchi: ['うん', 'はいはい', 'まあな'], quirks: 'Sighs before giving in.' }) },
    ],
  },
  {
    id: 'monday-morning', spot: 'crossing', when: ['morning'], weather: 'any',
    seed: 'A department head and one of his staff bump into each other coming up from the station exit on the way to work and chat about their weekend. She calls him 部長 and uses respectful forms; he talks casually.',
    cast: [
      { about: 'man, 52, department head (部長), friendly boss', to: 'junior', style: S('polite', { endings: ['〜かね', '〜だな'], fillers: ['いやあ', 'まあ'], self: '僕', aizuchi: ['うん', 'ほう', 'そうか'], pace: 'slow', quirks: 'Chuckles; tells a little too much about his golf.' }) },
      { about: 'woman, 29, his staff member, careful and bright', to: 'senior', style: S('polite', { endings: ['〜ですね', '〜ますか'], fillers: ['あ', 'そうなんです'], toward: [{ to: 'senior', register: 'keigo' }], aizuchi: ['はい', 'ええ', 'そうなんですか'], quirks: 'Bright, quick aizuchi; deflects compliments.' }) },
    ],
  },
  {
    id: 'directions', spot: 'crossing', when: ['lunch', 'afternoon', 'evening'], weather: 'any',
    seed: 'A visitor from Fukuoka asks a local office worker the way to Tokyo Midtown. She tries to speak standard polite Japanese but Hakata-ben keeps slipping out; he answers in polite standard Japanese.',
    cast: [
      { about: 'woman, 30, visiting from Fukuoka, cheerful', to: 'stranger', style: S('polite', { dialect: 'hakata', endings: ['〜と？', '〜けん'], fillers: ['あの', 'よかった'], self: 'うち', aizuchi: ['はい', 'へえ', 'そうなんや'], quirks: 'Catches herself when dialect slips out and laughs about it.' }) },
      { about: 'man, 41, office worker in Roppongi, helpful', to: 'stranger', style: S('polite', { endings: ['〜ですね', '〜ますよ'], fillers: ['えーと', 'そうですね'], aizuchi: ['ええ', 'はいはい'], quirks: 'Points while explaining; repeats the key turn twice.' }) },
    ],
  },
  {
    id: 'students-cafe', spot: 'crossing', when: ['afternoon'], weather: 'any',
    seed: 'Two high school girls waiting for a third friend who is running late, deciding to wait in a café and gossiping about her.',
    cast: [
      { about: 'girl, 17, high school student, dramatic', to: 'friend', style: S('casual', { slang: 3, endings: ['〜すぎ', '〜じゃん'], fillers: ['え、待って', 'ガチで'], self: 'うち', aizuchi: ['それな', 'わかる', 'え、うそ'], pace: 'fast', quirks: 'Dramatic; exaggerates everything.' }) },
      { about: 'girl, 17, high school student, deadpan', to: 'friend', style: S('casual', { slang: 3, endings: ['〜なんだけど', '〜くない？'], fillers: ['それな', 'てか'], self: 'あたし', aizuchi: ['ん', 'それな', 'うける'], quirks: 'Deadpan one-word answers.' }) },
    ],
  },
  {
    id: 'mother-daughter', spot: 'crossing', when: ['afternoon'], weather: 'any',
    seed: 'A mother visiting from Osaka and her adult daughter who lives in Tokyo, talking about the season and what to buy at the drugstore. The mother speaks Kansai-ben; the daughter has picked up Tokyo speech but slips back into Kansai-ben with her mother.',
    cast: [
      { about: 'woman, 58, visiting from Osaka, chatty and fussing', to: 'family', style: S('polite', { dialect: 'kansai', endings: ['〜やん', '〜やで', '〜へん'], fillers: ['ほんま', 'あんた'], self: 'うち', aizuchi: ['うんうん', 'せやろ', 'ほんまに'], pace: 'fast', quirks: 'Fusses, jumps topics, answers her own questions.' }) },
      { about: 'woman, 30, her daughter, designer living in Tokyo', to: 'family', style: S('polite', { slang: 1, endings: ['〜じゃん', '〜やろ'], fillers: ['もう', 'お母さん'], aizuchi: ['うん', 'はいはい', 'わかったって'], quirks: 'Exasperated but fond.' }) },
    ],
  },
  {
    id: 'quick-dinner', spot: 'crossing', when: ['evening'], weather: 'any',
    seed: 'Two tired office workers of the same age leaving late want a quick, cheap dinner, maybe standing soba, and grumble about the weather and their boss.',
    cast: [
      { about: 'man, 38, accountant, dry humour', to: 'peer', style: S('polite', { endings: ['〜よな', '〜か'], fillers: ['あー', 'まあ'], self: '俺', aizuchi: ['うん', 'だな', 'あー'], pace: 'slow', quirks: 'Dry one-liners, sighs.' }) },
      { about: 'man, 39, engineer, always hungry', to: 'peer', style: S('polite', { endings: ['〜だよ', '〜って'], fillers: ['いや', 'とりあえず'], self: '俺', aizuchi: ['そうそう', 'だよな', 'うん'] }) },
    ],
  },
  {
    id: 'friday-night', spot: 'crossing', when: ['night'], weather: 'any',
    seed: 'Friday night: two university friends, a young man and a young woman, plan the rest of the evening (an izakaya, or takoyaki on the way) and tease each other.',
    cast: [
      { about: 'man, 21, university student, laid-back joker', to: 'friend', style: S('casual', { slang: 2, endings: ['〜っしょ', '〜じゃん'], fillers: ['マジ', 'ワンチャン'], self: '俺', aizuchi: ['うんうん', 'まじか', 'それ'], pace: 'fast', quirks: 'Jokes, then laughs before the punchline.' }) },
      { about: 'woman, 21, university student, quick-witted', to: 'friend', style: S('casual', { slang: 2, endings: ['〜でしょ', '〜し'], fillers: ['は？', 'ウケる'], aizuchi: ['うん', 'は？', 'はいはい'], quirks: 'Quick comebacks.' }) },
    ],
  },
  {
    id: 'koban', spot: 'crossing', when: ['morning', 'afternoon'], weather: 'any',
    seed: 'A gruff old man asks a young police officer from the koban by the crossing where the post office is. The officer stays polite and patient; the old man talks to him like a grandson, plainly, and thanks him gruffly.',
    cast: [
      { about: 'man, 78, retired carpenter, gruff but good-hearted', to: 'authority', style: S('rough', { endings: ['〜だろ', '〜かい'], fillers: ['おい', 'まったく'], self: 'わし', toward: [{ to: 'authority', register: 'rough' }], aizuchi: ['おう', 'ああ', 'ふん'], pace: 'slow', quirks: 'Old downtown (shitamachi) Tokyo speech; grumbles to himself.' }) },
      { about: 'man, 26, police officer at the Roppongi koban, earnest', to: 'stranger', style: S('keigo', { endings: ['〜ですね', '〜になります'], fillers: ['はい', 'えー'], self: '自分', aizuchi: ['はい', 'はい、はい'], quirks: 'Repeats the question back before answering.' }) },
    ],
  },
  {
    id: 'cafe-flyer', spot: 'crossing', when: ['lunch', 'afternoon'], weather: 'any',
    seed: 'A young café worker hands out flyers for a new café near the crossing, speaking shop keigo; an office worker takes one and asks about the lunch set and whether there is space now.',
    cast: [
      { about: 'woman, 21, part-time café staff, upbeat', to: 'customer', style: S('casual', { slang: 2, endings: ['〜でございます', '〜ますので'], fillers: ['ただいま', 'よろしければ'], toward: [{ to: 'customer', register: 'keigo' }], aizuchi: ['はい', 'はーい'], quirks: 'Sing-song sales voice that stretches the last vowel (でーす).' }) },
      { about: 'woman, 33, marketing planner on her lunch break', to: 'stranger', style: S('polite', { endings: ['〜ですか', '〜かな'], fillers: ['へえ', 'じゃあ'], aizuchi: ['へえ', 'うん', 'なるほど'], quirks: 'Thinks out loud (どうしようかな).' }) },
    ],
  },
  {
    id: 'site-break', spot: 'crossing', when: ['lunch'], weather: 'any',
    seed: 'On lunch break from a building site nearby, a foreman teases his young apprentice about his konbini lunch and what he did at the weekend. The foreman is blunt; the apprentice answers in sporty 〜っす speech.',
    cast: [
      { about: 'man, 55, construction foreman (親方), blunt and kind underneath', to: 'junior', style: S('rough', { endings: ['〜だろ', '〜ぞ'], fillers: ['おい', 'ったく'], self: '俺', swears: true, aizuchi: ['おう', 'ふーん', 'へっ'], quirks: 'Teases by asking questions he knows the answer to.' }) },
      { about: 'man, 20, apprentice builder, cheerful', to: 'senior', style: S('casual', { slang: 2, endings: ['〜っす', '〜っすか'], fillers: ['うっす', 'マジっすか'], self: '自分', toward: [{ to: 'senior', register: 'polite' }], aizuchi: ['うっす', 'はい', 'マジっすか'], pace: 'fast', quirks: 'Eager, laughs nervously when teased.' }) },
    ],
  },
]

const SYSTEM = `You write short conversations that players overhear in a game set in real-life Roppongi, Tokyo. The player walks up to people talking on the street and listens. The game is about immersion: the conversations must sound exactly like real people in Tokyo today, so that a Japanese listener would never guess they were written. Don't simplify the language for learners (the game shows furigana, translations and word cards), but stay in everyday words: no rare kanji or jargon.

Let each speaker sound like themself: the register they use with this listener, their dialect, slang, sentence endings, fillers, backchannels and what they call themselves, as described for each speaker. Hearing how the same language shifts between a boss and a junior, friends, a clerk and a customer, or someone from Osaka is part of the point. Use real places around the spot by name only when people would name them.

${REGISTER_GUIDE}

${SPOKEN_RULES}

${EXEMPLARS}

Rules:
- 8 to 16 lines, mostly taking turns; a speaker may say two short lines in a row, and some lines are only an aizuchi or a one-word reaction.
- Each line under 40 Japanese characters, said in one breath. Japanese text only in "ja": no romaji, no furigana, no brackets, no stage directions.
- "en" is a natural English translation of that line, as an English speaker would say it.
- Names are ordinary Japanese names as they would be said (e.g. 佐藤さん, ユイ), varied from scene to scene. Never real or famous people, and never the names in the voice list: those are voices, not characters.
- Everyday content a teenager could hear: no politics, no slurs, no sexual content, drinking only in passing.
- The speakers are the ones described, in that order (speaker 0 and speaker 1). Give each a voice from the list that fits their age and manner; the two must have different voices.
- Tag every line with its register ("register"): keigo, polite, casual or rough.
- How each line is performed:
  - "pause": the silence before it: "none" (latches straight on), "short", "normal" or "long" (a beat: hesitation, a joke landing, thinking).
  - "overlap": true when the speaker cuts in or finishes the other's sentence before they're quite done.
  - "back": a short aizuchi the OTHER speaker makes while this line is being said (うん, はい, へえ, おう), or "". Use it where a listener really would: during longer explanations, directions, stories. Not on every line.
  - "tone": the feeling in the voice.
  - "say": only if the line has a word a speech engine might misread (names of shops and places, numbers, kanji with several readings such as 今日, 一日, 方, 行った, 上手), the same line with those words written in hiragana or katakana as they are said; otherwise "".
- "note" is one or two English sentences a player would find interesting about the way they talk to each other: the register, an ending, a slang word or dialect form heard in the scene and its standard equivalent.`

const TONES = ['neutral', 'happy', 'excited', 'teasing', 'annoyed', 'tired', 'sad', 'hushed', 'surprised', 'serious']
const PAUSES = ['none', 'short', 'normal', 'long']

const SCHEMA = {
  type: 'object',
  additionalProperties: false,
  required: ['title', 'summary', 'note', 'speakers', 'lines'],
  properties: {
    title: { type: 'string', description: 'Short English title' },
    summary: { type: 'string', description: 'One English sentence on what is going on' },
    note: { type: 'string' },
    speakers: {
      type: 'array',
      items: {
        type: 'object',
        additionalProperties: false,
        required: ['name', 'about', 'voice'],
        properties: {
          name: { type: 'string', description: 'How they are called, in Japanese' },
          about: { type: 'string', description: 'A few English words: age, job, manner' },
          voice: { type: 'string', enum: Object.keys(VOICES) },
        },
      },
    },
    lines: {
      type: 'array',
      items: {
        type: 'object',
        additionalProperties: false,
        required: ['speaker', 'ja', 'en', 'register', 'pause', 'overlap', 'back', 'tone', 'say'],
        properties: {
          speaker: { type: 'integer', description: '0 or 1: index into speakers' },
          ja: { type: 'string' },
          en: { type: 'string' },
          register: { type: 'string', enum: [...REGISTERS] },
          pause: { type: 'string', enum: PAUSES },
          overlap: { type: 'boolean' },
          back: { type: 'string' },
          tone: { type: 'string', enum: TONES },
          say: { type: 'string' },
        },
      },
    },
  },
}

const CRITIC = `You are a native Japanese speaker from Tokyo with a sharp ear for how people really talk, reviewing dialogue written for a game that must sound exactly like real life. Be strict: a line that is merely correct is not good enough.

${CRITIC_RUBRIC}

${REGISTER_GUIDE}`

const SCORE = { type: 'integer', enum: [1, 2, 3, 4, 5] }
const CRITIQUE_SCHEMA = {
  type: 'object',
  additionalProperties: false,
  required: ['lines', 'natural', 'distinct', 'register', 'story', 'summary'],
  properties: {
    lines: {
      type: 'array',
      description: 'One entry per line, in order',
      items: {
        type: 'object',
        additionalProperties: false,
        required: ['line', 'score', 'problem', 'better'],
        properties: {
          line: { type: 'integer', description: 'Index of the line, from 0' },
          score: SCORE,
          problem: { type: 'string', description: 'What is off, in one short English sentence, or "" for 4 and 5' },
          better: { type: 'string', description: 'A better Japanese line, or "" for 4 and 5' },
        },
      },
    },
    natural: SCORE,
    distinct: SCORE,
    register: SCORE,
    story: SCORE,
    summary: { type: 'string', description: 'One or two English sentences: the scene overall, and what would make it more real' },
  },
}

const client = new Anthropic()
const spent = { calls: 0, in: 0, out: 0, write: 0, read: 0 }
const dollars = () => (spent.in * PRICE.in + spent.out * PRICE.out + spent.write * PRICE.write + spent.read * PRICE.read) / 1e6
let fallbacks = true

/** One structured call: the reply as parsed JSON, or null if declined. */
async function ask(system, prompt, schema, effort, label) {
  const params = {
    model: MODEL,
    max_tokens: 32000,
    // The long, fixed instructions are cached across scenes.
    system: [{ type: 'text', text: system, cache_control: { type: 'ephemeral' } }],
    output_config: { effort, format: { type: 'json_schema', schema } },
    messages: [{ role: 'user', content: prompt }],
  }
  let res
  try {
    // If a safety check declines the request, the API retries it on a
    // model chosen for that (server-side fallbacks).
    res = fallbacks
      ? await client.beta.messages.stream({ ...params, betas: ['server-side-fallback-2026-07-01'], fallbacks: 'default' }).finalMessage()
      : await client.messages.stream(params).finalMessage()
  } catch (e) {
    if (fallbacks && e instanceof Anthropic.BadRequestError && /fallback/i.test(e.message)) {
      console.warn('  (fallbacks not available; going on without)')
      fallbacks = false
      return ask(system, prompt, schema, effort, label)
    }
    throw e
  }
  const u = res.usage ?? {}
  spent.calls++
  spent.in += u.input_tokens ?? 0
  spent.out += u.output_tokens ?? 0
  spent.write += u.cache_creation_input_tokens ?? 0
  spent.read += u.cache_read_input_tokens ?? 0
  if (res.stop_reason === 'refusal') {
    console.warn(`  ${label}: declined (${res.stop_details?.category ?? 'no reason'})`)
    return null
  }
  const text = res.content.find((b) => b.type === 'text')?.text
  try {
    return JSON.parse(text ?? '')
  } catch {
    console.warn(`  ${label}: unreadable reply (${res.stop_reason})`)
    return undefined
  }
}

function brief(scene) {
  const spot = SPOTS.find((s) => s.id === scene.spot)
  return `Spot: ${spot.about}
Places within about 120 m: ${near(spot.x, spot.y, 120).slice(0, 40).join('; ')}.
Time of day: ${scene.when.join(' or ')}. Weather: ${scene.weather === 'rain' ? 'raining' : 'whatever is usual for the season, mention it only lightly'}.

Voices:
${Object.entries(VOICES)
  .map(([v, d]) => `- ${v}: ${d.about}`)
  .join('\n')}

Scene: ${scene.seed}

The speakers:
${scene.cast.map((c, i) => `- Speaker ${i}: ${c.about}. ${styleBrief(c.style, c.to)}`).join('\n')}`
}

/** A scene as the critic reads it: numbered lines with their marks. */
function transcript(c) {
  return c.lines
    .map((l, i) => {
      const marks = [l.pause !== 'normal' ? `pause: ${l.pause}` : '', l.overlap ? 'overlap' : '', l.tone !== 'neutral' ? l.tone : ''].filter(Boolean)
      return `${i}. ${c.speakers[l.speaker]?.name ?? l.speaker}${marks.length ? ` (${marks.join(', ')})` : ''}: ${l.ja}${l.back ? ` [back: ${l.back}]` : ''}  — ${l.en}`
    })
    .join('\n')
}

const weakest = (q) => Math.min(...q.lines.map((l) => l.score))
const passes = (q) => q && weakest(q) >= 4 && Math.min(q.natural, q.distinct, q.register, q.story) >= 4

async function critique(scene, c) {
  return ask(CRITIC, `${brief(scene)}\n\nThe scene as written (${c.title}: ${c.summary}):\n${transcript(c)}`, CRITIQUE_SCHEMA, 'high', `${scene.id} critic`)
}

async function rewrite(scene, c, q) {
  const notes = q.lines
    .filter((l) => l.score < 4)
    .map((l) => `- Line ${l.line} (${l.score}/5): ${l.problem}${l.better ? ` Suggested: ${l.better}` : ''}`)
    .join('\n')
  const prompt = `${brief(scene)}

Your draft of this scene:
${JSON.stringify(c)}

A native Tokyo speaker reviewed it: natural ${q.natural}/5, distinct voices ${q.distinct}/5, register ${q.register}/5, story ${q.story}/5. ${q.summary}
Lines that a native would notice were written:
${notes || '(none flagged, but see the overall scores)'}

Rewrite the scene so every line sounds like real speech. Fix each flagged line (take the suggestion or do better), keep what already works, keep the same story, speakers and voices. You may add or drop short lines (an aizuchi, a reaction, a cut-in) if that makes it more real. Return the whole scene.`
  return ask(SYSTEM, prompt, SCHEMA, 'high', `${scene.id} rewrite`)
}

async function write(scene) {
  let c = null
  for (let attempt = 0; attempt < 3 && !c; attempt++) {
    const d = await ask(SYSTEM, brief(scene), SCHEMA, 'high', `${scene.id} draft`)
    if (d === null) return null
    const problem = d && check(d, scene)
    if (d && !problem) c = d
    else console.warn(`  ${scene.id}: ${problem ?? 'no draft'}, trying again`)
  }
  if (!c) return null
  const draft = c
  let q = null
  let rounds = 0
  for (;;) {
    q = await critique(scene, c)
    if (!q?.lines?.length) break
    console.log(`  round ${rounds}: weakest line ${weakest(q)}/5, natural ${q.natural}, distinct ${q.distinct}, register ${q.register}, story ${q.story}`)
    if (passes(q) || rounds >= ROUNDS) break
    const r = await rewrite(scene, c, q)
    const problem = r && check(r, scene)
    if (!r || problem) {
      console.warn(`  ${scene.id}: rewrite unusable (${problem ?? 'no reply'}), keeping the last version`)
      break
    }
    c = r
    rounds++
  }
  return { c, q, rounds, draft }
}

/** What is wrong with a written conversation, or null. */
function check(c, scene) {
  if (c.speakers?.length !== 2) return 'needs exactly two speakers'
  if (c.speakers[0].voice === c.speakers[1].voice) return 'both speakers have the same voice'
  for (const s of c.speakers) if (Object.keys(VOICES).some((v) => v.includes(s.name.replace(/さん$/, '')))) return `speaker named after a voice (${s.name})`
  if (!(c.lines?.length >= 6 && c.lines.length <= 18)) return `${c.lines?.length} lines`
  for (const l of c.lines) {
    if (l.speaker !== 0 && l.speaker !== 1) return 'line with an unknown speaker'
    if (!/[぀-ヿ一-鿿]/.test(l.ja) || /[a-zA-Z]{3,}/.test(l.ja.replace(/ALMOND|AFURI|Hub|LINE/g, ''))) return `odd line "${l.ja}"`
    if (l.ja.length > 50) return `long line "${l.ja}"`
  }
  // Each speaker mostly in the register their relationship calls for
  // (casual and rough count as one, and so do polite and keigo: the lines
  // between them are blurry).
  const band = (r) => (r === 'rough' ? 'casual' : r === 'keigo' ? 'polite' : r)
  for (const [i, cast] of scene.cast.entries()) {
    const want = band(registerFor(cast.style, cast.to))
    const mine = c.lines.filter((l) => l.speaker === i)
    if (mine.filter((l) => band(l.register) === want).length < mine.length / 2) return `speaker ${i} should mostly speak ${want}`
  }
  return null
}

/** A written line as the game keeps it: the marks only where they differ
 *  from the defaults, to keep the file small. */
const keep = (l) => ({
  s: l.speaker,
  ja: l.ja,
  en: l.en,
  r: l.register,
  ...(l.pause && l.pause !== 'normal' ? { pause: l.pause } : {}),
  ...(l.overlap ? { overlap: true } : {}),
  ...(l.back ? { back: l.back } : {}),
  ...(l.tone && l.tone !== 'neutral' ? { tone: l.tone } : {}),
  ...(l.say && l.say !== l.ja ? { say: l.say } : {}),
})

const live = `public/talk/${AREA.id}.json`
const file = PREVIEW ? `public/talk/${AREA.id}.preview.json` : live
await mkdir(`public/talk/${AREA.id}`, { recursive: true })
const old = existsSync(live) ? JSON.parse(await readFile(live, 'utf8')) : { conversations: [] }
const byId = new Map(PREVIEW ? [] : old.conversations.map((c) => [c.id, c]))
if (ONLY) for (const id of ONLY) if (!SCENES.some((s) => s.id === id)) throw new Error(`No scene called ${id}`)

const report = []
for (const scene of SCENES) {
  if (ONLY && !ONLY.includes(scene.id)) continue
  let conv = byId.get(scene.id)
  if (!conv || REDO || ONLY || PREVIEW) {
    console.log(`Writing ${scene.id}…`)
    const w = await write(scene)
    if (!w) {
      console.warn(`  ${scene.id}: skipped`)
      continue
    }
    const { c, q, rounds, draft } = w
    // New words mean new clips.
    if (!PREVIEW) for (const l of conv?.lines ?? []) if (l.audio) await rm(`public/${l.audio}`, { force: true })
    conv = {
      id: scene.id,
      spot: scene.spot,
      when: scene.when,
      weather: scene.weather,
      title: c.title,
      summary: c.summary,
      note: c.note,
      speakers: c.speakers.map((sp, i) => ({ ...sp, style: scene.cast[i].style, to: scene.cast[i].to })),
      lines: c.lines.map(keep),
      // The critic's last word, for spot checks: weakest lines first.
      qa: q?.lines?.length
        ? {
            model: MODEL,
            rounds,
            natural: q.natural,
            distinct: q.distinct,
            register: q.register,
            story: q.story,
            summary: q.summary,
            lines: q.lines.map((l) => l.score),
            notes: q.lines.filter((l) => l.score < 4).map((l) => ({ line: l.line, score: l.score, problem: l.problem })),
          }
        : undefined,
      // In a preview, the first draft too, to see what the critic changed.
      ...(PREVIEW ? { draft: draft.lines.map(keep) } : {}),
    }
    byId.set(scene.id, conv)
    report.push(`${scene.id}: ${rounds} rewrite${rounds === 1 ? '' : 's'}, weakest line ${q?.lines?.length ? weakest(q) : '?'}/5, natural ${q?.natural ?? '?'}/5`)
  }
}

// Keep the scene order, and drop conversations whose scene is gone.
const conversations = SCENES.map((s) => byId.get(s.id)).filter(Boolean)
await writeFile(
  file,
  JSON.stringify(
    {
      attribution: `Conversations written by Claude (${MODEL}, Anthropic)`,
      // Credits for the voices, kept up to date by voice-conversations.mjs.
      voices: PREVIEW ? [] : (old.voices ?? []),
      spots: SPOTS.map(({ about: _about, ...s }) => s),
      conversations,
    },
    null,
    1,
  ),
)
const cost = `${spent.calls} calls to ${MODEL}: ${spent.in + spent.write + spent.read} tokens in (${spent.read} from cache), ${spent.out} out, about $${dollars().toFixed(2)}`
console.log(`Saved ${conversations.length} conversations to ${file}\n${report.join('\n')}\n${cost}`)
if (process.env.GITHUB_STEP_SUMMARY && spent.calls) {
  await appendFile(process.env.GITHUB_STEP_SUMMARY, `### Conversations\n${report.map((r) => `- ${r}`).join('\n')}\n\n${cost}\n`)
}
