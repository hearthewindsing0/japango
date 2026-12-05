// Conversations people have at the game's talking spots, written ahead of
// time by Claude. Writes public/talk/<area>.json (the scripts, with
// English); scripts/voice-conversations.mjs then voices each line with
// VOICEVOX, and scripts/build-dict.mjs splits the lines into words for
// furigana and word cards.
//
// Signs in to the Claude API with workload identity federation (the
// ANTHROPIC_FEDERATION_RULE_ID, ANTHROPIC_ORGANIZATION_ID and
// ANTHROPIC_IDENTITY_TOKEN_FILE variables the Conversations workflow sets)
// or, failing that, an ANTHROPIC_API_KEY.
//
// Usage: bun scripts/fetch-conversations.mjs [--redo] [--only=<scene id>]
// Scenes already written are kept; --redo writes them all again.
import Anthropic from '@anthropic-ai/sdk'
import { existsSync } from 'node:fs'
import { mkdir, readFile, rm, writeFile } from 'node:fs/promises'
import { AREA } from './area.mjs'
import { VOICES } from './voices.mjs'
import { REGISTER_GUIDE, REGISTERS, registerFor, styleBrief } from '../src/game/speech-style.ts'

const MODEL = 'claude-haiku-5-5'
const REDO = process.argv.includes('--redo')
const ONLY = process.argv.find((a) => a.startsWith('--only='))?.slice(7)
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
const S = (register, o = {}) => ({ register, dialect: 'standard', slang: 0, endings: [], fillers: [], self: '私', swears: false, toward: [], ...o })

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
      { about: 'woman, 24, shop assistant in Roppongi Hills, bubbly', to: 'friend', style: S('casual', { slang: 2, endings: ['〜じゃん', '〜よね'], fillers: ['なんか', 'てか'] }) },
      { about: 'woman, 25, office worker, teasing but warm', to: 'friend', style: S('polite', { slang: 1, endings: ['〜よ', '〜でしょ'], fillers: ['えー', 'もう'], self: 'あたし' }) },
    ],
  },
  {
    id: 'lunch-senpai', spot: 'crossing', when: ['lunch'], weather: 'any',
    seed: 'A senior and a junior from the same sales team choose lunch: ramen or curry nearby, and worry about the queue. The junior calls him 先輩 and stays polite; he answers casually and treats her.',
    cast: [
      { about: 'man, 34, sales team senior (senpai), easygoing', to: 'junior', style: S('polite', { slang: 1, endings: ['〜だな', '〜じゃん'], fillers: ['まあ', 'よし'], self: '俺' }) },
      { about: 'woman, 23, new employee in her first year', to: 'senior', style: S('polite', { slang: 1, endings: ['〜ですよね', '〜っけ'], fillers: ['あの', 'えっと'] }) },
    ],
  },
  {
    id: 'no-umbrella', spot: 'crossing', when: ['evening', 'night'], weather: 'rain',
    seed: 'It started raining. An older lady waiting at the crossing has no umbrella; a young man she does not know suggests the convenience store and walks her there under his umbrella.',
    cast: [
      { about: 'woman, 72, lives in Roppongi, gracious and old-fashioned', to: 'stranger', style: S('polite', { endings: ['〜わね', '〜のよ', '〜かしら'], fillers: ['あらまあ', 'まあ'] }) },
      { about: 'man, 28, office worker, kind', to: 'stranger', style: S('polite', { endings: ['〜ですよ', '〜ましょうか'], fillers: ['あ', 'えっと'], self: '僕' }) },
    ],
  },
  {
    id: 'last-train', spot: 'crossing', when: ['night'], weather: 'any',
    seed: 'After drinks, two old friends debate catching the last train or going to karaoke until the first train.',
    cast: [
      { about: 'man, 27, IT engineer, a bit tipsy, loud', to: 'friend', style: S('casual', { slang: 2, endings: ['〜じゃね？', '〜っしょ'], fillers: ['マジで', 'いや'], self: '俺', swears: true }) },
      { about: 'man, 27, bank clerk, sensible but gives in', to: 'friend', style: S('polite', { slang: 1, endings: ['〜だろ', '〜って'], fillers: ['いやいや', 'まあ'], self: '俺' }) },
    ],
  },
  {
    id: 'monday-morning', spot: 'crossing', when: ['morning'], weather: 'any',
    seed: 'A department head and one of his staff bump into each other coming up from the station exit on the way to work and chat about their weekend. She calls him 部長 and uses respectful forms; he talks casually.',
    cast: [
      { about: 'man, 52, department head (部長), friendly boss', to: 'junior', style: S('polite', { endings: ['〜かね', '〜だな'], fillers: ['いやあ', 'まあ'], self: '僕' }) },
      { about: 'woman, 29, his staff member, careful and bright', to: 'senior', style: S('polite', { endings: ['〜ですね', '〜ますか'], fillers: ['あ', 'そうなんです'], toward: [{ to: 'senior', register: 'keigo' }] }) },
    ],
  },
  {
    id: 'directions', spot: 'crossing', when: ['lunch', 'afternoon', 'evening'], weather: 'any',
    seed: 'A visitor from Fukuoka asks a local office worker the way to Tokyo Midtown. She tries to speak standard polite Japanese but Hakata-ben keeps slipping out; he answers in polite standard Japanese.',
    cast: [
      { about: 'woman, 30, visiting from Fukuoka, cheerful', to: 'stranger', style: S('polite', { dialect: 'hakata', endings: ['〜と？', '〜けん'], fillers: ['あの', 'よかった'], self: 'うち' }) },
      { about: 'man, 41, office worker in Roppongi, helpful', to: 'stranger', style: S('polite', { endings: ['〜ですね', '〜ますよ'], fillers: ['えーと', 'そうですね'] }) },
    ],
  },
  {
    id: 'students-cafe', spot: 'crossing', when: ['afternoon'], weather: 'any',
    seed: 'Two high school girls waiting for a third friend who is running late, deciding to wait in a café and gossiping about her.',
    cast: [
      { about: 'girl, 17, high school student, dramatic', to: 'friend', style: S('casual', { slang: 3, endings: ['〜すぎ', '〜じゃん'], fillers: ['え、待って', 'ガチで'], self: 'うち' }) },
      { about: 'girl, 17, high school student, deadpan', to: 'friend', style: S('casual', { slang: 3, endings: ['〜なんだけど', '〜くない？'], fillers: ['それな', 'てか'], self: 'あたし' }) },
    ],
  },
  {
    id: 'mother-daughter', spot: 'crossing', when: ['afternoon'], weather: 'any',
    seed: 'A mother visiting from Osaka and her adult daughter who lives in Tokyo, talking about the season and what to buy at the drugstore. The mother speaks Kansai-ben; the daughter has picked up Tokyo speech but slips back into Kansai-ben with her mother.',
    cast: [
      { about: 'woman, 58, visiting from Osaka, chatty and fussing', to: 'family', style: S('polite', { dialect: 'kansai', endings: ['〜やん', '〜やで', '〜へん'], fillers: ['ほんま', 'あんた'], self: 'うち' }) },
      { about: 'woman, 30, her daughter, designer living in Tokyo', to: 'family', style: S('polite', { slang: 1, endings: ['〜じゃん', '〜やろ'], fillers: ['もう', 'お母さん'] }) },
    ],
  },
  {
    id: 'quick-dinner', spot: 'crossing', when: ['evening'], weather: 'any',
    seed: 'Two tired office workers of the same age leaving late want a quick, cheap dinner, maybe standing soba, and grumble about the weather and their boss.',
    cast: [
      { about: 'man, 38, accountant, dry humour', to: 'peer', style: S('polite', { endings: ['〜よな', '〜か'], fillers: ['あー', 'まあ'], self: '俺' }) },
      { about: 'man, 39, engineer, always hungry', to: 'peer', style: S('polite', { endings: ['〜だよ', '〜って'], fillers: ['いや', 'とりあえず'], self: '俺' }) },
    ],
  },
  {
    id: 'friday-night', spot: 'crossing', when: ['night'], weather: 'any',
    seed: 'Friday night: two university friends, a young man and a young woman, plan the rest of the evening (an izakaya, or takoyaki on the way) and tease each other.',
    cast: [
      { about: 'man, 21, university student, laid-back joker', to: 'friend', style: S('casual', { slang: 2, endings: ['〜っしょ', '〜じゃん'], fillers: ['マジ', 'ワンチャン'], self: '俺' }) },
      { about: 'woman, 21, university student, quick-witted', to: 'friend', style: S('casual', { slang: 2, endings: ['〜でしょ', '〜し'], fillers: ['は？', 'ウケる'] }) },
    ],
  },
  {
    id: 'koban', spot: 'crossing', when: ['morning', 'afternoon'], weather: 'any',
    seed: 'A gruff old man asks a young police officer from the koban by the crossing where the post office is. The officer stays polite and patient; the old man talks to him like a grandson, plainly, and thanks him gruffly.',
    cast: [
      { about: 'man, 78, retired carpenter, gruff but good-hearted', to: 'authority', style: S('rough', { endings: ['〜だろ', '〜かい'], fillers: ['おい', 'まったく'], self: 'わし', toward: [{ to: 'authority', register: 'rough' }] }) },
      { about: 'man, 26, police officer at the Roppongi koban, earnest', to: 'stranger', style: S('keigo', { endings: ['〜ですね', '〜になります'], fillers: ['はい', 'えー'], self: '自分' }) },
    ],
  },
  {
    id: 'cafe-flyer', spot: 'crossing', when: ['lunch', 'afternoon'], weather: 'any',
    seed: 'A young café worker hands out flyers for a new café near the crossing, speaking shop keigo; an office worker takes one and asks about the lunch set and whether there is space now.',
    cast: [
      { about: 'woman, 21, part-time café staff, upbeat', to: 'customer', style: S('casual', { slang: 2, endings: ['〜でございます', '〜ますので'], fillers: ['ただいま', 'よろしければ'], toward: [{ to: 'customer', register: 'keigo' }] }) },
      { about: 'woman, 33, marketing planner on her lunch break', to: 'stranger', style: S('polite', { endings: ['〜ですか', '〜かな'], fillers: ['へえ', 'じゃあ'] }) },
    ],
  },
  {
    id: 'site-break', spot: 'crossing', when: ['lunch'], weather: 'any',
    seed: 'On lunch break from a building site nearby, a foreman teases his young apprentice about his konbini lunch and what he did at the weekend. The foreman is blunt; the apprentice answers in sporty 〜っす speech.',
    cast: [
      { about: 'man, 55, construction foreman (親方), blunt and kind underneath', to: 'junior', style: S('rough', { endings: ['〜だろ', '〜ぞ'], fillers: ['おい', 'ったく'], self: '俺', swears: true }) },
      { about: 'man, 20, apprentice builder, cheerful', to: 'senior', style: S('casual', { slang: 2, endings: ['〜っす', '〜っすか'], fillers: ['うっす', 'マジっすか'], self: '自分', toward: [{ to: 'senior', register: 'polite' }] }) },
    ],
  },
]

