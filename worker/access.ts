// Staging's second lock. Cloudflare Access (set up on the nakanaka-staging
// Worker in the Cloudflare dashboard) is the real gate: nobody reaches
// staging.nakanaka.app, its workers.dev address or a PR preview without
// signing in first. This checks Access's signed token on every request as
// well, so if Access is ever switched off or loses a hostname by mistake,
// staging shuts instead of opening to the world.
//
// Only off the live site (STAGE = staging / preview), and only once
// wrangler.toml names the Access team and the application's audience tag
// (ACCESS_TEAM_DOMAIN, ACCESS_AUD). The live game never calls this.

export interface AccessEnv {
  /** "nakanaka.cloudflareaccess.com": the Zero Trust team's address. */
  ACCESS_TEAM_DOMAIN?: string
  /** The Access application's Audience (AUD) tag. */
  ACCESS_AUD?: string
}

type Jwk = JsonWebKey & { kid?: string }
let certs: { team: string; keys: Jwk[]; at: number } | undefined

async function keysFor(team: string, refresh = false): Promise<Jwk[]> {
  const age = certs?.team === team ? Date.now() - certs.at : Infinity
  // A refresh at most once a minute, so made-up tokens can't hammer Access.
  if (certs && age < (refresh ? 60_000 : 3600_000)) return certs.keys
  const res = await fetch(`https://${team}/cdn-cgi/access/certs`)
  if (!res.ok) throw new Error(`Access certs: ${res.status}`)
  const { keys } = (await res.json()) as { keys: Jwk[] }
  certs = { team, keys, at: Date.now() }
  return keys
}

const b64url = (s: string) => Uint8Array.from(atob(s.replace(/-/g, '+').replace(/_/g, '/')), (c) => c.charCodeAt(0))
const part = (s: string) => JSON.parse(new TextDecoder().decode(b64url(s)))

/** True when `token` is an RS256 token signed by one of `keys`, for `aud`,
 *  from `https://<team>`, and not expired. */
export async function validAccessToken(token: string, team: string, aud: string, keys: Jwk[], now = Date.now()) {
  const [h, p, sig] = token.split('.')
  if (!h || !p || !sig) return false
  try {
    const header = part(h)
    const claims = part(p)
    if (header.alg !== 'RS256') return false
    const key = keys.find((k) => k.kid === header.kid)
    if (!key) return false
    const auds = Array.isArray(claims.aud) ? claims.aud : [claims.aud]
    if (!auds.includes(aud)) return false
    if (claims.iss !== `https://${team}`) return false
    if (typeof claims.exp !== 'number' || claims.exp * 1000 < now) return false
    const verifier = await crypto.subtle.importKey('jwk', key, { name: 'RSASSA-PKCS1-v1_5', hash: 'SHA-256' }, false, ['verify'])
    return await crypto.subtle.verify('RSASSA-PKCS1-v1_5', verifier, b64url(sig), new TextEncoder().encode(`${h}.${p}`))
  } catch {
    return false
  }
}

/** Access's token: the header Access adds, or its sign-in cookie. */
function tokenOf(req: Request) {
  const header = req.headers.get('cf-access-jwt-assertion')
  if (header) return header
  const cookie = req.headers.get('cookie') ?? ''
  return /(?:^|;\s*)CF_Authorization=([^;]+)/.exec(cookie)?.[1] ?? ''
}

/** A 403 when the request didn't come through Access, else null. */
export async function requireAccess(req: Request, env: AccessEnv): Promise<Response | null> {
  const team = env.ACCESS_TEAM_DOMAIN
  const aud = env.ACCESS_AUD
  if (!team || !aud) return null
  const token = tokenOf(req)
  if (token) {
    try {
      if (await validAccessToken(token, team, aud, await keysFor(team))) return null
      // Access may have rotated its keys since we fetched them.
      if (await validAccessToken(token, team, aud, await keysFor(team, true))) return null
    } catch {
      // Couldn't reach Access's keys: stay shut.
    }
  }
  return new Response('Staging is private.\n', {
    status: 403,
    headers: { 'content-type': 'text/plain', 'cache-control': 'no-store', 'x-robots-tag': 'noindex' },
  })
}
