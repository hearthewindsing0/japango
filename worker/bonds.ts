// /api/bonds: what the people of the game remember about a player
// (src/game/bonds.ts), kept in D1 so it survives a cleared browser.
//   GET  ?player=<id>            → { people: { <person>: Bond } }
//   PUT  { player, people }      → saves the bonds that are newer
// Every bond is checked and cut to size here; nothing costs money, but the
// saves per address per day are capped like progress saves.
import type { Bond } from '../src/game/bond'

const PLAYER = /^[0-9a-f-]{36}$/
const PERSON = /^[A-Za-z0-9_:.-]{1,64}$/
/** People in one save, and in all, per player. */
const MAX_PUT = 50
const MAX_PEOPLE = 3000
const MAX_MEMORIES = 12

const json = (body: unknown, status = 200) =>
  new Response(JSON.stringify(body), { status, headers: { 'content-type': 'application/json', 'cache-control': 'no-store' } })

const int = (v: unknown, lo: number, hi: number) => (typeof v === 'number' && isFinite(v) ? Math.min(hi, Math.max(lo, Math.round(v))) : lo)

/** A bond with every field checked, or null. */
export function cleanBond(v: unknown): Bond | null {
  const b = v as Partial<Bond> | null
  if (!b || typeof b !== 'object' || typeof b.updated !== 'number') return null
  const now = Date.now() + 86_400_000
  return {
    met: int(b.met, 0, 1_000_000),
    first: int(b.first, 0, now),
    last: int(b.last, 0, now),
    warmth: int(b.warmth, -5, 10),
    memories: (Array.isArray(b.memories) ? b.memories : [])
      .slice(-MAX_MEMORIES)
      .map((m) => ({
        fact: typeof m?.fact === 'string' ? m.fact.slice(0, 160) : '',
        at: typeof m?.at === 'string' && /^\d{4}-\d\d-\d\d$/.test(m.at) ? m.at : '',
      }))
      .filter((m) => m.fact),
    who:
      b.who && typeof b.who === 'object'
        ? {
            name: String(b.who.name ?? '').slice(0, 30),
            nameEn: String(b.who.nameEn ?? '').slice(0, 40),
            job: String(b.who.job ?? '').slice(0, 60),
            age: int(b.who.age, 0, 120),
          }
        : undefined,
    contact: b.contact == null ? undefined : int(b.contact, 0, now),
    updated: int(b.updated, 0, now),
  }
}

/** `allowed`: may this request use this player's bonds (worker/account.ts)? */
export async function bonds(req: Request, db: D1Database, url: URL, maxSaves: number, allowed: (player: string) => Promise<boolean>) {
  if (req.method === 'GET') {
    const player = url.searchParams.get('player') ?? ''
    if (!PLAYER.test(player)) return json({ error: 'bad player id' }, 400)
    if (!(await allowed(player))) return json({ error: 'sign in' }, 403)
    const { results } = await db.prepare('SELECT person, data FROM bonds WHERE player_id = ?').bind(player).all<{ person: string; data: string }>()
    const people: Record<string, Bond> = {}
    for (const r of results) {
      try {
        people[r.person] = JSON.parse(r.data)
      } catch {
        // skip a broken row
      }
    }
    return json({ people })
  }
  if (req.method !== 'PUT') return json({ error: 'method not allowed' }, 405)
  const body = (await req.json().catch(() => null)) as { player?: unknown; people?: unknown } | null
  const player = typeof body?.player === 'string' ? body.player : ''
  if (!PLAYER.test(player)) return json({ error: 'bad player id' }, 400)
  if (!(await allowed(player))) return json({ error: 'sign in' }, 403)
  const entries = body?.people && typeof body.people === 'object' ? Object.entries(body.people as Record<string, unknown>) : []
  if (entries.length > MAX_PUT) return json({ error: 'too many people' }, 413)
  const clean = entries.flatMap(([id, b]) => {
    const c = PERSON.test(id) ? cleanBond(b) : null
    return c ? [[id, c] as const] : []
  })
  if (!clean.length) return json({ ok: true, saved: 0 })
  const ip = req.headers.get('cf-connecting-ip') ?? 'unknown'
  const saves = await db
    .prepare(
      `INSERT INTO usage (day, who, calls) VALUES (date('now'), ?, 1)
       ON CONFLICT(day, who) DO UPDATE SET calls = calls + 1 RETURNING calls`,
    )
    .bind(`save:${ip}`)
    .first<{ calls: number }>()
  if ((saves?.calls ?? 0) > maxSaves) return json({ error: 'too many saves today' }, 429)
  const held = await db.prepare('SELECT count(*) AS n FROM bonds WHERE player_id = ?').bind(player).first<{ n: number }>()
  const full = (held?.n ?? 0) >= MAX_PEOPLE
  // New people only while there's room; the newer copy of a bond wins.
  const put = db.prepare(
    `INSERT INTO bonds (player_id, person, data, updated) ${full ? 'SELECT ?1, ?2, ?3, ?4 WHERE EXISTS (SELECT 1 FROM bonds WHERE player_id = ?1 AND person = ?2)' : 'VALUES (?1, ?2, ?3, ?4)'}
     ON CONFLICT(player_id, person) DO UPDATE SET data = excluded.data, updated = excluded.updated WHERE excluded.updated > bonds.updated`,
  )
  await db.batch([
    db.prepare("INSERT INTO players (id) VALUES (?) ON CONFLICT(id) DO UPDATE SET seen_at = datetime('now')").bind(player),
    ...clean.map(([id, b]) => put.bind(player, id, JSON.stringify(b), b.updated)),
  ])
  return json({ ok: true, saved: clean.length })
}