const SYSTEM = `You write short conversations that learners of Japanese overhear in a game set in real-life Roppongi, Tokyo. The player walks up to two people talking on the street and listens.

Write the way people really talk in Japan today, mostly JLPT N4-N3 vocabulary and grammar in short spoken sentences, but let each speaker sound like themself: the register they use with this listener, their dialect, slang, sentence endings, fillers and what they call themselves, as described for each speaker. Hearing how the same language shifts between a boss and a junior, friends, a clerk and a customer, or someone from Osaka is the point of these scenes. Avoid rare kanji, long monologues and textbook stiffness. Use real places around the spot by name when it fits.

${REGISTER_GUIDE}

Rules:
- 8 to 12 lines, the two speakers taking turns (a speaker may say two short lines in a row now and then).
- Each line under 40 Japanese characters. Japanese text only in "ja": no romaji, no furigana, no brackets.
- "en" is a natural English translation of that line.
- Names are ordinary Japanese names as they would be said (e.g. 佐藤さん, ユイ), varied from scene to scene. Never real or famous people, and never the names in the voice list: those are voices, not characters.
- Everyday, friendly content a teenager could hear: no politics, no slurs, no sexual content, drinking only in passing.
- The two speakers are the ones described, in that order (speaker 0 and speaker 1). Give each a voice from the list that fits their age and manner; the two speakers must have different voices.
- Tag every line with the register it is in ("register"): keigo, polite, casual or rough.
- "note" is one or two English sentences a learner would find useful, about the way they talk to each other: the register, an ending, a slang word or dialect form heard in the scene and its standard equivalent.`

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
        required: ['speaker', 'ja', 'en', 'register'],
        properties: {
          speaker: { type: 'integer', description: '0 or 1: index into speakers' },
          ja: { type: 'string' },
          en: { type: 'string' },
          register: { type: 'string', enum: [...REGISTERS] },
        },
      },
    },
  },
}

