// Conversations people have at the game's talking spots, written ahead of
// time by Claude. Writes public/talk/<area>.json (the scripts, with
// English); scripts/voice-conversations.mjs then voices each line with
// VOICEVOX, and scripts/build-dict.mjs splits the lines into words for
// furigana and word cards. The spots and scenes are in scenes.mjs.
//
// Written for realism, with the strongest model, because it happens once:
//   1. A draft by Claude Opus, shown how real spoken Japanese works
//      (src/game/spoken-japanese.ts: rules plus short example scenes we
//      wrote) and a style sheet for each speaker (speech-style.ts).
//   2. A native-ear critic pass (realism.mjs): every line scored "would a
//      Tokyoite of this age, in this relationship, actually say this?",
//      with fixes.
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
// --parallel=N writes N scenes at a time (default 4).
import { existsSync } from 'node:fs'
import { mkdir, readFile, rm, writeFile } from 'node:fs/promises'
import { AREA } from './area.mjs'
import { latLonToFrame } from './geo.mjs'
import { MODEL, ask, qaOf, refine, summary, weakest } from './realism.mjs'
import { SCENES, SPOT_DEFS } from './scenes.mjs'
import { VOICES } from './voices.mjs'
import { REGISTER_GUIDE, REGISTERS, registerFor, styleBrief } from '../src/game/speech-style.ts'
import { EXEMPLARS, SPOKEN_RULES } from '../src/game/spoken-japanese.ts'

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

// Where people stop and talk, on this map.
const map = JSON.parse(await readFile(`data/${AREA.id}.map.json`, 'utf8'))
const near = (x, y, r) =>
  (map.pois ?? [])
    .filter((p) => Math.hypot(p.x - x, p.y - y) < r && p.name)
    .map((p) => `${p.name}${p.nameEn && p.nameEn !== p.name ? ` (${p.nameEn})` : ''}${p.cu ? `, ${p.cu}` : ''}`)
const r1 = (v) => Math.round(v * 10) / 10
const SPOTS = SPOT_DEFS.map(({ find, at, ...s }) => {
  const poi = find && (map.pois ?? []).find(find)
  const [x, y] = poi ? [poi.x, poi.y] : latLonToFrame(AREA, at.lat, at.lon)
  console.log(`Spot ${s.id}: ${poi ? `at ${poi.name}` : 'by latitude and longitude'} (${r1(x)}, ${r1(y)})`)
  return { ...s, x: r1(x), y: r1(y) }
})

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



async function write(scene) {
  const b = brief(scene)
  const label = scene.id
  /** A scene from Claude that passes the checks, or null. */
  const attempt = async (prompt, what) => {
    for (let i = 0; i < 3; i++) {
      const d = await ask(SYSTEM, prompt, SCHEMA, { label: `${label} ${what}` })
      if (d === null) return null
      const problem = d ? check(d, scene) : 'unreadable'
      if (!problem) return d
      console.warn(`  ${label} ${what}: ${problem}, trying again`)
    }
    return null
  }
  return refine({
    label,
    rounds: ROUNDS,
    brief: b,
    transcript,
    draft: () => attempt(b, 'draft'),
    rewrite: (c, notes) =>
      attempt(
        `${b}

Your draft of this scene:
${JSON.stringify(c)}

${notes}

Rewrite the scene so every line sounds like real speech. Fix each flagged line (take the suggestion or do better), keep what already works, keep the same story, speakers and voices. You may add or drop short lines (an aizuchi, a reaction, a cut-in) if that makes it more real. Return the whole scene.`,
        'rewrite',
      ),
  })
}

/** What is wrong with a written conversation, or null. */
function check(c, scene) {
  if (c.speakers?.length !== 2) return 'needs exactly two speakers'
  if (c.speakers[0].voice === c.speakers[1].voice) return 'both speakers have the same voice'
  for (const s of c.speakers) if (Object.keys(VOICES).some((v) => v.includes(s.name.replace(/さん$/, '')))) return `speaker named after a voice (${s.name})`
  if (!(c.lines?.length >= 6 && c.lines.length <= 18)) return `${c.lines?.length} lines`
  for (const l of c.lines) {
    if (l.speaker !== 0 && l.speaker !== 1) return 'line with an unknown speaker'
    if (!/[぀-ヿ一-鿿]/.test(l.ja) || /[a-zA-Z]{3,}/.test(l.ja.replace(/ALMOND|AFURI|Hub|LINE|LDK|SNS|ATM|ETC|USJ|NHK|JR/g, ''))) return `odd line "${l.ja}"`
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
/** Writes one scene into byId, unless it is kept. */
async function one(scene) {
  let conv = byId.get(scene.id)
  if (!conv || REDO || ONLY || PREVIEW) {
    console.log(`Writing ${scene.id}…`)
    const w = await write(scene)
    if (!w) {
      console.warn(`  ${scene.id}: skipped`)
      return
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
      qa: qaOf(q, rounds),
      // In a preview, the first draft too, to see what the critic changed.
      ...(PREVIEW ? { draft: draft.lines.map(keep) } : {}),
    }
    byId.set(scene.id, conv)
    report.push(`${scene.id}: ${rounds} rewrite${rounds === 1 ? '' : 's'}, weakest line ${q?.lines?.length ? weakest(q) : '?'}/5, natural ${q?.natural ?? '?'}/5`)
  }
}

// A few scenes at a time: each is several calls in a row.
const todo = SCENES.filter((s) => !ONLY || ONLY.includes(s.id))
const PARALLEL = Number(arg('parallel') ?? 4)
let next = 0
await Promise.all(
  Array.from({ length: PARALLEL }, async () => {
    while (next < todo.length) await one(todo[next++])
  }),
)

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
await summary('Conversations', [`Saved ${conversations.length} conversations to ${file}`, ...report])
