// The カエルカード (KAERU card): a tap-to-pay IC card like Suica or PASMO,
// one per browser. Players charge it with real money through Stripe
// Checkout, then spend its yen in the game: the subway gates, the bar...
// The balance lives here in D1, never in the browser, and every price comes
// from src/game/shop.ts, so neither can be made up by a player.
//
//   GET  /api/card                 { card: null } or the card: number,
//                                  balance, recent history, packs
//   POST /api/card                 get a card (with STARTER_YEN on it)
//   POST /api/card/pay     { items }    pay for things by id (shop.ts);
//                                  402 { error: 'low', balance, need }
//   POST /api/card/charge  { pack }     start a Stripe Checkout; { url }
//   POST /api/card/confirm { session }  after Checkout sends the player
//                                  back: adds the yen if it's paid
//   POST /api/card/stripe          Stripe's webhook (checkout.session.*),
//                                  which adds the yen even if the player
//                                  never comes back
//
// A card is a random token in an HttpOnly cookie; D1 keeps only its hash.
// Lose the cookie and the card is gone, as with a real card dropped in the
// street (the buyer's email is kept from Stripe, to help find it).
//
// Stripe needs two Worker secrets (the Deploy workflow copies them from the
// repository secrets of the same name):
//   STRIPE_SECRET_KEY       sk_test_... (test mode) or sk_live_...
//   STRIPE_WEBHOOK_SECRET   whsec_... from the webhook endpoint
// Without STRIPE_SECRET_KEY the card works, but can't be charged.

import { MAX_BALANCE, PACKS, STARTER_YEN, packOf, priceOf, yen } from '../src/game/shop'

export interface CardEnv {
  DB: D1Database
  STRIPE_SECRET_KEY?: string
  STRIPE_WEBHOOK_SECRET?: string
  /** For tests against a stand-in for Stripe; normally unset. */
  STRIPE_API?: string
  /** The game's address, when the Worker sits behind another server
   *  (`bun run dev` with JAPANGO_API, in .dev.vars); normally unset. */
  SITE_ORIGIN?: string
}

const siteOrigin = (req: Request, env: CardEnv) => env.SITE_ORIGIN ?? new URL(req.url).origin

const COOKIE = 'jg_card'
const CARD_YEARS = 5
/** New cards from one address a day (each comes with STARTER_YEN). */
const MAX_NEW = 10
/** Things paid for in one go (a bar tab). */
const MAX_ITEMS = 30
const HISTORY = 12

const json = (body: unknown, status = 200, headers: Record<string, string> = {}) =>
  new Response(JSON.stringify(body), {
    status,
    headers: { 'content-type': 'application/json', 'cache-control': 'no-store', ...headers },
  })

const enc = new TextEncoder()
const hex = (b: ArrayBuffer | Uint8Array) => [...new Uint8Array(b)].map((x) => x.toString(16).padStart(2, '0')).join('')
const sha256 = async (s: string) => hex(await crypto.subtle.digest('SHA-256', enc.encode(s)))

function cookieOf(req: Request, name: string) {
  for (const part of (req.headers.get('cookie') ?? '').split(';')) {
    const [k, ...v] = part.trim().split('=')
    if (k === name) return v.join('=')
  }
  return undefined
}

/** The card's id (the token's hash), if the browser has a card cookie. */
async function cardId(req: Request) {
  const token = cookieOf(req, COOKIE)
  return token && /^[0-9a-f]{64}$/.test(token) ? sha256(`japango-card:${token}`) : null
}

/** The number printed on the card: 12 digits from its id, as 4-4-4. */
export function cardNumber(id: string) {
  const digits = BigInt(`0x${id.slice(0, 16)}`).toString().padStart(12, '0').slice(-12)
  return digits.replace(/(\d{4})(?=\d)/g, '$1 ')
}

/** Same-site only: another page can't spend a player's card. */
function sameOrigin(req: Request, env: CardEnv) {
  const origin = req.headers.get('origin')
  return !origin || origin === siteOrigin(req, env)
}

