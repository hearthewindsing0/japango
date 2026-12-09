// POST /api/news: the landing page's "Get news" signup (index.html).
// Keeps the address in D1 (news_signups); nothing is mailed from here yet.
// Works as a plain form post (redirects back to /#news-thanks) and as a
// fetch with JSON or form data (answers JSON).

const EMAIL = /^[^\s@]{1,64}@[^\s@]{1,190}\.[^\s@]{2,}$/
/** Signups a day from one address: far above real use, stops a script. */
const MAX_PER_DAY = 20

export async function news(req: Request, db: D1Database): Promise<Response> {
  if (req.method !== 'POST') return Response.json({ error: 'method not allowed' }, { status: 405 })
  const type = req.headers.get('content-type') ?? ''
  let email = ''
  let lang = ''
  try {
    if (type.includes('application/json')) {
      const body = (await req.json()) as { email?: unknown; lang?: unknown }
      email = typeof body.email === 'string' ? body.email : ''
      lang = typeof body.lang === 'string' ? body.lang : ''
    } else {
      const form = await req.formData()
      email = String(form.get('email') ?? '')
      lang = String(form.get('lang') ?? '')
    }
  } catch {
    return Response.json({ error: 'bad request' }, { status: 400 })
  }
  const page = (req.headers.get('accept') ?? '').includes('text/html')
  const answer = (ok: boolean, status = 200) =>
    page
      ? Response.redirect(new URL(`/?home#${ok ? 'news-thanks' : 'news'}`, req.url).toString(), 303)
      : Response.json(ok ? { ok: true } : { error: 'bad email' }, { status })
  email = email.trim().toLowerCase()
  if (email.length > 254 || !EMAIL.test(email)) return answer(false, 400)
  const ip = req.headers.get('cf-connecting-ip') ?? 'unknown'
  const n = await db
    .prepare(
      `INSERT INTO usage (day, who, calls) VALUES (date('now'), ?, 1)
       ON CONFLICT(day, who) DO UPDATE SET calls = calls + 1 RETURNING calls`,
    )
    .bind(`news:${ip}`)
    .first<{ calls: number }>()
  if ((n?.calls ?? 0) > MAX_PER_DAY) return page ? answer(true) : Response.json({ error: 'too many' }, { status: 429 })
  // Same answer whether or not the address was already on the list.
  await db.prepare('INSERT OR IGNORE INTO news_signups (email, lang) VALUES (?, ?)').bind(email, lang.slice(0, 8) || null).run()
  return answer(true)
}

/** robots.txt: the live site lists its sitemap; staging and previews ask
 *  search engines to stay out. */
export function robots(stage: string | undefined, origin: string): Response {
  const body = stage
    ? 'User-agent: *\nDisallow: /\n'
    : `User-agent: *\nAllow: /\nDisallow: /api/\nDisallow: /playground/\nDisallow: /looks/\n\nSitemap: ${origin}/sitemap.xml\n`
  return new Response(body, { headers: { 'content-type': 'text/plain; charset=utf-8', 'cache-control': 'public, max-age=3600' } })
}
