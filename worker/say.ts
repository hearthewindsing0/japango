// GET /api/voice/say?v=<voice>&t=<text>[&slow=1][&sig=...]: one line in a
// street person's ElevenLabs voice, for "Huh?" (src/game/huh.ts): their line
// said again slowly, an easier way to say it, or "I'll say it slowly".
//
// Made once and kept in R2; after that it's only read. So nobody can use
// it to voice whatever they like on the game's ElevenLabs credits, it only
// voices a line that already has a clip (the game said it before), one of
// the few "Huh?" lines, or an easier line the reply endpoint signed. Voiced
// lines count against the same daily cap as live replies.
//
// &me=1: the player's own line (what they picked or typed), in their
// character's voice. Any short text, so it has caps of its own: a few a
// minute and PLAYER_PER_NETWORK a day per network, PLAYER_PER_DAY for
// everyone, so it can never use up the street's voices.

import { HUH_PREFACES, SLOW_SPEED, slowClipPath } from '../src/game/huh'
import { VOICES, clipPath, elevenClipPath } from '../src/game/voices'
import { elevenSpeak, MAX_CHARS } from './elevenlabs'
import { castId, VOICED_PER_DAY, type AiEnv } from './npc-reply'
import { minute, take, tokyoDay } from './usage'
import { networkOf } from './abuse'

/** Lines one network may have voiced a minute (cached ones are free). */
const PER_MINUTE = 12
/** The player's own lines voiced a day: per network, and for everyone. */
const PLAYER_PER_NETWORK = 80
const PLAYER_PER_DAY = 1000
const PLAYER_CHARS = 120

const enc = new TextEncoder()

function secret(env: Pick<AiEnv, 'BETTER_AUTH_SECRET' | 'ANTHROPIC_API_KEY'>) {
  return env.BETTER_AUTH_SECRET || env.ANTHROPIC_API_KEY || ''
}

/** A short signature for a line the server wrote (the easier way to say a
 *  reply), so it can be voiced later. "" with no secret to sign with. */
export async function signLine(env: Pick<AiEnv, 'BETTER_AUTH_SECRET' | 'ANTHROPIC_API_KEY'>, text: string): Promise<string> {
  const k = secret(env)
  if (!k) return ''
  const key = await crypto.subtle.importKey('raw', enc.encode(`huh:${k}`), { name: 'HMAC', hash: 'SHA-256' }, false, ['sign'])
  const mac = new Uint8Array(await crypto.subtle.sign('HMAC', key, enc.encode(text)))
  return btoa(String.fromCharCode(...mac.slice(0, 16)))
    .replace(/\+/g, '-')
    .replace(/\//g, '_')
    .replace(/=+$/, '')
}

const notFound = (why: string) => new Response(JSON.stringify({ error: why }), { status: 404, headers: { 'content-type': 'application/json', 'cache-control': 'no-store' } })
const audio = (body: ReadableStream | ArrayBuffer) =>
  new Response(body, { headers: { 'content-type': 'audio/mpeg', 'cache-control': 'public, max-age=86400' } })

/** Whether the game may voice this line: see the top of the file. */
export async function mayVoice(env: AiEnv, voice: string, text: string, sig: string) {
  if (HUH_PREFACES.includes(text)) return true
  if (sig && sig === (await signLine(env, text))) return true
  if (!env.DATA) return false
  return !!((await env.DATA.head(elevenClipPath(voice, text))) || (await env.DATA.head(clipPath(voice, text))))
}

export async function say(req: Request, env: AiEnv, url: URL): Promise<Response> {
  if (req.method !== 'GET') return new Response('Method not allowed', { status: 405 })
  const voice = url.searchParams.get('v') ?? ''
  const text = (url.searchParams.get('t') ?? '').trim()
  const slow = url.searchParams.get('slow') === '1'
  const sig = url.searchParams.get('sig') ?? ''
  const me = url.searchParams.get('me') === '1'
  if (!Object.hasOwn(VOICES, voice) || !text || text.length > (me ? PLAYER_CHARS : MAX_CHARS)) return notFound('bad line')
  if (!env.DATA) return notFound('no R2')
  const key = slow ? slowClipPath(voice, text) : elevenClipPath(voice, text)
  const kept = await env.DATA.get(key)
  if (kept) return audio(kept.body)
  if (!env.ELEVENLABS_API_KEY) return notFound('no ElevenLabs key')
  if (!me && !(await mayVoice(env, voice, text, sig))) return notFound('not a line the game said')
  // A /64 for IPv6, so one home can't dodge it by changing address.
  const ip = networkOf(req).narrow
  if (!(await take(env.DB, minute(), `say:${ip}`, PER_MINUTE))) return notFound('slow down')
  const id = await castId(env.DATA, voice)
  if (!id) return notFound('not cast')
  const day = tokyoDay()
  if (me) {
    if (!(await take(env.DB, day, `say:me:${ip}`, PLAYER_PER_NETWORK))) return notFound('daily cap')
    if (!(await take(env.DB, day, 'ai:voice:me', PLAYER_PER_DAY))) return notFound('daily cap')
  } else if (!(await take(env.DB, day, 'ai:voice', VOICED_PER_DAY))) return notFound('daily cap')
  try {
    const mp3 = await elevenSpeak(env.ELEVENLABS_API_KEY, id, text, undefined, slow ? SLOW_SPEED : undefined)
    await env.DATA.put(key, mp3, { httpMetadata: { contentType: 'audio/mpeg' } })
    return audio(mp3)
  } catch (e) {
    console.error('voicing a Huh line failed', e instanceof Error ? e.message : e)
    return notFound('voicing failed')
  }
}