/** Rewrites the cached balance from the ledger (in the same batch as the
 *  ledger change, so it's one transaction). */
const settle = (env: CardEnv, id: string) =>
  env.DB.prepare('UPDATE cards SET balance = (SELECT coalesce(sum(amount), 0) FROM card_ledger WHERE card_id = ?1), seen_at = datetime(\'now\') WHERE id = ?1').bind(id)

async function view(env: CardEnv, id: string) {
  const card = await env.DB.prepare('SELECT number, balance FROM cards WHERE id = ?').bind(id).first<{ number: string; balance: number }>()
  if (!card) return null
  const { results } = await env.DB.prepare(
    'SELECT amount, kind, item, at FROM card_ledger WHERE card_id = ? ORDER BY id DESC LIMIT ?',
  )
    .bind(id, HISTORY)
    .all<{ amount: number; kind: string; item: string | null; at: string }>()
  return {
    number: card.number,
    balance: card.balance,
    max: MAX_BALANCE,
    history: results,
    packs: PACKS,
    canCharge: true,
  }
}

async function issue(req: Request, env: CardEnv) {
  const ip = req.headers.get('cf-connecting-ip') ?? 'unknown'
  const row = await env.DB.prepare(
    `INSERT INTO usage (day, who, calls) VALUES (date('now'), ?, 1)
     ON CONFLICT(day, who) DO UPDATE SET calls = calls + 1 RETURNING calls`,
  )
    .bind(`card:${ip}`)
    .first<{ calls: number }>()
  if ((row?.calls ?? 0) > MAX_NEW) return json({ error: 'too many new cards today' }, 429)
  const token = hex(crypto.getRandomValues(new Uint8Array(32)))
  const id = await sha256(`japango-card:${token}`)
  await env.DB.batch([
    env.DB.prepare('INSERT INTO cards (id, number) VALUES (?, ?)').bind(id, cardNumber(id)),
    env.DB.prepare("INSERT INTO card_ledger (card_id, amount, kind, item) VALUES (?, ?, 'starter', 'welcome')").bind(id, STARTER_YEN),
    settle(env, id),
  ])
  const cookie = `${COOKIE}=${token}; Path=/api/card; Max-Age=${CARD_YEARS * 365 * 86400}; HttpOnly; Secure; SameSite=Lax`
  return json({ card: { ...(await view(env, id)), canCharge: !!env.STRIPE_SECRET_KEY }, new: true }, 200, { 'set-cookie': cookie })
}

async function pay(req: Request, env: CardEnv, id: string) {
  const body = (await req.json().catch(() => null)) as { items?: unknown } | null
  const items = Array.isArray(body?.items) ? body.items.filter((x): x is string => typeof x === 'string') : []
  if (!items.length || items.length > MAX_ITEMS) return json({ error: 'bad items' }, 400)
  const priced = items.map(priceOf)
  if (priced.some((p) => !p)) return json({ error: 'unknown item' }, 400)
  const need = priced.reduce((s, p) => s + p!.yen, 0)
  // One line in the history for the lot, named by the first thing in it.
  const label = items.length > 1 ? `${items[0]}*${items.length}` : items[0]
  // Only adds the line if the card holds enough, all in one transaction.
  const [ins] = await env.DB.batch([
    env.DB.prepare(
      `INSERT INTO card_ledger (card_id, amount, kind, item)
       SELECT ?1, -?2, 'pay', ?3 WHERE (SELECT coalesce(sum(amount), 0) FROM card_ledger WHERE card_id = ?1) >= ?2`,
    ).bind(id, need, label),
    settle(env, id),
  ])
  const card = await view(env, id)
  if (!card) return json({ error: 'no card' }, 404)
  if (!ins.meta.changes) return json({ error: 'low', balance: card.balance, need }, 402)
  return json({ ok: true, paid: need, card: { ...card, canCharge: !!env.STRIPE_SECRET_KEY } })
}

