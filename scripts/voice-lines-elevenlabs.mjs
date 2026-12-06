// Voices the lines people say when the player walks up to them
// (street-lines.mjs) with ElevenLabs, in the same voices the Worker uses
// for live AI replies, so a person sounds the same all through a chat.
//
// First it casts each of our voices (src/game/voices.ts) as a Japanese voice
// from ElevenLabs' voice library that fits its gender and age, adds those to
// the account, and keeps the choice in public/voice/elevenlabs.json (the
// Worker reads it from R2). The cast is kept from run to run; --recast
// picks again (and so voices every line again).
// Then one MP3 per line at public/voice/<voice>/<line>.mp3 (elevenClipPath).
//
// Needs ELEVENLABS_API_KEY with the permissions Text to Speech, Voices: Read
// and Voices: Write. Usage: bun scripts/voice-lines-elevenlabs.mjs [--redo] [--recast] [--model=<id>]
// --model picks the ElevenLabs model (default eleven_flash_v2_5; eleven_v4
// is more expressive and can cost more credits per character). Clips are kept by
// voice and text, so a new model only reaches new lines unless with --redo.
import { existsSync } from 'node:fs'
import { mkdir, readFile, writeFile } from 'node:fs/promises'
import { dirname } from 'node:path'
import { MODEL, addVoice, elevenSpeak, sharedVoices } from '../worker/elevenlabs.ts'
import { ELEVEN_CAST, VOICES, elevenClipPath } from '../src/game/voices.ts'
import { streetLines } from './street-lines.mjs'

const KEY = process.env.ELEVENLABS_API_KEY
if (!KEY) {
  console.log('No ELEVENLABS_API_KEY; skipping ElevenLabs.')
  process.exit(0)
}
const RECAST = process.argv.includes('--recast')
const REDO = RECAST || process.argv.includes('--redo')
const ELEVEN_MODEL = process.argv.find((a) => a.startsWith('--model='))?.slice(8) || MODEL

const castFile = `public/${ELEVEN_CAST}`
let cast = !RECAST && existsSync(castFile) ? JSON.parse(await readFile(castFile, 'utf8')) : {}

/** ElevenLabs' age band for each of our voices (see their `about`). */
const AGE = { 冥鳴ひまり: 'young', 春日部つむぎ: 'young', 九州そら: 'middle_aged', 東北イタコ: 'middle_aged', 玄野武宏: 'young', 雀松朱司: 'young', 青山龍星: 'middle_aged', 麒ヶ島宗麟: 'old' }

const missing = Object.keys(VOICES).filter((n) => !cast[n])
if (missing.length) {
  const taken = new Set(Object.values(cast).map((c) => c.library))
  for (const name of missing) {
    const v = VOICES[name]
    const gender = v.female ? 'female' : 'male'
    let pick = null
    for (const age of [AGE[name] ?? 'middle_aged', 'middle_aged', 'young', 'old']) {
      pick = (await sharedVoices(KEY, gender, age)).find((s) => !taken.has(s.voice_id))
      if (pick) break
    }
    if (!pick) throw new Error(`No Japanese ${gender} voice left in the library for ${name}`)
    taken.add(pick.voice_id)
    const id = await addVoice(KEY, pick, `nakanaka ${name}`)
    cast[name] = { id, library: pick.voice_id, name: pick.name, gender, age: pick.age ?? '' }
    console.log(`${name} → ${pick.name} (${pick.age ?? '?'} ${gender})`)
  }
  await mkdir(dirname(castFile), { recursive: true })
  await writeFile(castFile, JSON.stringify(cast, null, 1))
}

const want = (await streetLines()).map(([voice, text]) => [elevenClipPath(voice, text), voice, text])
const todo = want.filter(([path]) => REDO || !existsSync(`public/${path}`))
console.log(`${ELEVEN_MODEL}: ${want.length} lines, ${todo.length} to voice (${todo.reduce((n, [, , t]) => n + t.length, 0)} characters)`)
let n = 0
for (const [path, voice, text] of todo) {
  await mkdir(dirname(`public/${path}`), { recursive: true })
  await writeFile(`public/${path}`, Buffer.from(await elevenSpeak(KEY, cast[voice].id, text, ELEVEN_MODEL)))
  if (++n % 50 === 0) console.log(`  ${n}/${todo.length}`)
}
console.log(`Voiced ${n} lines with ElevenLabs.`)
