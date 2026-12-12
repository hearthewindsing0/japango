// Copies the game's secrets from the GitHub Action's environment onto a
// Worker, in one go (wrangler secret bulk). A secret whose repository
// secret isn't set is left as it is. Used by the Deploy workflows:
//
//   bun scripts/cf-secrets.mjs                   the live game
//   bun scripts/cf-secrets.mjs --env staging     staging
//   bun scripts/cf-secrets.mjs --env staging --out f.json
//                                                only write them to f.json
//                                                (for PR previews)
//
// Staging shares most keys with the live game, but never its Stripe keys:
// it takes STAGING_STRIPE_SECRET_KEY / STAGING_STRIPE_WEBHOOK_SECRET
// instead, and refuses a live (sk_live_/rk_live_) key, so nothing on
// staging can take real money.
import { execFileSync } from 'node:child_process'
import { mkdtempSync, writeFileSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join } from 'node:path'

const arg = (name) => (process.argv.includes(name) ? process.argv[process.argv.indexOf(name) + 1] : '')
const env = arg('--env')
const out = arg('--out')
if (env && env !== 'staging') throw new Error(`Unknown environment ${env}`)
const staging = env === 'staging'

/** Worker secret name -> the Action's environment variable it comes from. */
const FROM = {
  // Tokyo Metro's live train data (worker/trains-live.ts).
  ODPT_TOKEN: 'ODPT_TOKEN',
  // Sign-in (worker/auth.ts). BETTER_AUTH_SECRET turns accounts on; each
  // method comes on with its own keys. Staging can share them: its cookies
  // live on its own address and its accounts in its own database. (For
  // Google and Apple, add staging's address to their allowed return URLs.)
  BETTER_AUTH_SECRET: 'BETTER_AUTH_SECRET',
  GOOGLE_CLIENT_ID: 'GOOGLE_CLIENT_ID',
  GOOGLE_CLIENT_SECRET: 'GOOGLE_CLIENT_SECRET',
  APPLE_CLIENT_ID: 'APPLE_CLIENT_ID',
  APPLE_CLIENT_SECRET: 'APPLE_CLIENT_SECRET',
  RESEND_API_KEY: 'RESEND_API_KEY',
  // Live AI replies on the game's key (worker/npc-reply.ts). Not the
  // ANTHROPIC_API_KEY repository secret: that would switch the
  // Conversations workflow off workload identity.
  // Staging and previews take their own key (STAGING_ANTHROPIC_WORKER_KEY,
  // ideally from a workspace with a low spend limit), never the live one.
  ANTHROPIC_API_KEY: staging ? 'STAGING_ANTHROPIC_WORKER_KEY' : 'ANTHROPIC_WORKER_KEY',
  // Voicing live AI replies (worker/npc-reply.ts): iPhones won't start the
  // browser's own voice after the wait for a reply, so the server makes the
  // clip. The same key the Voice lines workflow uses.
  ELEVENLABS_API_KEY: 'ELEVENLABS_API_KEY',
  // The human check in front of free AI replies and email links, and where
  // abuse alerts go (worker/abuse.ts). Both Turnstile keys or neither.
  TURNSTILE_SITE_KEY: 'TURNSTILE_SITE_KEY',
  TURNSTILE_SECRET_KEY: 'TURNSTILE_SECRET_KEY',
  ALERT_EMAIL: 'ALERT_EMAIL',
  // Charging the KAERU card (worker/card.ts).
  STRIPE_SECRET_KEY: staging ? 'STAGING_STRIPE_SECRET_KEY' : 'STRIPE_SECRET_KEY',
  STRIPE_WEBHOOK_SECRET: staging ? 'STAGING_STRIPE_WEBHOOK_SECRET' : 'STRIPE_WEBHOOK_SECRET',
}

const secrets = {}
for (const [name, from] of Object.entries(FROM)) {
  const v = process.env[from]
  if (v) secrets[name] = v
}
// Accounts stay off until BETTER_AUTH_SECRET is set, so its sign-in keys wait too.
if (!secrets.BETTER_AUTH_SECRET) {
  for (const k of ['GOOGLE_CLIENT_ID', 'GOOGLE_CLIENT_SECRET', 'APPLE_CLIENT_ID', 'APPLE_CLIENT_SECRET', 'RESEND_API_KEY']) delete secrets[k]
}
if (staging && /^(sk|rk)_live_/.test(secrets.STRIPE_SECRET_KEY ?? '')) {
  throw new Error('STAGING_STRIPE_SECRET_KEY is a live Stripe key. Staging only takes test keys (sk_test_...).')
}

console.log(`Secrets for ${staging ? 'staging' : 'the live game'}: ${Object.keys(secrets).join(', ') || 'none set yet'}`)
const file = out || join(mkdtempSync(join(tmpdir(), 'secrets-')), 'secrets.json')
writeFileSync(file, JSON.stringify(secrets), { mode: 0o600 })
if (!out && Object.keys(secrets).length) {
  execFileSync('bunx', ['wrangler', 'secret', 'bulk', file, '--env', env], { stdio: 'inherit' })
}
