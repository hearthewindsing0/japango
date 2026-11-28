// ElevenLabs text to speech, for the people on the street: used by the
// Worker for live AI replies (/api/ai/voice) and by
// scripts/voice-lines-elevenlabs.mjs for the scripted lines, so both sound
// the same. The key is ELEVENLABS_API_KEY: a Worker secret and a repository
// secret, never sent to players.

const API = 'https://api.elevenlabs.io/v1'
/** Fast and cheap, with Japanese; quick enough to answer mid-conversation. */
export const MODEL = 'eleven_flash_v2_5'
/** Longest line we'll voice (people say a sentence or two). */
export const MAX_CHARS = 200

/** One Japanese line as an MP3. */
export async function elevenSpeak(key: string, voiceId: string, text: string): Promise<ArrayBuffer> {
  const res = await fetch(`${API}/text-to-speech/${encodeURIComponent(voiceId)}?output_format=mp3_44100_64`, {
    method: 'POST',
    headers: { 'xi-api-key': key, 'content-type': 'application/json', accept: 'audio/mpeg' },
    body: JSON.stringify({
      text,
      model_id: MODEL,
      language_code: 'ja',
      // A little steadier and slower than default, for learners.
      voice_settings: { stability: 0.6, similarity_boost: 0.75, speed: 0.92 },
    }),
  })
  if (!res.ok) throw new Error(`ElevenLabs ${res.status}: ${(await res.text()).slice(0, 300)}`)
  return res.arrayBuffer()
}

interface SharedVoice {
  public_owner_id: string
  voice_id: string
  name: string
  gender?: string
  age?: string
  language?: string
  cloned_by_count?: number
  usage_character_count_1y?: number
  free_users_allowed?: boolean
}

/** Japanese voices in ElevenLabs' voice library, most used first. */
export async function sharedVoices(key: string, gender: 'female' | 'male', age: 'young' | 'middle_aged' | 'old'): Promise<SharedVoice[]> {
  const q = new URLSearchParams({ language: 'ja', gender, age, page_size: '50', sort: 'usage_character_count_1y' })
  const res = await fetch(`${API}/shared-voices?${q}`, { headers: { 'xi-api-key': key } })
  if (!res.ok) throw new Error(`ElevenLabs voice library ${res.status}: ${(await res.text()).slice(0, 300)}`)
  const { voices } = (await res.json()) as { voices: SharedVoice[] }
  return voices.filter((v) => !v.language || v.language === 'ja')
}

/** Adds a library voice to the account (needed to use it); returns its id. */
export async function addVoice(key: string, v: SharedVoice, name: string): Promise<string> {
  const res = await fetch(`${API}/voices/add/${v.public_owner_id}/${v.voice_id}`, {
    method: 'POST',
    headers: { 'xi-api-key': key, 'content-type': 'application/json' },
    body: JSON.stringify({ new_name: name }),
  })
  if (!res.ok) throw new Error(`ElevenLabs add voice ${res.status}: ${(await res.text()).slice(0, 300)}`)
  return ((await res.json()) as { voice_id: string }).voice_id
}
