// Counters in D1's usage table (migrations/0002_usage.sql): one row per
// (day, who). `day` is a Tokyo day "2026-12-06", an hour "2026-12-06T09",
// a minute (UTC) "2026-12-06T00:45", a week "w2958", or 'ever' for things
// given once.

/** Adds one to a counter, only if it's under `limit`. Its new count, or 0
 *  when it was already at the limit. */
export async function take(db: D1Database, day: string, who: string, limit: number) {
  if (limit <= 0) return 0
  const row = await db
    .prepare(
      `INSERT INTO usage (day, who, calls) VALUES (?1, ?2, 1)
       ON CONFLICT(day, who) DO UPDATE SET calls = calls + 1 WHERE calls < ?3
       RETURNING calls`,
    )
    .bind(day, who, limit)
    .first<{ calls: number }>()
  return row?.calls ?? 0
}

/** A counter: its day and who. */
export type Counter = [day: string, who: string]

/** Gives one back on each (the thing it counted didn't happen). */
export const giveBack = (db: D1Database, counters: Counter[]) =>
  counters.length
    ? db.batch(counters.map(([day, who]) => db.prepare('UPDATE usage SET calls = max(0, calls - 1) WHERE day = ? AND who = ?').bind(day, who)))
    : Promise.resolve([])

export async function count(db: D1Database, day: string, who: string) {
  return (await db.prepare('SELECT calls FROM usage WHERE day = ? AND who = ?').bind(day, who).first<{ calls: number }>())?.calls ?? 0
}

/** Drops dated counters older than a week ('ever' and weeks stay: "w…"
 *  and "ever" sort after any date). */
export const prune = (db: D1Database, now = Date.now()) =>
  db.prepare('DELETE FROM usage WHERE day < ?').bind(new Date(now - 8 * 86400_000).toISOString().slice(0, 10)).run()

/** Today in Tokyo, "2026-12-06"; this hour there, "2026-12-06T09". */
export const tokyoDay = (now = Date.now()) => new Date(now + 9 * 3600_000).toISOString().slice(0, 10)
export const tokyoHour = (now = Date.now()) => new Date(now + 9 * 3600_000).toISOString().slice(0, 13)
/** This week (Tokyo days since 1970, in sevens). */
export const tokyoWeek = (now = Date.now()) => `w${Math.floor((now + 9 * 3600_000) / (7 * 86400_000))}`
/** This minute, for per-minute limits. */
export const minute = (now = Date.now()) => new Date(now).toISOString().slice(0, 16)
