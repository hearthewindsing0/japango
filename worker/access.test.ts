import { expect, test } from 'bun:test'
import { validAccessToken } from './access'

const team = 'nakanaka.cloudflareaccess.com'
const aud = 'aud-tag'
const enc = (o: unknown) => Buffer.from(JSON.stringify(o)).toString('base64url')

async function setup() {
  const pair = await crypto.subtle.generateKey(
    { name: 'RSASSA-PKCS1-v1_5', modulusLength: 2048, publicExponent: new Uint8Array([1, 0, 1]), hash: 'SHA-256' },
    true, ['sign', 'verify'],
  )
  const pub = { ...((await crypto.subtle.exportKey('jwk', pair.publicKey)) as JsonWebKey), kid: 'k1' }
  const sign = async (claims: Record<string, unknown>, kid = 'k1') => {
    const body = `${enc({ alg: 'RS256', kid })}.${enc(claims)}`
    const sig = await crypto.subtle.sign('RSASSA-PKCS1-v1_5', pair.privateKey, new TextEncoder().encode(body))
    return `${body}.${Buffer.from(sig).toString('base64url')}`
  }
  return { keys: [pub], sign }
}

const good = () => ({ aud: [aud], iss: `https://${team}`, exp: Date.now() / 1000 + 600, email: 'me@example.com' })

test('accepts a token Access signed for staging', async () => {
  const { keys, sign } = await setup()
  expect(await validAccessToken(await sign(good()), team, aud, keys)).toBe(true)
})

test('refuses wrong audience, issuer, expiry, key or tampering', async () => {
  const { keys, sign } = await setup()
  expect(await validAccessToken(await sign({ ...good(), aud: ['other'] }), team, aud, keys)).toBe(false)
  expect(await validAccessToken(await sign({ ...good(), iss: 'https://evil.cloudflareaccess.com' }), team, aud, keys)).toBe(false)
  expect(await validAccessToken(await sign({ ...good(), exp: Date.now() / 1000 - 1 }), team, aud, keys)).toBe(false)
  expect(await validAccessToken(await sign(good(), 'k2'), team, aud, keys)).toBe(false)
  const [h, , s] = (await sign(good())).split('.')
  expect(await validAccessToken(`${h}.${enc({ ...good(), email: 'x@example.com' })}.${s}`, team, aud, keys)).toBe(false)
  const other = await setup()
  expect(await validAccessToken(await other.sign(good()), team, aud, keys)).toBe(false)
  expect(await validAccessToken('nonsense', team, aud, keys)).toBe(false)
})
