// Voices the conversations in public/talk/<area>.json with VOICEVOX
// (voicevox.hiroshiba.jp): one MP3 per line at
// public/talk/<area>/<conversation>-<line>.mp3, a little slower than normal
// speech for learners. Lines already voiced with the same voice are kept.
//
// Needs a running VOICEVOX engine and ffmpeg (scripts/voicevox.mjs).
//
// Usage: bun scripts/voice-conversations.mjs [--redo]
import { existsSync } from 'node:fs'
import { mkdir, readFile, writeFile } from 'node:fs/promises'
import { AREA } from './area.mjs'
import { credit } from './voices.mjs'
import { speak, styleIds } from './voicevox.mjs'

const REDO = process.argv.includes('--redo')

const file = `public/talk/${AREA.id}.json`
if (!existsSync(file)) {
  console.log(`No ${file} yet; nothing to voice.`)
  process.exit(0)
}
const talk = JSON.parse(await readFile(file, 'utf8'))

const styleId = await styleIds()

await mkdir(`public/talk/${AREA.id}`, { recursive: true })
let n = 0
for (const conv of talk.conversations) {
  for (const [i, l] of conv.lines.entries()) {
    const voice = conv.speakers[l.s]?.voice
    const id = styleId[voice]
    if (id == null) continue
    const path = `talk/${AREA.id}/${conv.id}-${i}.mp3`
    if (!REDO && l.audio === path && l.voice === voice && existsSync(`public/${path}`)) continue
    await writeFile(`public/${path}`, await speak(id, l.ja))
    l.audio = path
    l.voice = voice
    n++
  }
}
const used = new Set(talk.conversations.flatMap((c) => c.lines.filter((l) => l.audio).map((l) => l.voice)))
talk.voices = [...used].sort().map(credit)
await writeFile(file, JSON.stringify(talk, null, 1))
console.log(`Voiced ${n} lines; voices: ${talk.voices.join(', ') || 'none'}`)