/** Calls Stripe's API with the secret key; form-encoded, as Stripe wants. */
async function stripe(env: CardEnv, method: 'GET' | 'POST', path: string, form?: Record<string, string>) {
  const res = await fetch(`${env.STRIPE_API ?? 'https://api.stripe.com'}/v1/${path}`, {
    method,
    headers: {
      authorization: `Bearer ${env.STRIPE_SECRET_KEY}`,
      'content-type': 'application/x-www-form-urlencoded',
    },
    body: form ? new URLSearchParams(form).toString() : undefined,
  })
  const data = (await res.json().catch(() => ({}))) as Record<string, unknown>
  if (!res.ok) throw new Error(`Stripe ${res.status}: ${JSON.stringify(data).slice(0, 300)}`)
  return data
}

async function charge(req: Request, env: CardEnv, id: string) {
  if (!env.STRIPE_SECRET_KEY) return json({ error: 'charging is not set up yet' }, 503)
  const body = (await req.json().catch(() => null)) as { pack?: unknown } | null
  const pack = packOf(typeof body?.pack === 'string' ? body.pack : '')
  if (!pack) return json({ error: 'bad pack' }, 400)
  const card = await view(env, id)
  if (!card) return json({ error: 'no card' }, 404)
  if (card.balance + pack.yen > MAX_BALANCE) return json({ error: 'full', balance: card.balance, max: MAX_BALANCE }, 409)
  const origin = siteOrigin(req, env)
  try {
    const session = await stripe(env, 'POST', 'checkout/sessions', {
      mode: 'payment',
      'line_items[0][quantity]': '1',
      'line_items[0][price_data][currency]': 'usd',
      'line_items[0][price_data][unit_amount]': String(pack.cents),
      'line_items[0][price_data][product_data][name]': `カエルカード チャージ ${yen(pack.yen)}`,
      'line_items[0][price_data][product_data][description]': `${yen(pack.yen)} in game yen on your KAERU card in japango (card ${card.number}).`,
      client_reference_id: id,
      'metadata[card]': id,
      'metadata[pack]': pack.id,
      'metadata[yen]': String(pack.yen),
      'payment_intent_data[description]': `japango KAERU card charge ${yen(pack.yen)}`,
      submit_type: 'pay',
      success_url: `${origin}/?card=charged&session_id={CHECKOUT_SESSION_ID}`,
      cancel_url: `${origin}/?card=cancelled`,
    })
    return json({ url: session.url })
  } catch (e) {
    console.error(e)
    return json({ error: 'payment service failed' }, 502)
  }
}

interface Session {
  id: string
  payment_status?: string
  client_reference_id?: string | null
  amount_total?: number | null
  metadata?: Record<string, string> | null
  customer_details?: { email?: string | null } | null
}

/** Adds a paid Checkout session's yen to its card, once however many
 *  times it's called (the player coming back, and the webhook). */
async function credit(env: CardEnv, s: Session) {
  if (s.payment_status !== 'paid') return { added: 0, why: 'unpaid' }
  const id = s.metadata?.card ?? s.client_reference_id ?? ''
  const pack = packOf(s.metadata?.pack ?? '')
  const amount = Number(s.metadata?.yen)
  if (!/^[0-9a-f]{64}$/.test(id) || !pack || !(amount > 0)) return { added: 0, why: 'not ours' }
  const [ins] = await env.DB.batch([
    env.DB.prepare(
      `INSERT INTO card_ledger (card_id, amount, kind, item, ref, cents)
       SELECT ?1, ?2, 'charge', ?3, ?4, ?5 WHERE EXISTS (SELECT 1 FROM cards WHERE id = ?1)
       ON CONFLICT(ref) DO NOTHING`,
    ).bind(id, amount, `pack:${pack.id}`, s.id, s.amount_total ?? null),
    env.DB.prepare('UPDATE cards SET email = coalesce(?2, email) WHERE id = ?1').bind(id, s.customer_details?.email ?? null),
    settle(env, id),
  ])
  return { added: ins.meta.changes ? amount : 0, card: id }
}

