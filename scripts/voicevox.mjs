// Talking to a VOICEVOX engine (voicevox.hiroshiba.jp) at VOICEVOX_URL
// (default http://localhost:50021), for example:
//   docker run --rm -p 50021:50021 voicevox/voicevox_engine:cpu-latest
// and ffmpeg for the MP3s.
//
// Besides plain speech (speak), the overheard conversations are performed
// (perform): VOICEVOX first hands back a breakdown of the line (its
// accent phrases, every syllable's length and pitch), which we edit before
// it is spoken:
//   - each person's own speed, pitch and liveliness (preset), from their
//     age, how fast they talk and their name, so two people with the same
//     voice don't sound identical;
//   - the line's tone: an emotional style of the voice where it has one
//     (喜び, ツンギレ, 囁き...), otherwise livelier or flatter intonation;
//   - fillers (えーと, あの, うーん) said the way people say them, drawn out
//     and flat rather than as a word with an accent;
//   - trailing off (…) slowing and dropping at the end;
//   - a reading for words the engine would misread (the line's `say`).
import { spawn } from 'node:child_process'
import { VOICES } from './voices.mjs'

export const ENGINE = process.env.VOICEVOX_URL || 'http://localhost:50021'
/** A little slower than normal speech, for learners (the street lines). */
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

/** Every style each of our voices has ({ voice: { style name: id } }):
 *  the same character's terms cover all their styles. */
