// Talking to a VOICEVOX engine (voicevox.hiroshiba.jp) at VOICEVOX_URL
// (default http://localhost:50021), for example:
//   docker run --rm -p 50021:50021 voicevox/voicevox_engine:cpu-latest
// and ffmpeg for the MP3s.
import { spawn } from 'node:child_process'
import { VOICES } from './voices.mjs'

export const ENGINE = process.env.VOICEVOX_URL || 'http://localhost:50021'
/** A little slower than normal speech, for learners. */
export const SPEED = 0.92

async function engine(path, init) {
  for (let attempt = 0; ; attempt++) {
    try {
      const res = await fetch(`${ENGINE}${path}`, init)
      if (!res.ok) throw new Error(`${path}: HTTP ${res.status} ${await res.text()}`)
      return res
    } catch (e) {
      if (attempt >= 30) throw e
      await new Promise((r) => setTimeout(r, 2000)) // the engine may still be starting
    }
  }
}

/** The engine's style id for each of our voices. */
export async function styleIds() {
  const speakers = await (await engine('/speakers')).json()
  const ids = {}
  for (const [name, v] of Object.entries(VOICES)) {
    const s = speakers.find((s) => s.name === name)?.styles.find((st) => st.name === v.style)
    if (s) ids[name] = s.id
    else console.warn(`VOICEVOX has no ${name} (${v.style}); lines in that voice stay silent`)
  }
  return ids
}

/** WAV to MP3 (mono, 48 kbit/s) with ffmpeg. */
function toMp3(wav) {
  return new Promise((resolve, reject) => {
    const ff = spawn('ffmpeg', ['-loglevel', 'error', '-i', 'pipe:0', '-ac', '1', '-ar', '24000', '-b:a', '48k', '-f', 'mp3', 'pipe:1'])
    const out = []
    ff.stdout.on('data', (d) => out.push(d))
    ff.on('error', reject)
    ff.on('close', (code) => (code === 0 ? resolve(Buffer.concat(out)) : reject(new Error(`ffmpeg exited ${code}`))))
    ff.stdin.end(wav)
  })
}

/** One line as an MP3. */
export async function speak(id, text) {
  const q = await (await engine(`/audio_query?speaker=${id}&text=${encodeURIComponent(text)}`, { method: 'POST' })).json()
  q.speedScale = SPEED
  q.prePhonemeLength = 0.05
  q.postPhonemeLength = 0.15
  const wav = Buffer.from(await (await engine(`/synthesis?speaker=${id}`, { method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify(q) })).arrayBuffer())
  return toMp3(wav)
}