const client = new Anthropic()

async function write(scene) {
  const spot = SPOTS.find((s) => s.id === scene.spot)
  const prompt = `Spot: ${spot.about}
Places within about 120 m: ${near(spot.x, spot.y, 120).slice(0, 40).join('; ')}.
Time of day: ${scene.when.join(' or ')}. Weather: ${scene.weather === 'rain' ? 'raining' : 'whatever is usual for the season, mention it only lightly'}.

Voices:
${Object.entries(VOICES)
  .map(([v, d]) => `- ${v}: ${d.about}`)
  .join('\n')}

Scene: ${scene.seed}

The speakers:
${scene.cast.map((c, i) => `- Speaker ${i}: ${c.about}. ${styleBrief(c.style, c.to)}`).join('\n')}`
  for (let attempt = 0; attempt < 3; attempt++) {
    const res = await client.messages.create({
      model: MODEL,
      max_tokens: 8000,
      system: SYSTEM,
      output_config: { effort: 'medium', format: { type: 'json_schema', schema: SCHEMA } },
      messages: [{ role: 'user', content: prompt }],
    })
    if (res.stop_reason === 'refusal') {
      console.warn(`  ${scene.id}: declined (${res.stop_details?.category ?? 'no reason'})`)
      return null
    }
    const text = res.content.find((b) => b.type === 'text')?.text
    try {
      const c = JSON.parse(text ?? '')
      const problem = check(c, scene)
      if (!problem) return c
      console.warn(`  ${scene.id}: ${problem}, trying again`)
    } catch {
      console.warn(`  ${scene.id}: unreadable reply (${res.stop_reason}), trying again`)
    }
  }
  return null
}

