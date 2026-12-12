// Live AI replies on the game's own key (Henry, 2026-12-06): a guest gets
// FREE_GUEST free replies, once; making an account gives FREE_ACCOUNT more,
// once. After that they pay a little from their KAERU card, or bring their
// own AI (that one goes straight from the browser,
// src/game/ai.ts, and never comes here).
//
//   GET  /api/ai/reply?player=<id>   how many free replies are left
//   POST /api/ai/reply  { player, pay?: 'card', turnstile?, ...ReplyRequest }
//        -> { reply, allowance }, or
//           403 { error: 'human', allowance }       do the Turnstile check
//                                                   and send its token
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
//   per account inbox (src/game/free-ai.ts). Guests also share FREE_PER_IP
//   a day per network (an IPv4 address or IPv6 /64, and 4x per /48), so
//   clearing the browser's data to get a new guest only goes so far.
// - Accounts get theirs only with a checked, non-throwaway email, and only
//   GRANTS_PER_NET_WEEK accounts a week per network (GRANTS_PER_DAY in
//   all), so making many accounts from one place doesn't pay.
// - A Turnstile pass (invisible for real browsers) every few hours for
//   free replies; POSTs must come from the game's own page.
// - All free replies together stop for the day at AI_DAILY_REPLIES
//   (wrangler.toml vars), at 1/6 of that an hour, and at 1/4 of it per
//   network operator (ASN; cloud/hosting ones 100); card-paid ones at four
//   times the daily number.
// - An answer that isn't a reply (someone pushing the AI off its job
//   through the details it's sent) isn't given back, and a network with
//   BAD_PER_DAY of them is off for the day.
// - Alerts by email to ALERT_EMAIL when any of these trip (worker/abuse.ts).
// - PER_MINUTE replies a minute per player, paid or not.
// - Short replies (max_tokens), no thinking, recent turns only.
// - Backstop outside the game: the Anthropic Console workspace's monthly
//   spend limit on the key.
//
// The key is the Worker secret ANTHROPIC_API_KEY (Deploy copies it from
// the ANTHROPIC_WORKER_KEY repository secret). Without it, the game shows
// only the scripted replies and bring-your-own AI, as before.
// Counters live in D1's usage table (worker/usage.ts): the one-time
// allowances under day 'ever', the rest by Tokyo day, hour or week.

import Anthropic from '@anthropic-ai/sdk'
import { FREE_ACCOUNT, FREE_GUEST, FREE_PER_IP, PER_MINUTE, type AiAllowance } from '../src/game/free-ai'
import { ENGLISH_TEXT, FOREIGNERS_TEXT, type English, type Foreigners } from '../src/game/english'
import { chatMessages, parseReply, persona, replySchema, type NpcProfile, type ReplyRequest, type Turn } from '../src/game/npc-prompt'
import { AI_REPLY_YEN } from '../src/game/shop'
import { DIALECTS, LISTENERS, REGISTERS, type Listener, type Register, type SpeechStyle } from '../src/game/speech-style'
import {
  ASN_SHARE,
  BAD_PER_DAY,
  GRANTS_PER_DAY,
  GRANTS_PER_NET_WEEK,
  HOSTING_ASN_DAILY,
  HOUR_SHARE,
  WIDE,
  alert,
  emailKey,
  hasPass,
  isDisposable,
  isHosting,
  networkOf,
  passCookie,
  turnstileOn,
  verifyTurnstile,
  type AbuseEnv,
  type Network,
} from './abuse'
import { sessionUser, type AuthEnv, type SessionUser } from './auth'
import { refund, spend, userCard, type CardEnv } from './card'
import { count, giveBack, minute, prune, take, tokyoDay, tokyoHour, tokyoWeek, type Counter } from './usage'
import { ELEVEN_CAST, VOICES, elevenClipPath } from '../src/game/voices'
import { elevenSpeak } from './elevenlabs'
import { signLine } from './say'
import { SLOW_SPEED, slowClipPath } from '../src/game/huh'

const EVER = 'ever'

/** Small, quick and cheap is right for one or two spoken sentences. */
export const MODEL = 'claude-haiku-5-5'
/** The reply's JSON is ~150-300 tokens (Japanese, a tip, facts); this
 *  leaves room so it's never cut off mid-JSON, and still caps cost. */
const MAX_TOKENS = 800
/** Free replies a day for everyone together, when the var isn't set
 *  (~$5 at ~$0.0005 a reply). */
