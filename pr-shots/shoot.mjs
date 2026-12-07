// One-off: screenshots of the new talking spots (hills, midtown, konbini,
// park) with the pair there mid-conversation. Run against `bun run dev`.
import { mkdirSync, writeFileSync } from 'node:fs'
import { chromium } from 'playwright'

const set = process.argv[2] ?? 'lunch'
const TIME = set === 'lunch' ? '12:30' : '18:30'
const BASE = 'http://localhost:5173'
const OUT = `pr-shots/out/${set}`
mkdirSync(OUT, { recursive: true })
const t0 = Date.now()
const say = (...a) => console.log(`[${set} ${Math.round((Date.now() - t0) / 1000)}s]`, ...a)
const sleep = (ms) => new Promise((r) => setTimeout(r, ms))
const browser = await chromium.launch({ args: ['--use-angle=swiftshader', '--enable-unsafe-swiftshader', '--ignore-gpu-blocklist'] })
const ctx = await browser.newContext({ viewport: { width: 1440, height: 900 }, deviceScaleFactor: 1, locale: 'en-US', timezoneId: 'Asia/Tokyo' })
await ctx.addInitScript(() => {
  localStorage.setItem('japango.talkHint', 'done')
  localStorage.setItem('japango.wordHint', 'done')
})
const page = await ctx.newPage()
page.setDefaultTimeout(300000)
page.on('pageerror', (e) => say('pageerror', e.message.slice(0, 300)))
const cdp = await ctx.newCDPSession(page)
let n = 0
async function shot(name) {
  n += 1
  try {
    const { data } = await cdp.send('Page.captureScreenshot', { format: 'png' })
    writeFileSync(`${OUT}/${String(n).padStart(2, '0')}-${name}.png`, Buffer.from(data, 'base64'))
    say('shot', name)
  } catch (e) {
    say('screenshot failed', name, e.message)
  }
  const text = await page.evaluate(() => document.body.innerText.replace(/\n{2,}/g, '\n').slice(0, 800)).catch(() => '')
  say('text:', text.replace(/\n/g, ' | ').slice(0, 400))
}
const J = (fn, arg) => page.evaluate(fn, arg)
const street = (x, y) => J(([x, y]) => (window.japango.focus.current = { ...window.japango.focus.current, x, y, z: undefined, under: false }), [x, y])

await page.goto(`${BASE}/`, { waitUntil: 'domcontentloaded' })
const talk = await J(() => fetch('/talk/roppongi.json').then((r) => r.json()))
say('spots', JSON.stringify(talk.spots))
const counts = {}
for (const c of talk.conversations ?? talk.scenes ?? []) counts[c.spot] = (counts[c.spot] ?? 0) + 1
say('scenes per spot', JSON.stringify(counts))

await page.goto(`${BASE}/?play&time=${TIME}&weather=clear`, { waitUntil: 'domcontentloaded' })
await page.waitForFunction(() => !!window.japango?.focus, null, { timeout: 300000 })
await sleep(50000)

for (const s of talk.spots) {
  if (s.id === 'crossing') continue
  // Arrive a little way off first, so the tiles and the pair load.
  await street(s.x + 6, s.y + 6)
  await sleep(40000)
  const pair = await J((key) => (window.japango.streetLive.get(key)?.() ?? []).map((f) => ({ x: f.x, y: f.y })), `spot:${s.id}`)
  say(s.id, 'pair', JSON.stringify(pair), pair[0] ? `${Math.round(Math.hypot(pair[0].x - s.x, pair[0].y - s.y))} m from the spot point` : 'none')
  if (pair.length === 2) {
    const mx = (pair[0].x + pair[1].x) / 2
    const my = (pair[0].y + pair[1].y) / 2
    // Stand beside them, off the line between them.
    const dx = pair[1].x - pair[0].x
    const dy = pair[1].y - pair[0].y
    const len = Math.hypot(dx, dy) || 1
    await street(mx - (dy / len) * 4.5, my + (dx / len) * 4.5)
  }
  await sleep(25000)
  await shot(`${s.id}-a`)
  await sleep(20000)
  await shot(`${s.id}-b`)
}
await browser.close()
