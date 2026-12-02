// The VOICEVOX voices people speak with. Each is a VOICEVOX character (and
// style) whose terms allow use in a public game with a credit line,
// "VOICEVOX:<name>". Checked 2026-11-22 against each voice's terms in the
// engine's /speaker_info; some (もち子さん, No.7) are left out because their
// terms exclude games or commercial use.
// `about` is what the conversation writer sees when it casts the speakers.
// Shared with the scripts (scripts/voices.mjs re-exports it).

export interface Voice {
  style: string
  female?: boolean
  older?: boolean
  about: string
}

export const VOICES: Record<string, Voice> = {
  冥鳴ひまり: { style: 'ノーマル', female: true, about: 'woman, 20s, calm and gentle' },
  春日部つむぎ: { style: 'ノーマル', female: true, about: 'young woman, late teens to early 20s, bright and casual' },
  九州そら: { style: 'ノーマル', female: true, about: 'woman, 20s-30s, clear and composed' },
  東北イタコ: { style: 'ノーマル', female: true, older: true, about: 'woman, 30s-40s, soft-spoken and mature' },
  玄野武宏: { style: 'ノーマル', about: 'young man, 20s, friendly' },
  雀松朱司: { style: 'ノーマル', about: 'man, 20s-30s, calm and gentle' },
  青山龍星: { style: 'ノーマル', about: 'man, 30s-40s, deep and steady' },
  麒ヶ島宗麟: { style: 'ノーマル', older: true, about: 'man, 50s-60s, dignified' },
}

/** The credit each voice's terms ask for. */
export const credit = (name: string) => `VOICEVOX:${name}`

const fnv = (s: string, seed = 2166136261) => {
  let h = seed
  for (let i = 0; i < s.length; i++) h = Math.imul(h ^ s.charCodeAt(i), 16777619)
  return (h >>> 0).toString(36)
}

/**
 * Where a line in a voice is kept, pre-voiced (scripts/voice-lines.mjs) or
 * voiced live and cached by the Worker: voice/<voice>/<line>.mp3, served
 * from R2 like the rest of the generated data.
 */
export const clipPath = (voice: string, text: string) => `voice/${fnv(voice)}/${fnv(text)}${fnv(text, 0x811c9dc5 ^ 0x5bd1e995)}.mp3`

/** A voice for someone with none written for them (passers-by): one that
 *  fits their gender and age, the same one every time. */
export function voiceFor(p: { id: string; voice?: string; gender?: string; age?: number }): string {
  if (p.voice && VOICES[p.voice]) return p.voice
  const female = p.gender?.startsWith('f')
  const age = p.age ?? 35
  const fits = Object.entries(VOICES)
    .filter(([, v]) => !!v.female === !!female)
    .filter(([n, v]) => (age >= 45 ? v.older || n === '青山龍星' : age >= 30 ? !/つむぎ|玄野/.test(n) : !v.older && n !== '青山龍星'))
    .map(([n]) => n)
  const pool = fits.length ? fits : Object.keys(VOICES).filter((n) => !!VOICES[n].female === !!female)
  let h = 2166136261
  for (let i = 0; i < p.id.length; i++) h = Math.imul(h ^ p.id.charCodeAt(i), 16777619)
  return pool[(h >>> 0) % pool.length]
}

/** ElevenLabs: each of the voices above cast as a Japanese ElevenLabs
 *  voice ({ name: voice_id }), chosen by scripts/voice-lines-elevenlabs.mjs. */
export const ELEVEN_CAST = 'voice/elevenlabs.json'

/** Where a line in the ElevenLabs voice cast for `voice` is kept. */
export const elevenClipPath = (voice: string, text: string) => clipPath(`elevenlabs:${voice}`, text)