const DEFAULT_DAILY = 10000

export interface AiEnv extends CardEnv, AuthEnv, AbuseEnv {
  DB: D1Database
  ANTHROPIC_API_KEY?: string
  /** Free replies a day for everyone together (a string, from vars). */
  AI_DAILY_REPLIES?: string
  SITE_ORIGIN?: string
  /** Tests: a stand-in for api.anthropic.com. */
  ANTHROPIC_BASE_URL?: string
  /** Voices live replies (voiceReply); without it they aren't voiced. */
  ELEVENLABS_API_KEY?: string
  /** The game's data: the voice cast, and where voiced replies are kept. */
  DATA?: R2Bucket
}

/** Live replies voiced a day, for everyone together: caps ElevenLabs
 *  credits (~40 characters a reply). */
export const VOICED_PER_DAY = 1500

/** The ElevenLabs voice id cast for one of the game's voices. */
export async function castId(data: R2Bucket, voice: string) {
  const cast = (await (await data.get(ELEVEN_CAST))?.json<Record<string, { id?: string } | string>>()) ?? {}
  const entry = cast[voice]
  return typeof entry === 'string' ? entry : entry?.id
}

/**
 * Voices a live reply in the person's ElevenLabs voice and keeps it in R2
 * where the game looks for clips (elevenClipPath), before the reply goes
 * back: iPhones won't start the browser's own voice after the wait for a
 * reply, but play a clip. Best effort: on any failure the reply still goes,
 * and the game falls back to the browser's voice.
 */
async function voiceReply(env: AiEnv, day: string, voice: string | undefined, text: string, slow = false): Promise<string> {
  if (!env.ELEVENLABS_API_KEY) return 'no ElevenLabs key'
  if (!env.DATA) return 'no R2'
  if (!voice || !text) return 'no voice'
  // After "Huh?", said slowly, where the game will look for it (say.ts).
  const key = slow ? slowClipPath(voice, text) : elevenClipPath(voice, text)
  try {
    if (await env.DATA.head(key)) return 'ok'
    const id = await castId(env.DATA, voice)
    if (!id) return `not cast: ${voice}`
    if (!(await take(env.DB, day, 'ai:voice', VOICED_PER_DAY))) return 'daily cap'
    const audio = await Promise.race([
      elevenSpeak(env.ELEVENLABS_API_KEY, id, text, undefined, slow ? SLOW_SPEED : undefined),
      new Promise<never>((_, no) => setTimeout(() => no(new Error('timed out')), 8000)),
    ])
    await env.DATA.put(key, audio, { httpMetadata: { contentType: 'audio/mpeg' } })
    return 'ok'
  } catch (e) {
    const msg = e instanceof Error ? e.message : String(e)
    console.error('voicing a reply failed', msg)
    return `failed: ${msg.slice(0, 80)}`
  }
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
    voice: typeof p.voice === 'string' && Object.hasOwn(VOICES, p.voice) ? p.voice : undefined,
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
  // A story beat: what it's for, what to bring up, how it can end.
  const sb = b?.story
  const story =
    sb && typeof sb === 'object' && Array.isArray(sb.endings)
      ? {
          goal: str(sb.goal, 600),
          points: list(sb.points, 8, 200),
          endings: sb.endings
            .slice(0, 6)
            .map((e) => ({ key: str(e?.key, 30), when: str(e?.when, 240) }))
            .filter((e) => /^[a-z0-9-]+$/.test(e.key) && e.when),
        }
      : undefined
  return { person, others, turns, place: str(b?.place, 40) || 'Roppongi', time: str(b?.time, 60), player: str(b?.player, 30) || undefined, bond, story, simple: b?.simple === true }
}

const daily = (env: AiEnv) => {
  const n = Number(env.AI_DAILY_REPLIES)
  return Number.isFinite(n) && n >= 0 ? n : DEFAULT_DAILY
}
const hourly = (env: AiEnv) => Math.max(50, Math.ceil(daily(env) / HOUR_SHARE))
const perAsn = (env: AiEnv, asn: number | undefined) => (isHosting(asn) ? HOSTING_ASN_DAILY : Math.max(200, Math.ceil(daily(env) / ASN_SHARE)))

/** Who's asking, for the per-minute limit and the human pass. */
const whoOf = (user: SessionUser | null, player: string) => (user ? `ai:u:${user.id}` : `ai:g:${player}`)
/** The counter of their one-time free replies: a guest's player id, or the
 *  account's inbox (worker/abuse.ts emailKey). */
