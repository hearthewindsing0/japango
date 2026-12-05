// Everything a person can say when the player walks up to them, as
// [voice, text] pairs: the passers-by's stock lines (src/game/passersby.ts,
// each bank in the voices that can say it) and the "say that again" lines
// (src/game/intent.ts) and the "you again" greetings (src/game/bonds.ts)
// in every voice, and each written person's own
// approach lines (public/life/<area>/people.json) in theirs. Voiced by
// voice-lines.mjs (VOICEVOX) and voice-lines-elevenlabs.mjs.
import { existsSync } from 'node:fs'
import { readFile } from 'node:fs/promises'
import { BANKS } from '../src/game/passersby.ts'
import { NOT_CAUGHT } from '../src/game/intent.ts'
import { AGAIN } from '../src/game/bonds.ts'
import { ENGLISH_LINES } from '../src/game/english.ts'
import { AREA } from './area.mjs'
import { VOICES } from './voices.mjs'

export async function streetLines() {
  const out = []
  const seen = new Set()
  const add = (voice, text) => {
    const k = `${voice}\n${text}`
    if (seen.has(k)) return
    seen.add(k)
    out.push([voice, text])
  }
  for (const [voice, v] of Object.entries(VOICES)) {
    for (const { bank, voices } of BANKS) if (voices(v, voice)) for (const l of Object.values(bank).flat()) add(voice, l.ja)
    for (const l of [...NOT_CAUGHT, ...Object.values(AGAIN).flat(), ...Object.values(ENGLISH_LINES).flat()]) add(voice, l.ja)
  }
  const people = `public/life/${AREA.id}/people.json`
  if (existsSync(people)) {
    for (const p of JSON.parse(await readFile(people, 'utf8')).people) {
      if (!VOICES[p.voice] || !p.approach) continue
      for (const lines of Object.values(p.approach.lines)) for (const l of lines) add(p.voice, l.ja)
    }
  } else console.log(`No ${people}; only the stock lines.`)
  return out
}
