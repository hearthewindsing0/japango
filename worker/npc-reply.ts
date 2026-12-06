// Live AI replies on the game's own key (Henry, 2026-12-06): a guest gets
// FREE_GUEST free replies, once; making an account gives FREE_ACCOUNT more,
// once. After that they pay a little from their KAERU card, or bring their
// own AI (that one goes straight from the browser,
// src/game/ai.ts, and never comes here).
//
//   GET  /api/ai/reply?player=<id>   how many free replies are left
//   POST /api/ai/reply  { player, pay?: 'card', ...ReplyRequest }
//        -> { reply, allowance }, or
//           402 { error: 'free-used', allowance }   none left, not paying
//           402 { error: 'low', allowance }         card can't cover it
//           401 { error: 'sign in', signIn: true }  paying needs an account
//           429 too fast / 503 no AI on this server
//
// What keeps the bill small and bounded:
// - The prompt is built here from the person's details (npc-prompt.ts),
//   every field checked and cut to size; the answer must be the reply's
//   JSON. So this can't be used as a general chatbot.
// - Free replies, once each: FREE_GUEST per guest player id, FREE_ACCOUNT
//   per account (src/game/free-ai.ts). Guests also share FREE_PER_IP a day
//   per network, so clearing the browser's data to get a new guest only
//   goes so far.
// - All free replies together stop for the day at AI_DAILY_REPLIES
//   (wrangler.toml vars), and card-paid ones at four times that.
// - PER_MINUTE replies a minute per player, paid or not.
// - Short replies (max_tokens), no thinking, recent turns only.
// - Backstop outside the game: the Anthropic Console workspace's monthly
//   spend limit on the key.
//
// The key is the Worker secret ANTHROPIC_API_KEY (Deploy copies it from
// the ANTHROPIC_WORKER_KEY repository secret). Without it, the game shows
// only the scripted replies and bring-your-own AI, as before.
// Counters live in D1's usage table: the one-time allowances under day
// 'ever', the rest by Tokyo day.

import Anthropic from '@anthropic-ai/sdk'
import { FREE_ACCOUNT, FREE_GUEST, FREE_PER_IP, PER_MINUTE, type AiAllowance } from '../src/game/free-ai'
import { ENGLISH_TEXT, FOREIGNERS_TEXT, type English, type Foreigners } from '../src/game/english'
import { chatMessages, parseReply, persona, type NpcProfile, type ReplyRequest, type Turn } from '../src/game/npc-prompt'
import { AI_REPLY_YEN } from '../src/game/shop'
import { DIALECTS, LISTENERS, REGISTERS, type Listener, type Register, type SpeechStyle } from '../src/game/speech-style'
import { sessionUser, type AuthEnv, type SessionUser } from './auth'
import { refund, spend, userCard, type CardEnv } from './card'

/** Small, quick and cheap is right for one or two spoken sentences. */
export const MODEL = 'claude-haiku-5-5'
/** The reply's JSON is ~150-250 tokens; this leaves room, and caps cost. */
const MAX_TOKENS = 400
/** Free replies a day for everyone together, when the var isn't set
 *  (~$5 at ~$0.0005 a reply). */
const DEFAULT_DAILY = 10000

export interface AiEnv extends CardEnv, AuthEnv {
  DB: D1Database
  ANTHROPIC_API_KEY?: string
  /** Free replies a day for everyone together (a string, from vars). */
  AI_DAILY_REPLIES?: string
  SITE_ORIGIN?: string
  /** Tests: a stand-in for api.anthropic.com. */
  ANTHROPIC_BASE_URL?: string
}

const json = (body: unknown, status = 200) =>
  new Response(JSON.stringify(body), { status, headers: { 'content-type': 'application/json', 'cache-control': 'no-store' } })

const PLAYER = /^[0-9a-f-]{36}$/

const str = (v: unknown, max: number) => (typeof v === 'string' ? v.slice(0, max).trim() : '')
const num = (v: unknown, lo: number, hi: number) => (typeof v === 'number' && isFinite(v) ? Math.min(hi, Math.max(lo, Math.round(v))) : lo)
const list = (v: unknown, n: number, max: number) => (Array.isArray(v) ? v.slice(0, n).map((x) => str(x, max)).filter(Boolean) : [])
const oneOf = <T extends string>(v: unknown, of: readonly T[]): T | undefined => (of.includes(v as T) ? (v as T) : undefined)

function cleanStyle(v: unknown): SpeechStyle | undefined {
  const s = v as Partial<SpeechStyle> | null
  const register = oneOf(s?.register, REGISTERS)
  if (!s || typeof s !== 'object' || !register) return undefined
  return {
    register,
    dialect: oneOf(s.dialect, DIALECTS) ?? 'standard',
    slang: num(s.slang, 0, 3) as SpeechStyle['slang'],
    endings: list(s.endings, 4, 12),
    fillers: list(s.fillers, 4, 12),
    self: str(s.self, 6) || '私',
    swears: s.swears === true,
    toward: (Array.isArray(s.toward) ? s.toward.slice(0, 6) : [])
      .map((t) => ({ to: oneOf(t?.to, LISTENERS), register: oneOf(t?.register, REGISTERS) }))
      .filter((t): t is { to: Listener; register: Register } => !!t.to && !!t.register),
  }
}

