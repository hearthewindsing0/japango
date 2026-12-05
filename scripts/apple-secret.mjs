// Makes the APPLE_CLIENT_SECRET for "Continue with Apple" (worker/auth.ts).
// Apple doesn't hand out a fixed client secret: it's a JWT you sign with a
// Sign in with Apple key, and it lasts at most 6 months, so run this again
// before it runs out (the date is printed) and update the repository secret.
//
//   bun scripts/apple-secret.mjs <AuthKey_XXXX.p8> <team id> <key id> <services id>
//
// team id: Apple Developer > Membership. key id: the key's id (Keys, with
// "Sign in with Apple" on). services id: the Services ID made for the
// website (also the APPLE_CLIENT_ID secret), e.g. app.nakanaka.signin.
import { readFileSync } from 'node:fs'

const [file, team, key, client] = process.argv.slice(2)
if (!file || !team || !key || !client) {
  console.error('usage: bun scripts/apple-secret.mjs <AuthKey.p8> <team id> <key id> <services id>')
  process.exit(1)
}
const pem = readFileSync(file, 'utf8').replace(/-----[^-]+-----|\s/g, '')
const der = Uint8Array.from(atob(pem), (c) => c.charCodeAt(0))
const pk = await crypto.subtle.importKey('pkcs8', der, { name: 'ECDSA', namedCurve: 'P-256' }, false, ['sign'])
const b64 = (x) => Buffer.from(typeof x === 'string' ? x : new Uint8Array(x)).toString('base64url')
const now = Math.floor(Date.now() / 1000)
const exp = now + 180 * 86400 - 3600
const head = b64(JSON.stringify({ alg: 'ES256', kid: key, typ: 'JWT' }))
const body = b64(JSON.stringify({ iss: team, iat: now, exp, aud: 'https://appleid.apple.com', sub: client }))
// Web Crypto signs ECDSA as raw r|s, which is what a JWT wants.
const sig = await crypto.subtle.sign({ name: 'ECDSA', hash: 'SHA-256' }, pk, new TextEncoder().encode(`${head}.${body}`))
console.log(`${head}.${body}.${b64(sig)}`)
console.error(`\nGood until ${new Date(exp * 1000).toISOString().slice(0, 10)}. Put it in the APPLE_CLIENT_SECRET repository secret, then run Deploy staging and Deploy production.`)