export async function voiceStyles() {
  const speakers = await (await engine('/speakers')).json()
  const out = {}
  for (const name of Object.keys(VOICES)) {
    const s = speakers.find((s) => s.name === name)
    if (s) out[name] = Object.fromEntries(s.styles.map((st) => [st.name, st.id]))
  }
  return out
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

/** The engine's breakdown of a line, before it is spoken. Its `kana` is
 *  how the engine will read it (katakana, ' after the accented syllable). */
export async function query(id, text) {
  return (await engine(`/audio_query?speaker=${id}&text=${encodeURIComponent(text)}`, { method: 'POST' })).json()
}

async function synth(id, q) {
  const wav = Buffer.from(await (await engine(`/synthesis?speaker=${id}`, { method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify(q) })).arrayBuffer())
  return toMp3(wav)
}

/** One line as an MP3, plainly (the street lines). */
export async function speak(id, text) {
  const q = await query(id, text)
  q.speedScale = SPEED
  q.prePhonemeLength = 0.05
  q.postPhonemeLength = 0.15
  return synth(id, q)
}

// ---- Performed lines ----

/** Styles some voices have for a feeling, best first. */
const TONE_STYLES = {
  happy: ['喜び', 'あまあま'],
  excited: ['喜び', '熱血'],
  annoyed: ['ツンギレ', '不機嫌', 'ツンツン'],
  sad: ['悲しみ', 'かなしみ', 'しっとり'],
  hushed: ['囁き', 'ささやき'],
}

/** How a feeling changes speed, pitch, liveliness and loudness, when the
 *  voice has no style for it (or on top of the style, more gently). */
const TONE = {
  neutral: [1, 0, 1, 1],
  happy: [1.03, 0.02, 1.15, 1],
  excited: [1.07, 0.03, 1.3, 1.05],
  teasing: [1.02, 0.01, 1.2, 1],
  annoyed: [1.04, -0.01, 1.12, 1.05],
  tired: [0.93, -0.03, 0.8, 0.9],
  sad: [0.94, -0.02, 0.85, 0.9],
  hushed: [0.96, -0.01, 0.85, 0.7],
  surprised: [1.05, 0.04, 1.3, 1.05],
  serious: [0.98, -0.01, 0.92, 1],
}

const PACE = { slow: 0.93, normal: 1, fast: 1.08 }

const hash = (s) => {
  let h = 2166136261
  for (let i = 0; i < s.length; i++) h = Math.imul(h ^ s.charCodeAt(i), 16777619)
  return (h >>> 0) / 4294967296
}

/** A person's base delivery: speed, pitch and liveliness from how fast they
 *  talk, their age and their name (a small offset each, the same every
 *  time, so the same voice can be two different people). */
export function preset({ name = '', age = 35, pace = 'normal' }) {
  const h = hash(`voice:${name}`)
  return {
    speed: (PACE[pace] ?? 1) * (age >= 65 ? 0.95 : age < 22 ? 1.03 : 1),
    pitch: (h - 0.5) * 0.06 - (age >= 60 ? 0.02 : 0),
    intonation: 1 + (hash(`lively:${name}`) - 0.5) * 0.2 - (age >= 65 ? 0.05 : 0),
  }
}

/** Words said as fillers, in the engine's katakana. */
const FILLER = /^(エエト|エット|エエット|アノ|アノオ|ソノ|ウウン|ンン|マア|ナンカ|エエ|アア|ウン|ホラ|イヤ)$/
const vowelOf = (m) => m.vowel !== 'pau' && m.vowel !== 'N' && m.vowel !== 'cl'

/** Edits the breakdown so the line sounds said, not read. */
export function shape(q, text) {
  const phrases = q.accent_phrases
  for (const [i, ph] of phrases.entries()) {
    const word = ph.moras.map((m) => m.text).join('')
    // Fillers: drawn out and flat, a little lower, then a short beat.
    if (FILLER.test(word) && (ph.pause_mora || i < phrases.length - 1)) {
      const voiced = ph.moras.filter((m) => m.pitch > 0)
      const flat = voiced.length ? Math.min(...voiced.map((m) => m.pitch)) : 0
      for (const m of ph.moras) if (m.pitch > 0) m.pitch = flat * 0.99
      // The drawn-out sound: a long vowel (the ー of えーと, うーん, まあ),
      // else the last one (あのー, その).
      const long = ph.moras.find((m, j) => j > 0 && !m.consonant && vowelOf(m) && m.vowel === ph.moras[j - 1].vowel)
      const last = ph.moras.findLast(vowelOf)
      const hold = long ?? last
      if (hold) hold.vowel_length = Math.max(hold.vowel_length * 2.2, 0.28)
      if (ph.pause_mora) ph.pause_mora.vowel_length = Math.max(ph.pause_mora.vowel_length, 0.18)
    }
  }
  // Trailing off: the end of the line slows and drops.
  if (/(…|\.\.\.|ー…)$/.test(text.trim()) && phrases.length) {
    const last = phrases.at(-1)
    const n = last.moras.length
    for (const [j, m] of last.moras.entries()) {
      const k = (j + 1) / n
      m.vowel_length *= 1 + 0.5 * k
      if (m.pitch > 0) m.pitch *= 1 - 0.03 * k
    }
  }
  return q
}

/**
 * One performed line as an MP3.
 * @param {Record<string, number>} styles the voice's styles (voiceStyles)
 * @param {{ text: string, say?: string, tone?: string, person: { name?: string, age?: number, pace?: string } }} line
 */
export async function perform(voice, styles, { text, say, tone = 'neutral', person }) {
  const base = VOICES[voice]?.style
  const styled = (TONE_STYLES[tone] ?? []).find((s) => styles[s] != null)
  const id = styles[styled ?? base]
  if (id == null) return null
  const q = shape(await query(id, say || text), text)
  const p = preset(person)
  // A style already carries the feeling, so only a touch more on top.
  const [sp, pi, into, vol] = TONE[tone] ?? TONE.neutral
  const soft = (x, one) => (styled ? one + (x - one) * 0.3 : x)
  q.speedScale = p.speed * soft(sp, 1)
  q.pitchScale = p.pitch + soft(pi, 0)
  q.intonationScale = p.intonation * soft(into, 1)
  q.volumeScale = soft(vol, 1)
  q.pauseLengthScale = p.speed > 1.04 ? 0.85 : p.speed < 0.96 ? 1.15 : 1
  // The game spaces the lines; keep the clip's own silence short.
  q.prePhonemeLength = 0.03
  q.postPhonemeLength = 0.08
  return synth(id, q)
}