/** What is wrong with a written conversation, or null. */
function check(c, scene) {
  if (c.speakers?.length !== 2) return 'needs exactly two speakers'
  if (c.speakers[0].voice === c.speakers[1].voice) return 'both speakers have the same voice'
  for (const s of c.speakers) if (Object.keys(VOICES).some((v) => v.includes(s.name.replace(/さん$/, '')))) return `speaker named after a voice (${s.name})`
  if (!(c.lines?.length >= 6 && c.lines.length <= 14)) return `${c.lines?.length} lines`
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

const file = `public/talk/${AREA.id}.json`
const dir = `public/talk/${AREA.id}`
await mkdir(dir, { recursive: true })
const old = existsSync(file) ? JSON.parse(await readFile(file, 'utf8')) : { conversations: [] }
const byId = new Map(old.conversations.map((c) => [c.id, c]))

for (const scene of SCENES) {
  if (ONLY && scene.id !== ONLY) continue
  let conv = byId.get(scene.id)
  if (!conv || REDO || ONLY) {
    console.log(`Writing ${scene.id}…`)
    const c = await write(scene)
    if (!c) {
      console.warn(`  ${scene.id}: skipped`)
      continue
    }
    // New words mean new clips.
    for (const l of conv?.lines ?? []) if (l.audio) await rm(`public/${l.audio}`, { force: true })
    conv = {
      id: scene.id,
      spot: scene.spot,
      when: scene.when,
      weather: scene.weather,
      title: c.title,
      summary: c.summary,
      note: c.note,
      speakers: c.speakers.map((sp, i) => ({ ...sp, style: scene.cast[i].style, to: scene.cast[i].to })),
      lines: c.lines.map((l) => ({ s: l.speaker, ja: l.ja, en: l.en, r: l.register })),
    }
    byId.set(scene.id, conv)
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
      voices: old.voices ?? [],
      spots: SPOTS.map(({ about: _about, ...s }) => s),
      conversations,
    },
    null,
    1,
  ),
)
console.log(`Saved ${conversations.length} conversations to ${file}`)