async function confirm(req: Request, env: CardEnv, id: string) {
  if (!env.STRIPE_SECRET_KEY) return json({ error: 'charging is not set up yet' }, 503)
  const body = (await req.json().catch(() => null)) as { session?: unknown } | null
  const sid = typeof body?.session === 'string' ? body.session : ''
  if (!/^cs_[A-Za-z0-9_]{8,250}$/.test(sid)) return json({ error: 'bad session' }, 400)
  let s: Session
  try {
    s = (await stripe(env, 'GET', `checkout/sessions/${sid}`)) as unknown as Session
  } catch (e) {
    console.error(e)
    return json({ error: 'payment service failed' }, 502)
  }
  // Only the card that started it can claim it here (the webhook doesn't
  // need to: it's Stripe telling us).
  if ((s.metadata?.card ?? s.client_reference_id) !== id) return json({ error: 'not your charge' }, 403)
  const r = await credit(env, s)
  return json({ paid: s.payment_status === 'paid', added: r.added, card: { ...(await view(env, id)), canCharge: true } })
}

/** Checks a Stripe webhook's signature: header `t=...,v1=...`, an HMAC of
 *  "t.body" with the endpoint's secret, at most five minutes old. */
export async function stripeSigned(secret: string, header: string | null, body: string, now = Date.now()) {
  if (!header) return false
  let t = ''
  const sigs: string[] = []
  for (const part of header.split(',')) {
    const [k, v] = part.split('=')
    if (k === 't') t = v
    if (k === 'v1' && v) sigs.push(v)
  }
  if (!/^\d+$/.test(t) || Math.abs(now / 1000 - Number(t)) > 300) return false
  const key = await crypto.subtle.importKey('raw', enc.encode(secret), { name: 'HMAC', hash: 'SHA-256' }, false, ['sign'])
  const want = hex(await crypto.subtle.sign('HMAC', key, enc.encode(`${t}.${body}`)))
  return sigs.some((s) => {
    if (s.length !== want.length) return false
    let d = 0
    for (let i = 0; i < s.length; i++) d |= s.charCodeAt(i) ^ want.charCodeAt(i)
    return d === 0
  })
}

async function webhook(req: Request, env: CardEnv) {
  if (!env.STRIPE_WEBHOOK_SECRET) return json({ error: 'webhook not set up' }, 503)
  const body = await req.text()
  if (!(await stripeSigned(env.STRIPE_WEBHOOK_SECRET, req.headers.get('stripe-signature'), body))) return json({ error: 'bad signature' }, 400)
  const event = JSON.parse(body) as { type?: string; data?: { object?: Session } }
  if ((event.type === 'checkout.session.completed' || event.type === 'checkout.session.async_payment_succeeded') && event.data?.object)
    await credit(env, event.data.object)
  return json({ received: true })
}

export async function card(req: Request, env: CardEnv, path: string): Promise<Response> {
  if (path === 'stripe') return req.method === 'POST' ? webhook(req, env) : json({ error: 'method not allowed' }, 405)
  if (req.method !== 'GET' && !sameOrigin(req, env)) return json({ error: 'wrong origin' }, 403)
  const id = await cardId(req)
  const known = id ? await view(env, id) : null
  if (path === '') {
    if (req.method === 'GET') return json({ card: known && { ...known, canCharge: !!env.STRIPE_SECRET_KEY } })
    if (req.method === 'POST') return known ? json({ card: { ...known, canCharge: !!env.STRIPE_SECRET_KEY } }) : issue(req, env)
    return json({ error: 'method not allowed' }, 405)
  }
  if (req.method !== 'POST') return json({ error: 'method not allowed' }, 405)
  if (!id || !known) return json({ error: 'no card' }, 401)
  if (path === 'pay') return pay(req, env, id)
  if (path === 'charge') return charge(req, env, id)
  if (path === 'confirm') return confirm(req, env, id)
  return json({ error: 'not found' }, 404)
}
