// Keeping the free AI replies for real players (2026-12-06): the pieces
// worker/npc-reply.ts and worker/auth.ts use to stop one person, a script
// or a botnet from draining the game's Anthropic balance through many
// guests or many accounts.
//
// - Networks, not addresses: an IPv6 user can change address within their
//   /64 at will (and usually owns a /48 or /56), so counts are kept per /64
//   and, more loosely, per /48. IPv4 is per address (carrier NAT puts many
//   real players behind one, so no /24 bucket).
// - Cloudflare Turnstile (free): a check that real browsers pass without
//   seeing anything, and scripts don't. One pass covers PASS_HOURS of free
//   replies from that network and player, in a signed HttpOnly cookie, so
//   it isn't asked on every reply. Also on sending email sign-in links.
//   Off (everything works as before) until TURNSTILE_SITE_KEY and
//   TURNSTILE_SECRET_KEY are set.
// - Throwaway email addresses can't get sign-in links, and email
//   addresses count once however they're spelled (Gmail dots, +tags), so
//   one inbox is one account's free replies.
// - Velocity: all free replies together are capped per hour (a share of
//   the day's), per ASN (the network operator) a day, and much tighter
//   for cloud/hosting ASNs, where bots live.
// - Alerts: an email to ALERT_EMAIL (Cloudflare Email Routing) the first time each day
//   that free use passes half the day's budget, the day's budget runs out,
//   the hourly cap trips, an ASN hits its cap, or account grants run out.

import { DISPOSABLE } from './disposable-domains'
import { take } from './usage'

export interface AbuseEnv {
  DB: D1Database
  /** Turnstile widget keys (Cloudflare dashboard > Turnstile). */
  TURNSTILE_SITE_KEY?: string
  TURNSTILE_SECRET_KEY?: string
  /** Tests: a stand-in for Turnstile's siteverify. */
  TURNSTILE_VERIFY?: string
  /** Where alerts go (a Worker secret, so it isn't in the repository);
   *  it must be a verified destination in Email Routing. */
  ALERT_EMAIL?: string
  /** Cloudflare's send_email binding (wrangler.toml). */
  ALERT_MAIL?: SendEmail
  STAGE?: string
}

// ---- Limits -----------------------------------------------------------

/** Accounts from one network that get the free account replies, a week. */
export const GRANTS_PER_NET_WEEK = 3
/** New accounts getting free replies a day, all together. */
export const GRANTS_PER_DAY = 300
/** A /48 (IPv6) gets this many times a /64's share. */
export const WIDE = 4
/** Share of the day's free replies one hour may use (1/6: draining the
 *  day takes six hours, and the alert comes in the first). */
export const HOUR_SHARE = 6
/** Share of the day's free replies one ordinary ASN may use. */
export const ASN_SHARE = 4
/** Free replies a day from each cloud/hosting ASN (VPNs, servers). */
export const HOSTING_ASN_DAILY = 100
/** Answers that weren't a reply (someone pushing the AI off its job), a
 *  day from one network, before its AI replies stop for the day. */
export const BAD_PER_DAY = 8
/** How long one Turnstile pass lasts. */
export const PASS_HOURS = 12

/** Cloud and hosting networks (where most bots and paid proxies run).
 *  Players on a VPN still get a small shared pool. */
const HOSTING = new Set([
  16509, 14618, 8987, // Amazon AWS
  15169, 396982, 19527, // Google Cloud
  8075, 8068, // Microsoft Azure
  14061, // DigitalOcean
  16276, // OVH
  24940, 213230, // Hetzner
  63949, // Linode / Akamai
  20473, // Vultr / Choopa
  31898, // Oracle Cloud
  45102, 37963, // Alibaba
  132203, 45090, // Tencent
  51167, // Contabo
  12876, // Scaleway
  9009, // M247 (many VPNs)
  60068, // Datacamp / CDN77 (many VPNs)
  212238, // Datacamp
  136787, // TEFINCOM (NordVPN)
  62240, // Clouvider
  36352, // ColoCrossing
  53667, // FranTech / BuyVM
  135377, // UCloud
  46606, // Unified Layer
  40065, // CNSERVERS
])
export const isHosting = (asn: number | undefined) => !!asn && HOSTING.has(asn)

// ---- Networks ---------------------------------------------------------

/** An IPv6 address's eight groups, or null. */
function v6groups(ip: string): string[] | null {
  if (!ip.includes(':')) return null
  const [head, tail] = ip.toLowerCase().split('::')
  const h = head ? head.split(':') : []
  const t = tail !== undefined && tail ? tail.split(':') : []
  // An IPv4 tail (::ffff:1.2.3.4) counts as two groups.
  const last = t.length ? t : h
  if (last.at(-1)?.includes('.')) last.splice(-1, 1, '0', '0')
  const fill = ip.includes('::') ? 8 - h.length - t.length : 0
  const g = [...h, ...Array(Math.max(0, fill)).fill('0'), ...t]
  return g.length === 8 ? g.map((x) => x.replace(/^0+(?=.)/, '')) : null
}

export interface Network {
  /** This player's network: an IPv4 address, or an IPv6 /64. */
  narrow: string
  /** The wider one around it (an IPv6 /48), or null for IPv4. */
  wide: string | null
  asn: number | undefined
}

export function networkOf(req: Request): Network {
  const raw = req.headers.get('cf-connecting-ip') ?? 'unknown'
  // An IPv4 address written as IPv6 (::ffff:1.2.3.4) is IPv4.
  const ip = raw.match(/^::ffff:(\d+\.\d+\.\d+\.\d+)$/i)?.[1] ?? raw
  const asn = (req as Request & { cf?: { asn?: number } }).cf?.asn
  const g = v6groups(ip)
  if (!g) return { narrow: ip, wide: null, asn }
  return { narrow: `${g.slice(0, 4).join(':')}::/64`, wide: `${g.slice(0, 3).join(':')}::/48`, asn }
}

