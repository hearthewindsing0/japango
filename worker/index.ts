// The nakanaka Worker:
//   /tiles/ /dict/ /talk/ /life/ /trains/ /sounds/ /voice/ /data/ /index/
//                         the game's generated data, from R2 under the same
//                         key (see scripts/data.mjs; falls back to a copy
//                         built into the site, if there is one)
//   /api/progress         a player's found places and stamps, in D1
//   /api/bonds            what people remember about a player, in D1
//                         (worker/bonds.ts)
//   /api/trains/live      live train delays and line status from ODPT
//                         (worker/trains-live.ts; key stays here)
//   /api/health           a quick check that the API is up
//   /api/gate             invite-code passes for the paid endpoints
//   /api/card/*           the KAERU card: its balance, paying with it,
//                         and charging it through Stripe (worker/card.ts)
//   /api/ai/*             anything that spends money per call (AI models,
//                         hosted speech...); only with a pass, and capped
//                         per day (worker/gate.ts)
// Everything else is the game itself, from the static assets.

import { ELEVEN_CAST, VOICES, elevenClipPath } from '../src/game/voices'
import { card, type CardEnv } from './card'
import { MAX_CHARS, elevenSpeak } from './elevenlabs'
import { bonds } from './bonds'
import { gate, guardPaid, type GateEnv } from './gate'
import { npcReply } from './npc-reply'
import { trainsLive } from './trains-live'

interface Env extends GateEnv, CardEnv {
  ASSETS: Fetcher
  DATA: R2Bucket
  DB: D1Database
  /** ODPT developer key (Worker secret), for Tokyo Metro's live data. */
  ODPT_TOKEN?: string
  /** ElevenLabs key (Worker secret), for voicing live AI replies. */
  ELEVENLABS_API_KEY?: string
  /** Anthropic key (Worker secret), for invited players' NPC replies. */
  ANTHROPIC_API_KEY?: string
}

const PLAYER = /^[0-9a-f-]{36}$/
const ITEM = /^[A-Za-z0-9_-]{1,40}$/
const MAX_ITEMS = 1000
/** Saves a day from one address. A player saves only when they find
 *  something, so this is far above real play; it stops a script running
 *  up D1 writes. */
const MAX_SAVES = 500

const json = (body: unknown, status = 200) =>
  new Response(JSON.stringify(body), {
    status,
    headers: { 'content-type': 'application/json', 'cache-control': 'no-store' },
  })

/** Folders of generated data served from R2. */
const DATA = /^\/(tiles|dict|talk|life|trains|sounds|voice|data|index)\/[A-Za-z0-9_.\/-]+$/
const TYPES: Record<string, string> = {
  json: 'application/json',
  mp3: 'audio/mpeg',
  webp: 'image/webp',
  png: 'image/png',
  txt: 'text/plain; charset=utf-8',
}

async function data(req: Request, env: Env, url: URL) {
  if (req.method !== 'GET' && req.method !== 'HEAD') return new Response('Method not allowed', { status: 405 })
  const key = url.pathname.slice(1)
  if (key.includes('..')) return new Response('Not found', { status: 404 })
  const obj = await env.DATA.get(key)
  if (!obj) {
    // Not in R2: a copy built into the site, if any. Never the game's
    // index.html for a missing data file.
    const res = await env.ASSETS.fetch(req)
    const type = res.headers.get('content-type') ?? ''
    return res.ok && !type.includes('text/html') ? res : new Response('Not found', { status: 404 })
  }
  const headers = new Headers()
  obj.writeHttpMetadata(headers)
  headers.set('etag', obj.httpEtag)
  headers.set('content-type', TYPES[key.split('.').pop() ?? ''] ?? headers.get('content-type') ?? 'application/octet-stream')
  headers.set('access-control-allow-origin', '*')
  // Indexes and manifests change on every rebuild. Files asked for with a
  // version in ?v= (the build time or the file's hash) can be cached for good.
  headers.set(
    'cache-control',
    key.startsWith('index/')
      ? 'no-store'
      : key.endsWith('/manifest.json')
        ? 'public, max-age=60'
        : url.searchParams.has('v')
          ? 'public, max-age=31536000, immutable'
          : 'public, max-age=300',
  )
  return new Response(req.method === 'HEAD' ? null : obj.body, { headers })
}

async function getProgress(env: Env, player: string) {
  const { results } = await env.DB.prepare('SELECT kind, item FROM progress WHERE player_id = ?').bind(player).all<{ kind: string; item: string }>()
  return {
    found: results.filter((r) => r.kind === 'found').map((r) => r.item),
    stamps: results.filter((r) => r.kind === 'stamp').map((r) => r.item),
  }
}

