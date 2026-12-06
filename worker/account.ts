// /api/account: the player's account, and saving a guest into one.
//
//   GET  /api/account?player=  { methods, turnstile, user, player?, avatar?, owned? }
//                              owned (signed out): the browser's player id
//                              belongs to an account
//                              methods: the sign-in methods set up here
//                              (none: accounts are off); user: who's signed
//                              in, or null
//   POST /api/account/claim    { player?, avatar? }  after signing in: the
//                              guest in this browser becomes the account's
//                              (or merges into the player the account
//                              already has). Answers { player, avatar }: the
//                              id the browser keeps from now on, and the
//                              account's character. (The guest's KAERU
//                              card joins the account on its next call to
//                              /api/card, worker/card.ts.)
//   PUT  /api/account/avatar   { avatar }  the character changed
//
// Signing in and out is Better Auth's (worker/auth.ts, /api/auth/*).
//
// Guest data (progress, bonds) is keyed by an anonymous player id anyone
// could send. Once a player belongs to an account, only that account's
// session can read or write it (playerAccess, used by /api/progress and
// /api/bonds).

import type { CardEnv } from './card'
import { methods, sessionUser } from './auth'

/** Turnstile's site key, when email links need its check (worker/auth.ts). */
const turnstileKey = (env: CardEnv) => (env.TURNSTILE_SITE_KEY && env.TURNSTILE_SECRET_KEY ? env.TURNSTILE_SITE_KEY : null)

const PLAYER = /^[0-9a-f-]{36}$/
/** A saved character is small; anything bigger isn't one. */
const MAX_AVATAR = 2000

const url = (req: Request) => new URL(req.url)

const json = (body: unknown, status = 200) =>
  new Response(JSON.stringify(body), {
    status,
    headers: {
      'content-type': 'application/json',
      'cache-control': 'no-store',
    },
  })

/** A character as the creator saves it, re-serialized, or null. */
export function cleanAvatar(v: unknown): string | null {
  if (!v || typeof v !== 'object') return null
  const a = v as Record<string, unknown>
  if (a.v !== 1 || (a.gender !== 'man' && a.gender !== 'woman')) return null
  // Only flat strings, booleans and numbers, as in src/game/avatar.ts.
  const flat: Record<string, string | boolean | number> = {}
  for (const [k, x] of Object.entries(a)) {
    if (!/^[A-Za-z]{1,20}$/.test(k)) continue
    if (typeof x === 'string') flat[k] = x.slice(0, 80)
    else if (typeof x === 'boolean' || (typeof x === 'number' && isFinite(x))) flat[k] = x
  }
  const s = JSON.stringify(flat)
  return s.length <= MAX_AVATAR ? s : null
}

const parse = (s: string | null | undefined) => {
  try {
    return s ? (JSON.parse(s) as unknown) : null
  } catch {
    return null
  }
}

/**
 * May this request use this player's saved data? A guest's (no account)
 * is open to whoever has the id, as before accounts; an account's only to
 * its session; a guest already merged into an account to nobody.
 */
export async function playerAccess(req: Request, env: CardEnv, player: string): Promise<boolean> {
  const row = await env.DB.prepare('SELECT user_id, merged_into FROM players WHERE id = ?').bind(player).first<{ user_id: string | null; merged_into: string | null }>()
  if (!row) return true
  if (row.merged_into) return false
  if (!row.user_id) return true
  return (await sessionUser(req, env))?.id === row.user_id
}

