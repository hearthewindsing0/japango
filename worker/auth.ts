// Accounts: sign in with Google, Apple, an email link, or a passkey, with
// Better Auth (https://better-auth.com) on this Worker and D1. No passwords.
//
// Everyone starts as a guest (an anonymous player id in the browser, and a
// KAERU card in a cookie). Signing in "saves" that guest into an account
// (worker/account.ts): from then on the progress, the card, the character
// and what people remember belong to the account, on any device.
//
// Better Auth answers everything under /api/auth/* (sign-in, callbacks,
// sessions, passkeys). Its tables are in migrations/0005_accounts.sql.
//
// Worker secrets (the Deploy workflow copies each from the repository
// secret of the same name; a sign-in method is off until its secrets are
// there, and with no BETTER_AUTH_SECRET accounts are off altogether):
//   BETTER_AUTH_SECRET                    32+ random characters; signs
//                                         sessions (openssl rand -hex 32)
//   GOOGLE_CLIENT_ID, GOOGLE_CLIENT_SECRET  Google Cloud OAuth client
//   APPLE_CLIENT_ID, APPLE_CLIENT_SECRET  Apple Services ID, and the client
//                                         secret JWT (scripts/apple-secret.mjs;
//                                         it lasts 6 months at most)
//   RESEND_API_KEY                        sends the email links (Resend's
//                                         free plan: 100 a day, 3,000 a month)
// Passkeys need nothing: they're added from the account window after a
// first sign-in, then sign in on their own.

import { passkey } from '@better-auth/passkey'
import { betterAuth } from 'better-auth'
import { APIError } from 'better-auth/api'
import { captcha } from 'better-auth/plugins/captcha'
import { magicLink } from 'better-auth/plugins/magic-link'
import { isDisposable, networkOf } from './abuse'

export interface AuthEnv {
  DB: D1Database
  BETTER_AUTH_SECRET?: string
  GOOGLE_CLIENT_ID?: string
  GOOGLE_CLIENT_SECRET?: string
  APPLE_CLIENT_ID?: string
  APPLE_CLIENT_SECRET?: string
  RESEND_API_KEY?: string
  /** Turnstile (worker/abuse.ts): when set, email links need its check. */
  TURNSTILE_SITE_KEY?: string
  TURNSTILE_SECRET_KEY?: string
  TURNSTILE_VERIFY?: string
  /** For tests against a stand-in for Resend; normally unset. */
  RESEND_API?: string
  /** Who the email links come from; default "Naka Naka <hello@nakanaka.app>". */
  EMAIL_FROM?: string
  /** The game's address, when the Worker sits behind another server
   *  (`bun run dev` with JAPANGO_API, in .dev.vars); normally unset. */
  SITE_ORIGIN?: string
}

/** Email links sent a day: from one address, and in all (under Resend's
 *  free 100 a day, so a script can't run it up). */
const MAIL_PER_IP = 8
const MAIL_PER_DAY = 90

/** Sign-in by emailed link (see methods()). */
const EMAIL_LINKS = false

export type Method = 'google' | 'apple' | 'email' | 'passkey'

/** The sign-in methods that are set up. */
export function methods(env: AuthEnv): Method[] {
  if (!env.BETTER_AUTH_SECRET) return []
  const m: Method[] = []
  if (env.GOOGLE_CLIENT_ID && env.GOOGLE_CLIENT_SECRET) m.push('google')
  if (env.APPLE_CLIENT_ID && env.APPLE_CLIENT_SECRET) m.push('apple')
  // Email links are off for now (Henry, 2026-12-06: Google and passkeys
  // only, no Resend). Set EMAIL_LINKS to true and add RESEND_API_KEY to
  // bring them back; the code below is kept.
  if (EMAIL_LINKS && env.RESEND_API_KEY) m.push('email')
  m.push('passkey')
  return m
}

