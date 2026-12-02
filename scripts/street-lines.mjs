// Everything a person can say when the player walks up to them, as
// [voice, text] pairs: the passers-by's stock lines (src/game/passersby.ts)
// and the "say that again" lines (src/game/intent.ts) in every voice, and
// each written person's own approach lines (public/life/<area>/people.json)
// in theirs. Voiced by voice-lines.mjs (VOICEVOX) and
// voice-lines-elevenlabs.mjs.
import { existsSync } from 'node:fs'
import { readFile } from 'node:fs/promises'
import { BUSY, CASUAL, POLITE } from '../src/game/passersby.ts'
import { NOT_CAUGHT } from '../src/game/intent.ts'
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
  const stock = [POLITE, CASUAL, BUSY].flatMap((bank) => Object.values(bank).flat().map((l) => l.ja))
  for (const voice of Object.keys(VOICES)) for (const t of [...stock, ...NOT_CAUGHT.map((l) => l.ja)]) add(voice, t)
  const people = `public/life/${AREA.id}/people.json`
  if (existsSync(people)) {
    for (const p of JSON.parse(await readFile(people, 'utf8')).people) {
      if (!VOICES[p.voice] || !p.approach) continue
      for (const lines of Object.values(p.approach.lines)) for (const l of lines) add(p.voice, l.ja)
    }
  } else console.log(`No ${people}; only the stock lines.`)
  return out
}