/** The request with every field checked and cut to size, or null. */
export function cleanRequest(body: unknown): ReplyRequest | null {
  const b = body as Partial<ReplyRequest> | null
  const p = b?.person as Partial<NpcProfile> | undefined
  if (!p || typeof p !== 'object') return null
  const a = p.approach
  const person: NpcProfile = {
    id: str(p.id, 64),
    name: str(p.name, 20),
    family: str(p.family, 20),
    nameEn: str(p.nameEn, 40),
    age: num(p.age, 10, 100),
    gender: str(p.gender, 12),
    occupation: str(p.occupation, 60),
    personality: str(p.personality, 300),
    mood: str(p.mood, 120),
    style: cleanStyle(p.style),
    approach:
      a && typeof a === 'object'
        ? {
            openness: str(a.openness, 20),
            register: str(a.register, 20),
            topics: list(a.topics, 8, 60),
            knows: list(a.knows, 8, 60),
            avoids: str(a.avoids, 200),
            english: oneOf(a.english, Object.keys(ENGLISH_TEXT) as English[]),
            foreigners: oneOf(a.foreigners, Object.keys(FOREIGNERS_TEXT) as Foreigners[]),
          }
        : undefined,
  }
  if (!person.name) return null
  const others = (Array.isArray(b?.others) ? b.others.slice(0, 4) : []).map((o) => ({
    name: str(o?.name, 20),
    family: str(o?.family, 20),
    age: num(o?.age, 10, 100),
    occupation: str(o?.occupation, 60),
    is: oneOf(o?.is, LISTENERS),
  }))
  const turns: Turn[] = (Array.isArray(b?.turns) ? b.turns.slice(-16) : [])
    .map((t) => ({ who: t?.who === 'npc' ? ('npc' as const) : ('player' as const), ja: str(t?.ja, 300) }))
    .filter((t) => t.ja)
  if (turns.at(-1)?.who !== 'player') return null
  const bd = b?.bond
  const bond =
    bd && typeof bd === 'object'
      ? {
          level: num(bd.level, 0, 4) as 0 | 1 | 2 | 3 | 4,
          met: num(bd.met, 0, 10000),
          ago: str(bd.ago, 30),
          warmth: num(bd.warmth, -50, 50),
          memories: list(bd.memories, 12, 160),
          heard: list(bd.heard, 6, 160),
        }
      : undefined
  return { person, others, turns, place: str(b?.place, 40) || 'Roppongi', time: str(b?.time, 60), player: str(b?.player, 30) || undefined, bond }
}

/** Today in Tokyo, "2026-12-06"; and this minute, for the rate limit. */
export const tokyoDay = (now = Date.now()) => new Date(now + 9 * 3600_000).toISOString().slice(0, 10)
const minute = (now = Date.now()) => new Date(now).toISOString().slice(0, 16)

/** Adds one to a counter, only if it's under `limit`. True if it did. */
async function take(db: D1Database, day: string, who: string, limit: number) {
  if (limit <= 0) return false
  const row = await db
    .prepare(
      `INSERT INTO usage (day, who, calls) VALUES (?1, ?2, 1)
       ON CONFLICT(day, who) DO UPDATE SET calls = calls + 1 WHERE calls < ?3
       RETURNING calls`,
    )
    .bind(day, who, limit)
    .first<{ calls: number }>()
  return !!row
}

/** A counter: its day ('ever' for the one-time allowances) and who. */
type Counter = [day: string, who: string]
const EVER = 'ever'

/** Gives one back (the reply never came). */
const giveBack = (db: D1Database, counters: Counter[]) =>
  db.batch(counters.map(([day, who]) => db.prepare('UPDATE usage SET calls = max(0, calls - 1) WHERE day = ? AND who = ?').bind(day, who)))

async function count(db: D1Database, day: string, who: string) {
  return (await db.prepare('SELECT calls FROM usage WHERE day = ? AND who = ?').bind(day, who).first<{ calls: number }>())?.calls ?? 0
}

const daily = (env: AiEnv) => {
  const n = Number(env.AI_DAILY_REPLIES)
  return Number.isFinite(n) && n >= 0 ? n : DEFAULT_DAILY
}

/** Who's asking, for the counters: the account, else the guest's player id. */
const whoOf = (user: SessionUser | null, player: string) => (user ? `ai:u:${user.id}` : `ai:g:${player}`)