const freeKey = async (user: SessionUser | null, player: string) => (user ? emailKey(user.email) : `ai:g:${player}`)

/** What's asking, worked out once per request. */
interface Asker {
  user: SessionUser | null
  player: string
  net: Network
  who: string
  free: string
  day: string
  hour: string
  /** Passed the human check on this request (its cookie comes back with
   *  the answer). */
  passed?: boolean
}

async function askerOf(req: Request, env: AiEnv, player: string): Promise<Asker> {
  const user = await sessionUser(req, env)
  return { user, player, net: networkOf(req), who: whoOf(user, player), free: await freeKey(user, player), day: tokyoDay(), hour: tokyoHour() }
}

/** An account's free replies: only for a checked, lasting email address,
 *  and only for GRANTS_PER_NET_WEEK accounts a week from one network.
 *  Without `claim` it only looks. null when they can have them. */
async function accountHold(env: AiEnv, a: Asker, claim: boolean): Promise<'email' | 'network' | null> {
  const u = a.user!
  if (!u.verified || isDisposable(u.email)) return 'email'
  const granted = `ai:granted:${a.free.slice(5)}`
  if (await count(env.DB, EVER, granted)) return null
  const week = tokyoWeek()
  const steps: [Counter, number][] = [[[week, `ai:grants:${a.net.narrow}`], GRANTS_PER_NET_WEEK]]
  if (a.net.wide) steps.push([[week, `ai:grants:${a.net.wide}`], GRANTS_PER_NET_WEEK * WIDE])
  steps.push([[a.day, 'ai:grants'], GRANTS_PER_DAY])
  if (!claim) {
    for (const [[d, w], limit] of steps) if ((await count(env.DB, d, w)) >= limit) return 'network'
    return null
  }
  const taken: Counter[] = []
  for (const [c, limit] of steps) {
    if (!(await take(env.DB, c[0], c[1], limit))) {
      await giveBack(env.DB, taken)
      if (c[1] === 'ai:grants') await alert(env, a.day, 'grants', `${GRANTS_PER_DAY} new accounts got free AI replies today; more get none until tomorrow. Many sign-ups at once can mean someone is farming accounts.`)
      return 'network'
    }
    taken.push(c)
  }
  await take(env.DB, EVER, granted, 1)
  return null
}

/** The free-reply counters this request goes through, with their limits
 *  and what it means when one is full. */
function freeSteps(env: AiEnv, a: Asker): [Counter, number, 'used' | 'busy' | 'paused'][] {
  const s: [Counter, number, 'used' | 'busy' | 'paused'][] = [[[EVER, a.free], a.user ? FREE_ACCOUNT : FREE_GUEST, 'used']]
  if (!a.user) {
    s.push([[a.day, `ai:ip:${a.net.narrow}`], FREE_PER_IP, 'used'])
    if (a.net.wide) s.push([[a.day, `ai:ip:${a.net.wide}`], FREE_PER_IP * WIDE, 'used'])
  }
  s.push([[a.day, `ai:asn:${a.net.asn ?? 0}`], perAsn(env, a.net.asn), 'busy'])
  s.push([[a.hour, 'ai:free:h'], hourly(env), 'busy'])
  s.push([[a.day, 'ai:free'], daily(env), 'paused'])
  return s
}

async function allowance(env: AiEnv, req: Request, a: Asker): Promise<AiAllowance> {
  const of = a.user ? FREE_ACCOUNT : FREE_GUEST
  const steps = freeSteps(env, a)
  const [counts, bad] = await Promise.all([Promise.all(steps.map(([[d, w]]) => count(env.DB, d, w))), count(env.DB, a.day, `ai:bad:${a.net.narrow}`)])
  let left = Infinity
  let paused = false
  let busy = false
  steps.forEach(([, limit, means], i) => {
    const room = Math.max(0, limit - counts[i])
    if (means === 'used') left = Math.min(left, room)
    else if (!room && means === 'paused') paused = true
    else if (!room) busy = true
  })
  const held = bad >= BAD_PER_DAY ? 'blocked' : a.user ? await accountHold(env, a, false) : null
  const held2: AiAllowance['held'] = held ?? (busy && !paused ? 'busy' : null)
  if (paused || held2) left = 0
  let balance: number | null = null
  if (a.user) {
    const id = await userCard(env, a.user.id)
    if (id) balance = (await env.DB.prepare('SELECT balance FROM cards WHERE id = ?').bind(id).first<{ balance: number }>())?.balance ?? null
  }
  const human = !turnstileOn(env) || !!a.passed || (await hasPass(req, env, a.who, a.net))
  return {
    on: !!env.ANTHROPIC_API_KEY,
    left: Number.isFinite(left) ? left : 0,
    of,
    signedIn: !!a.user,
    paused,
    yen: AI_REPLY_YEN,
    balance,
    turnstile: turnstileOn(env) ? env.TURNSTILE_SITE_KEY! : null,
    human,
    held: held2,
  }
}