async function progress(req: Request, env: Env, url: URL) {
  if (req.method === 'GET') {
    const player = url.searchParams.get('player') ?? ''
    if (!PLAYER.test(player)) return json({ error: 'bad player id' }, 400)
    return json(await getProgress(env, player))
  }
  if (req.method === 'PUT') {
    let body: { player?: unknown; found?: unknown; stamps?: unknown }
    try {
      body = await req.json()
    } catch {
      return json({ error: 'bad json' }, 400)
    }
    const player = typeof body.player === 'string' ? body.player : ''
    if (!PLAYER.test(player)) return json({ error: 'bad player id' }, 400)
    const list = (v: unknown) => (Array.isArray(v) ? v.filter((x): x is string => typeof x === 'string' && ITEM.test(x)) : [])
    const found = list(body.found)
    const stamps = list(body.stamps)
    if (found.length + stamps.length > MAX_ITEMS) return json({ error: 'too many items' }, 413)
    const ip = req.headers.get('cf-connecting-ip') ?? 'unknown'
    const saves = await env.DB.prepare(
      `INSERT INTO usage (day, who, calls) VALUES (date('now'), ?, 1)
       ON CONFLICT(day, who) DO UPDATE SET calls = calls + 1 RETURNING calls`,
    )
      .bind(`save:${ip}`)
      .first<{ calls: number }>()
    if ((saves?.calls ?? 0) > MAX_SAVES) return json({ error: 'too many saves today' }, 429)
    // Each player holds at most MAX_ITEMS things in all, however many saves.
    const held = await env.DB.prepare('SELECT count(*) AS n FROM progress WHERE player_id = ?').bind(player).first<{ n: number }>()
    if ((held?.n ?? 0) >= MAX_ITEMS) return json(await getProgress(env, player))
    // Progress only ever grows: add what's new, keep what's there.
    const add = env.DB.prepare('INSERT OR IGNORE INTO progress (player_id, kind, item) VALUES (?, ?, ?)')
    await env.DB.batch([
      env.DB.prepare(
        "INSERT INTO players (id) VALUES (?) ON CONFLICT(id) DO UPDATE SET seen_at = datetime('now')",
      ).bind(player),
      ...found.map((i) => add.bind(player, 'found', i)),
      ...stamps.map((i) => add.bind(player, 'stamp', i)),
    ])
    return json(await getProgress(env, player))
  }
  return json({ error: 'method not allowed' }, 405)
}

/** Endpoints that spend money on every call, by the path after /api/ai/.
 *  They only run for players with a pass, within the daily caps; never put
 *  a paid call anywhere else. */
const AI: Record<string, (req: Request, env: Env, ctx: ExecutionContext) => Promise<Response>> = {
  voice: voiceLine,
  reply: (req, env) => npcReply(req, env.ANTHROPIC_API_KEY),
}

/**
 * POST /api/ai/voice { voice, text }: a line in the ElevenLabs voice cast
 * for one of our voices (worker/elevenlabs.ts), as an MP3. Kept in R2 at
 * the line's clip path, so the game finds it there next time without
 * coming here (and the scripted lines are all there already).
 */
async function voiceLine(req: Request, env: Env, ctx: ExecutionContext) {
  if (req.method !== 'POST') return json({ error: 'method not allowed' }, 405)
  if (!env.ELEVENLABS_API_KEY) return json({ error: 'no voice service' }, 503)
  const body = (await req.json().catch(() => null)) as { voice?: unknown; text?: unknown } | null
  const voice = typeof body?.voice === 'string' ? body.voice : ''
  const text = typeof body?.text === 'string' ? body.text.trim() : ''
  if (!VOICES[voice] || !text || text.length > MAX_CHARS) return json({ error: 'bad request' }, 400)
  const key = elevenClipPath(voice, text)
  const audio = (b: ArrayBuffer | ReadableStream) =>
    new Response(b, { headers: { 'content-type': 'audio/mpeg', 'cache-control': 'public, max-age=31536000, immutable' } })
  const have = await env.DATA.get(key)
  if (have) return audio(have.body)
  const cast = (await (await env.DATA.get(ELEVEN_CAST))?.json<Record<string, { id: string }>>()) ?? {}
  if (!cast[voice]) return json({ error: 'no voice cast yet' }, 503)
  try {
    const mp3 = await elevenSpeak(env.ELEVENLABS_API_KEY, cast[voice].id, text)
    ctx.waitUntil(env.DATA.put(key, mp3, { httpMetadata: { contentType: 'audio/mpeg' } }))
    return audio(mp3)
  } catch (e) {
    console.error(e)
    return json({ error: 'voice service failed' }, 502)
  }
}

export default {
  async fetch(req: Request, env: Env, ctx: ExecutionContext): Promise<Response> {
    const url = new URL(req.url)
    if (DATA.test(url.pathname)) return data(req, env, url)
    if (url.pathname === '/api/progress') return progress(req, env, url)
    if (url.pathname === '/api/bonds') return bonds(req, env.DB, url, MAX_SAVES)
    if (url.pathname === '/api/trains/live') return trainsLive(url, env.ODPT_TOKEN, ctx)
    if (url.pathname === '/api/health') return json({ ok: true })
    if (url.pathname === '/api/gate') return gate(req, env)
    if (url.pathname === '/api/card' || url.pathname.startsWith('/api/card/')) return card(req, env, url.pathname.slice('/api/card'.length).replace(/^\//, ''))
    if (url.pathname.startsWith('/api/ai/')) {
      const route = AI[url.pathname.slice('/api/ai/'.length)]
      if (!route) return json({ error: 'not found' }, 404)
      const stop = await guardPaid(req, env)
      if (stop) return stop
      return route(req, env, ctx)
    }
    if (url.pathname.startsWith('/api/')) return json({ error: 'not found' }, 404)
    return env.ASSETS.fetch(req)
  },
} satisfies ExportedHandler<Env>