async function allowance(env: AiEnv, req: Request, user: SessionUser | null, player: string, day = tokyoDay()): Promise<AiAllowance> {
  const of = user ? FREE_ACCOUNT : FREE_GUEST
  const ip = req.headers.get('cf-connecting-ip') ?? 'unknown'
  const [mine, net, all] = await Promise.all([
    count(env.DB, EVER, whoOf(user, player)),
    user ? Promise.resolve(0) : count(env.DB, day, `ai:ip:${ip}`),
    count(env.DB, day, 'ai:free'),
  ])
  const paused = all >= daily(env)
  const left = paused ? 0 : Math.max(0, Math.min(of - mine, user ? of : FREE_PER_IP - net))
  let balance: number | null = null
  if (user) {
    const id = await userCard(env, user.id)
    if (id) balance = (await env.DB.prepare('SELECT balance FROM cards WHERE id = ?').bind(id).first<{ balance: number }>())?.balance ?? null
  }
  return { on: !!env.ANTHROPIC_API_KEY, left, of, signedIn: !!user, paused, yen: AI_REPLY_YEN, balance }
}

/** Uses one free reply if there's one left: the player's (once ever),
 *  the network's (guests, a day) and everyone's for the day. The counters
 *  it took, or null. */
async function takeFree(env: AiEnv, req: Request, user: SessionUser | null, player: string, day: string) {
  const ip = req.headers.get('cf-connecting-ip') ?? 'unknown'
  const steps: [Counter, number][] = [[[EVER, whoOf(user, player)], user ? FREE_ACCOUNT : FREE_GUEST]]
  if (!user) steps.push([[day, `ai:ip:${ip}`], FREE_PER_IP])
  steps.push([[day, 'ai:free'], daily(env)])
  const taken: Counter[] = []
  for (const [c, limit] of steps) {
    if (!(await take(env.DB, c[0], c[1], limit))) {
      if (taken.length) await giveBack(env.DB, taken)
      return null
    }
    taken.push(c)
  }
  return taken
}

async function ask(env: AiEnv, r: ReplyRequest) {
  const client = new Anthropic({ apiKey: env.ANTHROPIC_API_KEY, baseURL: env.ANTHROPIC_BASE_URL, maxRetries: 1, timeout: 30_000 })
  const res = await client.messages.create({
    model: MODEL,
    max_tokens: MAX_TOKENS,
    // One or two spoken sentences: no thinking, which also keeps it quick.
    thinking: { type: 'disabled' },
    system: persona(r),
    messages: chatMessages(r.turns),
  })
  const text = res.content.find((c) => c.type === 'text')
  return parseReply(text?.type === 'text' ? text.text : '')
}

export async function npcReply(req: Request, env: AiEnv, url: URL): Promise<Response> {
  const origin = req.headers.get('origin')
  if (req.method !== 'GET' && origin && origin !== (env.SITE_ORIGIN ?? url.origin)) return json({ error: 'wrong origin' }, 403)
  const user = await sessionUser(req, env)

  if (req.method === 'GET') {
    const player = url.searchParams.get('player') ?? ''
    if (!user && !PLAYER.test(player)) return json({ error: 'bad player id' }, 400)
    return json(await allowance(env, req, user, player))
  }
  if (req.method !== 'POST') return json({ error: 'method not allowed' }, 405)
  if (!env.ANTHROPIC_API_KEY) return json({ error: 'no AI on this server yet' }, 503)

  const body = (await req.json().catch(() => null)) as (Record<string, unknown> & { player?: unknown; pay?: unknown }) | null
  const player = typeof body?.player === 'string' ? body.player : ''
  if (!user && !PLAYER.test(player)) return json({ error: 'bad player id' }, 400)
  const r = cleanRequest(body)
  if (!r) return json({ error: 'bad request' }, 400)

  const who = whoOf(user, player)
  if (!(await take(env.DB, minute(), `rpm:${who}`, PER_MINUTE))) return json({ error: 'Slow down a little, then try again.' }, 429)

  const day = tokyoDay()
  // Free first; then the card, if they've said they'll pay.
  const free = await takeFree(env, req, user, player, day)
  let paid: { card: string; yen: number } | null = null
  if (!free) {
    if (body?.pay !== 'card') return json({ error: 'free-used', allowance: await allowance(env, req, user, player, day) }, 402)
    if (!user) return json({ error: 'sign in to pay with your card', signIn: true }, 401)
    const card = await userCard(env, user.id)
    if (!card) return json({ error: 'low', allowance: await allowance(env, req, user, player, day) }, 402)
    if (!(await take(env.DB, day, 'ai:paid', daily(env) * 4))) return json({ error: 'The AI is resting until tomorrow. Try again later.' }, 503)
    const s = await spend(env, card, 'ai:reply')
    if (!s.ok) {
      await giveBack(env.DB, [[day, 'ai:paid']])
      return json({ error: 'low', allowance: await allowance(env, req, user, player, day) }, 402)
    }
    paid = { card, yen: s.yen }
  }

  try {
    const reply = await ask(env, r)
    return json({ reply, paid: paid?.yen ?? 0, allowance: await allowance(env, req, user, player, day) })
  } catch (e) {
    console.error('AI reply failed', e instanceof Error ? e.message : e)
    // Nothing delivered, nothing used.
    if (free) await giveBack(env.DB, free)
    if (paid) {
      await giveBack(env.DB, [[day, 'ai:paid']])
      await refund(env, paid.card, 'ai:reply', paid.yen)
    }
    return json({ error: 'They didn’t catch that. Try again.' }, 502)
  }
}