// ---- Email ------------------------------------------------------------

const GMAIL = new Set(['gmail.com', 'googlemail.com'])
let disposable: Set<string> | null = null

/** One spelling per inbox: lower case, no +tag, no dots for Gmail. */
export function normalEmail(email: string) {
  const [user, domain] = email.trim().toLowerCase().split(/@(?=[^@]*$)/)
  if (!domain) return email.trim().toLowerCase()
  let u = user.split('+')[0]
  let d = domain
  if (GMAIL.has(d)) {
    u = u.replace(/\./g, '')
    d = 'gmail.com'
  }
  return `${u}@${d}`
}

/** A throwaway address (the domain or one it's under is on the list). */
export function isDisposable(email: string) {
  disposable ??= new Set(DISPOSABLE.split('\n'))
  const parts = (email.split('@').pop() ?? '').toLowerCase().split('.')
  for (let i = 0; i < parts.length - 1; i++) if (disposable.has(parts.slice(i).join('.'))) return true
  return false
}

async function sha256(s: string) {
  const b = await crypto.subtle.digest('SHA-256', new TextEncoder().encode(s))
  return [...new Uint8Array(b)].map((x) => x.toString(16).padStart(2, '0')).join('')
}

/** The account's free-reply counter: its inbox, not its id, so deleting
 *  and remaking an account (or a +tag) doesn't get more. */
export const emailKey = async (email: string) => `ai:e:${(await sha256(normalEmail(email))).slice(0, 32)}`

// ---- Turnstile --------------------------------------------------------

export const turnstileOn = (env: AbuseEnv) => !!(env.TURNSTILE_SITE_KEY && env.TURNSTILE_SECRET_KEY)

/** Checks a Turnstile token with Cloudflare (each token works once). */
export async function verifyTurnstile(env: AbuseEnv, token: string, ip: string, action: string) {
  if (!token || token.length > 4096) return false
  const form = new FormData()
  form.append('secret', env.TURNSTILE_SECRET_KEY ?? '')
  form.append('response', token)
  if (ip !== 'unknown') form.append('remoteip', ip)
  try {
    const res = await fetch(env.TURNSTILE_VERIFY ?? 'https://challenges.cloudflare.com/turnstile/v0/siteverify', { method: 'POST', body: form })
    const out = (await res.json()) as { success?: boolean; action?: string; 'error-codes'?: string[] }
    if (!out.success) console.warn('turnstile failed', out['error-codes'])
    return !!out.success && (!out.action || out.action === action)
  } catch (e) {
    console.error('turnstile', e)
    return false
  }
}

const PASS = 'nk_human'

async function sign(secret: string, data: string) {
  const key = await crypto.subtle.importKey('raw', new TextEncoder().encode(secret), { name: 'HMAC', hash: 'SHA-256' }, false, ['sign'])
  const sig = await crypto.subtle.sign('HMAC', key, new TextEncoder().encode(`human|${data}`))
  return btoa(String.fromCharCode(...new Uint8Array(sig))).replace(/[+/=]/g, (c) => (c === '+' ? '-' : c === '/' ? '_' : ''))
}

/** This request carries a pass for this player on this network. */
export async function hasPass(req: Request, env: AbuseEnv, who: string, net: Network) {
  if (!env.TURNSTILE_SECRET_KEY) return false
  const m = (req.headers.get('cookie') ?? '').match(/(?:^|;\s*)nk_human=(\d+)\.([\w-]+)/)
  if (!m || Number(m[1]) < Date.now()) return false
  return m[2] === (await sign(env.TURNSTILE_SECRET_KEY, `${m[1]}|${who}|${net.narrow}`))
}

/** The Set-Cookie for a new pass. */
export async function passCookie(env: AbuseEnv, who: string, net: Network, secure: boolean) {
  const exp = Date.now() + PASS_HOURS * 3600_000
  const v = `${exp}.${await sign(env.TURNSTILE_SECRET_KEY ?? '', `${exp}|${who}|${net.narrow}`)}`
  return `${PASS}=${v}; Path=/api/ai; Max-Age=${PASS_HOURS * 3600}; HttpOnly; SameSite=Strict${secure ? '; Secure' : ''}`
}

// ---- Alerts -----------------------------------------------------------

/** Emails Henry, once a day per kind, and logs it either way. Sent with
 *  Cloudflare Email Routing's send_email binding (ALERT_MAIL in
 *  wrangler.toml): it can only send to addresses verified in Email Routing
 *  for nakanaka.app, which is all an alert needs, and costs nothing. */
export async function alert(env: AbuseEnv, day: string, kind: string, text: string) {
  console.warn(`[abuse] ${kind}: ${text}`)
  if (!env.ALERT_EMAIL || !env.ALERT_MAIL) return
  if (!(await take(env.DB, day, `alert:${kind}`, 1))) return
  const stage = env.STAGE ?? 'production'
  try {
    await env.ALERT_MAIL.send({
      from: { name: 'Naka Naka alerts', email: 'alerts@nakanaka.app' },
      to: env.ALERT_EMAIL,
      subject: `Naka Naka (${stage}) alert: ${kind}`,
      text: `${text}\n\nDay ${day} (Tokyo). Worker logs: Cloudflare dashboard > Workers > nakanaka > Logs, search "[abuse]".\nThis alert is sent at most once a day.`,
    })
  } catch (e) {
    console.error('alert email failed', e instanceof Error ? e.message : e)
  }
}