/** Uses one free reply if there's one left. The counters it took, or why
 *  not. */
async function takeFree(env: AiEnv, a: Asker): Promise<Counter[] | 'used' | 'busy' | 'paused' | 'email' | 'network'> {
  if (a.user) {
    // The account's own allowance first, so a used-up account doesn't
    // claim a network's grant.
    if ((await count(env.DB, EVER, a.free)) >= FREE_ACCOUNT) return 'used'
    const hold = await accountHold(env, a, true)
    if (hold) return hold
  }
  const taken: Counter[] = []
  for (const [c, limit, means] of freeSteps(env, a)) {
    const n = await take(env.DB, c[0], c[1], limit)
    if (!n) {
      await giveBack(env.DB, taken)
      if (c[1] === 'ai:free') await alert(env, a.day, 'paused', `All ${limit} free AI replies for today are used; free replies are paused until midnight Tokyo time.`)
      else if (c[1] === 'ai:free:h') await alert(env, a.day, 'hourly', `Free AI replies hit the hourly cap (${limit} in hour ${a.hour}). Normal play doesn't come close; check the logs for one network or ASN.`)
      else if (c[1].startsWith('ai:asn:')) await alert(env, a.day, `asn-${a.net.asn ?? 0}`, `Network operator AS${a.net.asn ?? '?'}${isHosting(a.net.asn) ? ' (cloud/hosting)' : ''} used its ${limit} free AI replies for today.`)
      return means
    }
    if (c[1] === 'ai:free' && n === Math.ceil(limit / 2)) await alert(env, a.day, 'half', `Half of today's ${limit} free AI replies are used (Tokyo time ${a.hour.slice(11)}:00).`)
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
    // Always the reply's JSON, however the history reads (replySchema).
    output_config: { format: { type: 'json_schema', schema: replySchema(r.story) } },
  })
  // Cut off mid-JSON: our limit, not their fault (nothing used, not abuse).
  if (res.stop_reason === 'max_tokens') throw new Error('reply cut off at max_tokens')
  const text = res.content.find((c) => c.type === 'text')
  return text?.type === 'text' ? text.text : ''
}

/** Same-site only: a browser always sends Origin on a POST, so a request
 *  without one is a script. */
function sameSite(req: Request, env: AiEnv, url: URL) {
  if (req.method === 'GET') return true
  const site = req.headers.get('sec-fetch-site')
  if (site && site !== 'same-origin') return false
  return req.headers.get('origin') === (env.SITE_ORIGIN ?? url.origin)
}