async function claim(req: Request, env: CardEnv, user: string) {
  const body = (await req.json().catch(() => null)) as {
    player?: unknown
    avatar?: unknown
  } | null
  const guest = typeof body?.player === 'string' && PLAYER.test(body.player) ? body.player : null
  const avatar = cleanAvatar(body?.avatar)
  const db = env.DB
  const mine = await db.prepare('SELECT id, avatar FROM players WHERE user_id = ?').bind(user).first<{ id: string; avatar: string | null }>()
  const g = guest ? await db.prepare('SELECT user_id, merged_into FROM players WHERE id = ?').bind(guest).first<{ user_id: string | null; merged_into: string | null }>() : null
  // A guest that's still a guest (or already this account's).
  const free = !!guest && (!g || (!g.merged_into && (!g.user_id || g.user_id === user)))
  let player: string
  if (!mine) {
    // The account's first player: the guest itself, or a new one.
    player = free ? guest! : crypto.randomUUID()
    await db
      .prepare(
        `INSERT INTO players (id, user_id, avatar) VALUES (?1, ?2, ?3)
         ON CONFLICT(id) DO UPDATE SET user_id = ?2, avatar = coalesce(players.avatar, ?3), seen_at = datetime('now')`,
      )
      .bind(player, user, avatar)
      .run()
  } else {
    player = mine.id
    if (free && guest !== player) {
      // Everything the guest did moves into the account's player: found
      // places and stamps add up, and for each person the newer bond wins.
      await db.batch([
        db.prepare('INSERT OR IGNORE INTO progress (player_id, kind, item, at) SELECT ?2, kind, item, at FROM progress WHERE player_id = ?1').bind(guest, player),
        db
          .prepare(
            `INSERT INTO bonds (player_id, person, data, updated) SELECT ?2, person, data, updated FROM bonds WHERE player_id = ?1
             ON CONFLICT(player_id, person) DO UPDATE SET data = excluded.data, updated = excluded.updated WHERE excluded.updated > bonds.updated`,
          )
          .bind(guest, player),
        db.prepare('DELETE FROM progress WHERE player_id = ?').bind(guest),
        db.prepare('DELETE FROM bonds WHERE player_id = ?').bind(guest),
        db
          .prepare(
            `INSERT INTO players (id, merged_into) VALUES (?1, ?2)
             ON CONFLICT(id) DO UPDATE SET merged_into = ?2, user_id = NULL`,
          )
          .bind(guest, player),
        // The account keeps its own character; a new one only if it had none.
        db.prepare("UPDATE players SET avatar = coalesce(avatar, ?2), seen_at = datetime('now') WHERE id = ?1").bind(player, avatar),
      ])
    } else if (avatar && !mine.avatar) {
      await db.prepare('UPDATE players SET avatar = ? WHERE id = ?').bind(avatar, player).run()
    }
  }
  const saved = await db.prepare('SELECT avatar FROM players WHERE id = ?').bind(player).first<{ avatar: string | null }>()
  return json({ player, avatar: parse(saved?.avatar) })
}

export async function account(req: Request, env: CardEnv, path: string): Promise<Response> {
  // Same-site only for changes: another page can't save into an account.
  if (req.method !== 'GET') {
    const origin = req.headers.get('origin')
    if (origin && origin !== (env.SITE_ORIGIN ?? new URL(req.url).origin)) return json({ error: 'wrong origin' }, 403)
  }
  const on = methods(env)
  const user = on.length ? await sessionUser(req, env) : null
  if (path === '') {
    if (req.method !== 'GET') return json({ error: 'method not allowed' }, 405)
    if (!user) {
      // ?player=: does this browser's player id belong to an account (it
      // was signed in here, and isn't now)? Then it signs back in, or
      // starts a fresh guest; it can't keep playing on that id.
      const asked = url(req).searchParams.get('player') ?? ''
      const row = PLAYER.test(asked)
        ? await env.DB.prepare('SELECT user_id, merged_into FROM players WHERE id = ?').bind(asked).first<{ user_id: string | null; merged_into: string | null }>()
        : null
      return json({ methods: on, user: null, owned: !!(row?.user_id || row?.merged_into), turnstile: turnstileKey(env) })
    }
    const p = await env.DB.prepare('SELECT id, avatar FROM players WHERE user_id = ?').bind(user.id).first<{ id: string; avatar: string | null }>()
    return json({
      methods: on,
      turnstile: turnstileKey(env),
      user: { email: user.email, name: user.name },
      player: p?.id ?? null,
      avatar: parse(p?.avatar),
    })
  }
  if (!user) return json({ error: 'not signed in' }, 401)
  if (path === 'claim' && req.method === 'POST') return claim(req, env, user.id)
  if (path === 'avatar' && req.method === 'PUT') {
    const body = (await req.json().catch(() => null)) as {
      avatar?: unknown
    } | null
    const avatar = cleanAvatar(body?.avatar)
    if (!avatar) return json({ error: 'bad avatar' }, 400)
    const r = await env.DB.prepare('UPDATE players SET avatar = ? WHERE user_id = ?').bind(avatar, user.id).run()
    return r.meta.changes ? json({ ok: true }) : json({ error: 'no player yet' }, 409)
  }
  return json({ error: 'not found' }, 404)
}
