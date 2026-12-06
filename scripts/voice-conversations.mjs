// Voices the conversations in public/talk/<area>.json with VOICEVOX
// (voicevox.hiroshiba.jp): one MP3 per line at
// public/talk/<area>/<conversation>-<line>.mp3, performed the way the line
// is marked (scripts/voicevox.mjs perform: each person's own delivery, the
// tone, fillers and trailing off), plus the listener's aizuchi during the
// line where it has one (<conversation>-<line>b.mp3). Lines already voiced
// with the same voice are kept.
//
// Before voicing, a reading check: VOICEVOX says how it will read each line
// (in katakana), and Claude compares that with how the line should be read,
// fixing words it would misread (今日 as こんにち, 一風堂, 3時...) with a
// reading kept in the line's `say`. Runs when Claude API credentials are
// set (as in the Conversations workflow); --no-readings skips it.
//
// Needs a running VOICEVOX engine and ffmpeg (scripts/voicevox.mjs).
//
// Usage: bun scripts/voice-conversations.mjs [--redo] [--preview] [--no-readings]
// --preview voices public/talk/<area>.preview.json into talk/<area>-preview/.
import Anthropic from '@anthropic-ai/sdk'
import { existsSync } from 'node:fs'
import { mkdir, readFile, writeFile } from 'node:fs/promises'
import { AREA } from './area.mjs'
import { VOICES, credit } from './voices.mjs'
import { perform, query, voiceStyles } from './voicevox.mjs'

const REDO = process.argv.includes('--redo')
const PREVIEW = process.argv.includes('--preview')
const env = process.env
const canAsk = !process.argv.includes('--no-readings') && !!(env.ANTHROPIC_API_KEY || (env.ANTHROPIC_FEDERATION_RULE_ID && env.ANTHROPIC_ORGANIZATION_ID))

const file = PREVIEW ? `public/talk/${AREA.id}.preview.json` : `public/talk/${AREA.id}.json`
const dir = PREVIEW ? `talk/${AREA.id}-preview` : `talk/${AREA.id}`
if (!existsSync(file)) {
  console.log(`No ${file} yet; nothing to voice.`)
  process.exit(0)
}
const talk = JSON.parse(await readFile(file, 'utf8'))
const styles = await voiceStyles()

/** Who is speaking, for their delivery. */
const personOf = (sp) => ({ name: sp?.name ?? '', age: Number(/\d+/.exec(sp?.about ?? '')?.[0] ?? 35), pace: sp?.style?.pace ?? 'normal' })

// ---- Reading check ----

const READ_MODEL = 'claude-opus-5-5'
const client = canAsk ? new Anthropic() : null
let spent = 0
const READ_SCHEMA = {
  type: 'object',
  additionalProperties: false,
  required: ['fixes'],
  properties: {
    fixes: {
      type: 'array',
      items: {
        type: 'object',
        additionalProperties: false,
        required: ['line', 'problem', 'say'],
        properties: {
          line: { type: 'integer' },
          problem: { type: 'string', description: 'The misread word and how it should be read, in English' },
          say: { type: 'string', description: 'The whole line again, with the misread words written in hiragana or katakana as they are said' },
        },
      },
    },
  },
}

/** Lines whose reading the engine gets wrong, with a fixed `say`. */
async function checkReadings(conv, todo) {
  if (!client || !todo.length) return []
  const rows = []
  for (const i of todo) {
    const l = conv.lines[i]
    const v = conv.speakers[l.s]?.voice
    const id = styles[v]?.[VOICES[v]?.style]
    if (id == null) continue
    const q = await query(id, l.say || l.ja)
    rows.push(`${i}. ${l.ja}${l.say ? ` (written for the engine as: ${l.say})` : ''}\n   engine reads: ${q.kana}`)
  }
  const res = await client.messages.create({
    model: READ_MODEL,
    max_tokens: 8000,
    output_config: { effort: 'low', format: { type: 'json_schema', schema: READ_SCHEMA } },
    system:
      'You check how a Japanese speech engine will read lines of dialogue. For each line you get the text and the engine\'s reading in katakana (an apostrophe marks the accented syllable and 、 a pause; ignore those marks and the pitch accent). List only lines where the engine would read a word wrongly in this context: a kanji with the wrong reading (今日 as コンニチ, 一日 as イチニチ when it means the 1st, 方 as ホウ/カタ, 上手 as ウワテ), a number, time or price read wrongly, a shop or place name or loanword read wrongly, or a contraction or filler read oddly. For each, give the whole line with those words in hiragana or katakana as a person would say them. If every line is fine, return no fixes.',
    messages: [{ role: 'user', content: `Scene: ${conv.title}. Speakers: ${conv.speakers.map((s) => `${s.name} (${s.about})`).join(', ')}.\n\n${rows.join('\n')}` }],
  })
  const u = res.usage ?? {}
  spent += ((u.input_tokens ?? 0) * 4 + (u.output_tokens ?? 0) * 20) / 1e6
  if (res.stop_reason === 'refusal') return []
  try {
    return JSON.parse(res.content.find((b) => b.type === 'text')?.text ?? '').fixes ?? []
  } catch {
    return []
  }
}

// ---- Voicing ----

await mkdir(`public/${dir}`, { recursive: true })
let n = 0
let fixed = 0
for (const conv of talk.conversations) {
  const todo = []
  for (const [i, l] of conv.lines.entries()) {
    const voice = conv.speakers[l.s]?.voice
    const path = `${dir}/${conv.id}-${i}.mp3`
    if (!styles[voice]) continue
    if (!REDO && l.audio === path && l.voice === voice && existsSync(`public/${path}`) && (!l.back || (l.backAudio && existsSync(`public/${l.backAudio}`)))) continue
    todo.push(i)
  }
  if (!todo.length) continue
  for (const f of await checkReadings(conv, todo)) {
    const l = conv.lines[f.line]
    if (!l || !f.say || f.say === l.ja) continue
    console.log(`  reading ${conv.id}-${f.line}: ${f.problem} → ${f.say}`)
    l.say = f.say
    fixed++
  }
  for (const i of todo) {
    const l = conv.lines[i]
    const voice = conv.speakers[l.s].voice
    const path = `${dir}/${conv.id}-${i}.mp3`
    const mp3 = await perform(voice, styles[voice], { text: l.ja, say: l.say, tone: l.tone, person: personOf(conv.speakers[l.s]) })
    if (!mp3) continue
    await writeFile(`public/${path}`, mp3)
    l.audio = path
    l.voice = voice
    n++
    // The listener's aizuchi during the line, in their own voice.
    const other = conv.speakers[1 - l.s]
    if (l.back && other && styles[other.voice]) {
      const backPath = `${dir}/${conv.id}-${i}b.mp3`
      const b = await perform(other.voice, styles[other.voice], { text: l.back, tone: 'neutral', person: personOf(other) })
      if (b) {
        await writeFile(`public/${backPath}`, b)
        l.backAudio = backPath
      }
    } else delete l.backAudio
  }
}
const used = new Set(talk.conversations.flatMap((c) => c.lines.filter((l) => l.audio).map((l) => l.voice)))
talk.voices = [...used].sort().map(credit)
await writeFile(file, JSON.stringify(talk, null, 1))
console.log(`Voiced ${n} lines; ${fixed} readings fixed${client ? ` (reading check about $${spent.toFixed(2)})` : ' (no reading check)'}; voices: ${talk.voices.join(', ') || 'none'}`)
