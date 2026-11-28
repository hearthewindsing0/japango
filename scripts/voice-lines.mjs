// Voices the lines people say when the player walks up to them, so talking
// to anyone on the street is heard in VOICEVOX rather than the browser's
// voice: the stock lines of the passers-by (src/game/passersby.ts) and the
// "say that again" lines (src/game/intent.ts) in every voice, and each
// person's own approach lines (public/life/<area>/people.json) in theirs.
// One MP3 per line and voice at public/voice/<voice>/<line>.mp3
// (clipPath in src/game/voices.ts), which the game looks up by the text.
// Lines already voiced are kept.
//
// Needs a running VOICEVOX engine and ffmpeg (scripts/voicevox.mjs).
// Usage: bun scripts/voice-lines.mjs [--redo]
import { existsSync } from 'node:fs'
import { mkdir, readFile, writeFile } from 'node:fs/promises'
import { dirname } from 'node:path'
import { BUSY, CASUAL, POLITE } from '../src/game/passersby.ts'
import { NOT_CAUGHT } from '../src/game/intent.ts'
import { AREA } from './area.mjs'
import { VOICES, clipPath } from './voices.mjs'
import { speak, styleIds } from './voicevox.mjs'

const REDO = process.argv.includes('--redo')

/** [voice, text] pairs to voice. */
const want = new Map()
const add = (voice, text) => want.set(clipPath(voice, text), [voice, text])
const stock = [POLITE, CASUAL, BUSY].flatMap((bank) => Object.values(bank).flat().map((l) => l.ja))
for (const voice of Object.keys(VOICES)) for (const t of [...stock, ...NOT_CAUGHT.map((l) => l.ja)]) add(voice, t)

const people = `public/life/${AREA.id}/people.json`
if (existsSync(people)) {
  for (const p of JSON.parse(await readFile(people, 'utf8')).people) {
    if (!VOICES[p.voice] || !p.approach) continue
    for (const lines of Object.values(p.approach.lines)) for (const l of lines) add(p.voice, l.ja)
  }
} else console.log(`No ${people}; only the stock lines.`)

const todo = [...want].filter(([path]) => REDO || !existsSync(`public/${path}`))
console.log(`${want.size} lines, ${todo.length} to voice`)
const styleId = todo.length ? await styleIds() : {}
let n = 0
for (const [path, [voice, text]] of todo) {
  const id = styleId[voice]
  if (id == null) continue
  await mkdir(dirname(`public/${path}`), { recursive: true })
  await writeFile(`public/${path}`, await speak(id, text))
  if (++n % 50 === 0) console.log(`  ${n}/${todo.length}`)
}
console.log(`Voiced ${n} lines.`)