async function bump(db: D1Database, who: string) {
  const row = await db
    .prepare(
      `INSERT INTO usage (day, who, calls) VALUES (date('now'), ?, 1)
       ON CONFLICT(day, who) DO UPDATE SET calls = calls + 1 RETURNING calls`,
    )
    .bind(who)
    .first<{ calls: number }>()
  return row?.calls ?? 1
}

const esc = (s: string) => s.replace(/[&<>"]/g, (c) => `&#${c.charCodeAt(0)};`)

/** The sign-in email: one button, in Japanese and English. */
export function linkEmail(url: string) {
  const subject = 'なかなか · Your sign-in link for Naka Naka'
  const text = `ログインはこちら · Sign in to Naka Naka:\n\n${url}\n\nThe link works once, for 15 minutes. If you didn't ask for it, ignore this email.`
  const html = `<div style="font-family:system-ui,sans-serif;max-width:420px;margin:24px auto;color:#1d1b24">
<h1 style="font-size:22px;margin:0 0 4px">なかなか <span style="color:#888;font-weight:normal">Naka Naka</span></h1>
<p style="margin:0 0 20px">ログインはこちら · Tap to sign in.</p>
<p><a href="${esc(url)}" style="display:inline-block;background:#d9452b;color:#fff;padding:12px 22px;border-radius:10px;text-decoration:none;font-weight:bold">ログイン · Sign in</a></p>
<p style="color:#888;font-size:13px">The link works once, for 15 minutes. If you didn't ask for it, ignore this email.</p></div>`
  return { subject, text, html }
}

async function sendLink(env: AuthEnv, email: string, url: string, ip: string) {
  // Throwaway inboxes are how one person makes many accounts.
  if (isDisposable(email)) throw new APIError('BAD_REQUEST', { message: 'Please use your usual email address; throwaway ones can’t sign in. Or use Google, Apple or a passkey.' })
  if ((await bump(env.DB, `mail:${ip}`)) > MAIL_PER_IP) throw new APIError('TOO_MANY_REQUESTS', { message: 'Too many sign-in emails from here today. Try again tomorrow.' })
  if ((await bump(env.DB, 'mail:*')) > MAIL_PER_DAY) throw new APIError('TOO_MANY_REQUESTS', { message: 'The game has sent all its sign-in emails for today. Try Google, Apple or a passkey, or come back tomorrow.' })
  const { subject, text, html } = linkEmail(url)
  const res = await fetch(`${env.RESEND_API ?? 'https://api.resend.com'}/emails`, {
    method: 'POST',
    headers: {
      authorization: `Bearer ${env.RESEND_API_KEY}`,
      'content-type': 'application/json',
    },
    body: JSON.stringify({
      from: env.EMAIL_FROM || 'Naka Naka <hello@nakanaka.app>',
      to: [email],
      subject,
      text,
      html,
    }),
  })
  if (!res.ok) {
    console.error('resend', res.status, await res.text().catch(() => ''))
    throw new APIError('BAD_GATEWAY', { message: 'Couldn’t send the email. Try again in a minute.' })
  }
}

function makeAuth(env: AuthEnv, origin: string) {
  const on = methods(env)
  const host = new URL(origin).hostname
  return betterAuth({
    appName: 'Naka Naka',
    secret: env.BETTER_AUTH_SECRET,
    baseURL: origin,
    basePath: '/api/auth',
    // D1 straight in: Better Auth's Kysely adapter knows the binding.
    database: env.DB,
    // Apple sends its answer back as a form POST from its own site.
    trustedOrigins: [origin, 'https://appleid.apple.com'],
    session: {
      expiresIn: 60 * 60 * 24 * 90,
      updateAge: 60 * 60 * 24,
      // A signed copy of the session in a cookie, so most requests don't
      // need a D1 read to know who's playing.
      cookieCache: { enabled: true, maxAge: 5 * 60 },
    },
    account: {
      // The same person signing in with Google one day and an email link
      // the next ends up in one account (both providers check the email).
      accountLinking: {
        enabled: true,
        trustedProviders: ['google', 'apple', 'email-link'],
      },
    },
    socialProviders: {
      ...(on.includes('google') && {
        google: {
          clientId: env.GOOGLE_CLIENT_ID!,
          clientSecret: env.GOOGLE_CLIENT_SECRET!,
          prompt: 'select_account' as const,
        },
      }),
      ...(on.includes('apple') && {
        apple: {
          clientId: env.APPLE_CLIENT_ID!,
          clientSecret: env.APPLE_CLIENT_SECRET!,
        },
      }),
    },
    plugins: [
      passkey({ rpID: host, rpName: 'Naka Naka', origin }),
      ...(on.includes('email')
        ? [
            magicLink({
              expiresIn: 15 * 60,
              storeToken: 'hashed',
              sendMagicLink: async ({ email, url }, ctx) => {
                // Per network (an IPv6 /64), not per address.
                const ip = ctx?.request ? networkOf(ctx.request).narrow : 'unknown'
                await sendLink(env, email, url, ip)
              },
            }),
          ]
        : []),
      // A Turnstile check before an email link goes out, when it's set up.
      ...(env.TURNSTILE_SITE_KEY && env.TURNSTILE_SECRET_KEY
        ? [
            captcha({
              provider: 'cloudflare-turnstile',
              secretKey: env.TURNSTILE_SECRET_KEY,
              endpoints: ['/sign-in/magic-link'],
              expectedAction: 'sign-in',
              siteVerifyURLOverride: env.TURNSTILE_VERIFY,
            }),
          ]
        : []),
    ],
    rateLimit: {
      enabled: true,
      // Workers don't share memory between requests: count in D1.
      storage: 'database',
      window: 60,
      max: 60,
      customRules: { '/sign-in/magic-link': { window: 60, max: 3 } },
    },
    advanced: {
      ipAddress: { ipAddressHeaders: ['cf-connecting-ip'] },
      useSecureCookies: origin.startsWith('https:'),
    },
    telemetry: { enabled: false },
  })
}

export type Auth = ReturnType<typeof makeAuth>

const cache = new WeakMap<object, Map<string, Auth>>()

/** Better Auth for this Worker, or null when accounts aren't set up. */
export function authFor(req: Request, env: AuthEnv): Auth | null {
  if (!env.BETTER_AUTH_SECRET) return null
  const origin = env.SITE_ORIGIN ?? new URL(req.url).origin
  let byOrigin = cache.get(env)
  if (!byOrigin) cache.set(env, (byOrigin = new Map()))
  let auth = byOrigin.get(origin)
  if (!auth) byOrigin.set(origin, (auth = makeAuth(env, origin)))
  return auth
}

export interface SessionUser {
  id: string
  email: string
  name: string
  /** The email address was checked (Google, Apple, or the email link). */
  verified: boolean
}

/** Who's signed in on this request, if anyone. */
export async function sessionUser(req: Request, env: AuthEnv): Promise<SessionUser | null> {
  // No session cookie, no lookup (most requests are guests).
  if (!/better-auth\.session_token=/.test(req.headers.get('cookie') ?? '')) return null
  const auth = authFor(req, env)
  if (!auth) return null
  try {
    const s = await auth.api.getSession({ headers: req.headers })
    return s ? { id: s.user.id, email: s.user.email, name: s.user.name, verified: !!s.user.emailVerified } : null
  } catch (e) {
    console.error('session', e)
    return null
  }
}

/** /api/auth/*: Better Auth's own endpoints. */
export async function authRoutes(req: Request, env: AuthEnv) {
  const auth = authFor(req, env)
  if (!auth)
    return new Response(JSON.stringify({ error: 'accounts are not set up' }), {
      status: 503,
      headers: { 'content-type': 'application/json' },
    })
  return auth.handler(req)
}