export async function npcReply(req: Request, env: AiEnv, url: URL, ctx?: ExecutionContext): Promise<Response> {
  if (!sameSite(req, env, url)) return json({ error: 'wrong origin' }, 403)

  if (req.method === 'GET') {
    const player = url.searchParams.get('player') ?? ''
    const a = await askerOf(req, env, player)
    if (!a.user && !PLAYER.test(player)) return json({ error: 'bad player id' }, 400)
    return json(await allowance(env, req, a))
  }
  if (req.method !== 'POST') return json({ error: 'method not allowed' }, 405)
  if (!env.ANTHROPIC_API_KEY) return json({ error: 'no AI on this server yet' }, 503)

  const body = (await req.json().catch(() => null)) as (Record<string, unknown> & { player?: unknown; pay?: unknown; turnstile?: unknown }) | null
  const player = typeof body?.player === 'string' ? body.player : ''
  const a = await askerOf(req, env, player)
  if (!a.user && !PLAYER.test(player)) return json({ error: 'bad player id' }, 400)
  const r = cleanRequest(body)
  if (!r) return json({ error: 'bad request' }, 400)
  const later = (p: Promise<unknown>) => (ctx ? ctx.waitUntil(p) : void p.catch(() => {}))
  if (Math.random() < 0.005) later(prune(env.DB))

  if ((await count(env.DB, a.day, `ai:bad:${a.net.narrow}`)) >= BAD_PER_DAY)
    return json({ error: 'The AI is off from this network today.', allowance: await allowance(env, req, a) }, 403)
  if (!(await take(env.DB, minute(), `rpm:${a.who}`, PER_MINUTE))) return json({ error: 'Slow down a little, then try again.' }, 429)

  // Free replies need a human check (Turnstile) once in a while, when it's
  // set up: a pass cookie, or a fresh token that makes one.
  let human = !turnstileOn(env) || (await hasPass(req, env, a.who, a.net))
  let setCookie: string | null = null
  if (!human && typeof body?.turnstile === 'string') {
    const ip = req.headers.get('cf-connecting-ip') ?? 'unknown'
    if (await verifyTurnstile(env, body.turnstile, ip, 'ai-reply')) {
      human = a.passed = true
      setCookie = await passCookie(env, a.who, a.net, url.protocol === 'https:')
    }
  }
  const withPass = (res: Response) => {
    if (setCookie) res.headers.append('set-cookie', setCookie)
    return res
  }

  // Free first; then the card, if they've said they'll pay.
  let free: Counter[] | null = null
  if (human) {
    const got = await takeFree(env, a)
    if (Array.isArray(got)) free = got
  } else {
    // No check yet: if a free one is waiting, check first (even when
    // they'd pay, so nobody pays while free ones are left).
    const now = await allowance(env, req, a)
    if (now.left > 0) return json({ error: 'human', allowance: now }, 403)
  }
  let paid: { card: string; yen: number } | null = null
  if (!free) {
    if (body?.pay !== 'card') return withPass(json({ error: 'free-used', allowance: await allowance(env, req, a) }, 402))
    if (!a.user) return withPass(json({ error: 'sign in to pay with your card', signIn: true }, 401))
    const card = await userCard(env, a.user.id)
    if (!card) return withPass(json({ error: 'low', allowance: await allowance(env, req, a) }, 402))
    if (!(await take(env.DB, a.day, 'ai:paid', daily(env) * 4))) {
      later(alert(env, a.day, 'paid-cap', `Card-paid AI replies hit today's cap (${daily(env) * 4}).`))
      return withPass(json({ error: 'The AI is resting until tomorrow. Try again later.' }, 503))
    }
    const s = await spend(env, card, 'ai:reply')
    if (!s.ok) {
      await giveBack(env.DB, [[a.day, 'ai:paid']])
      return withPass(json({ error: 'low', allowance: await allowance(env, req, a) }, 402))
    }
    paid = { card, yen: s.yen }
  }

  let text: string
  try {
    text = await ask(env, r)
  } catch (e) {
    console.error('AI reply failed', e instanceof Error ? e.message : e)
    // Nothing delivered, nothing used.
    if (free) await giveBack(env.DB, free)
    if (paid) {
      await giveBack(env.DB, [[a.day, 'ai:paid']])
      await refund(env, paid.card, 'ai:reply', paid.yen)
    }
    return withPass(json({ error: 'They didn’t catch that. Try again.' }, 502))
  }
  try {
    const reply = parseReply(text)
    // Signed, so "Huh?" can have it voiced later, only if asked (say.ts).
    if (reply.easy) reply.easySig = await signLine(env, reply.easy)
    const voiced = await voiceReply(env, a.day, r.person.voice, reply.ja, r.simple)
    return withPass(json({ reply, voiced, paid: paid?.yen ?? 0, allowance: await allowance(env, req, a) }))
  } catch {
    // The AI answered, but not with a reply: usually someone writing the
    // person's details or their lines to push it off its job. That reply
    // still cost the game, so a free one stays used (a card one is given
    // back: it's their money), and a network that keeps doing it is off
    // for the day.
    if (paid) await refund(env, paid.card, 'ai:reply', paid.yen)
    const bad = await take(env.DB, a.day, `ai:bad:${a.net.narrow}`, 1e9)
    console.warn('[abuse] not a reply', a.net.narrow, a.net.asn, bad)
    if (bad === BAD_PER_DAY) later(alert(env, a.day, 'bad', `A network (${a.net.narrow}, AS${a.net.asn ?? '?'}) got ${BAD_PER_DAY} answers today that weren't replies; its AI replies are off until tomorrow.`))
    return withPass(json({ error: 'They didn’t catch that. Try again.', allowance: await allowance(env, req, a) }, 502))
  }
}
