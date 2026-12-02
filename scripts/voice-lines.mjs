// Voices the lines people say when the player walks up to them
// (street-lines.mjs) with VOICEVOX, so talking to anyone on the street is
// heard in a real voice rather than the browser's. One MP3 per line and voice at public/voice/<voice>/<line>.mp3
// (clipPath in src/game/voices.ts), which the game looks up by the text.
// Lines already voiced are kept.
//
// Needs a running VOICEVOX engine and ffmpeg (scripts/voicevox.mjs).
// Usage: bun scripts/voice-lines.mjs [--redo]
import { existsSync } from 'node:fs'
import { mkdir, writeFile } from 'node:fs/promises'
import { dirname } from 'node:path'
import { streetLines } from './street-lines.mjs'
import { clipPath } from './voices.mjs'
import { speak, styleIds } from './voicevox.mjs'

const REDO = process.argv.includes('--redo')

const want = new Map((await streetLines()).map(([voice, text]) => [clipPath(voice, text), [voice, text]]))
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
