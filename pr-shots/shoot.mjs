// One-off: screenshots of talking to people inside Ant 'n Bee, for the PR.
// Second run: chat camera kept clear of tables and other people.
// Run against `bun run dev` (dev build, so window.japango exists).
import { mkdirSync, writeFileSync } from 'node:fs'
import { chromium, devices } from 'playwright'

const set = process.argv[2] ?? 'desktop'
const BASE = 'http://localhost:5173'
const OUT = `pr-shots/out/${set}`
mkdirSync(OUT, { recursive: true })
const t0 = Date.now()
const say = (...a) => console.log(`[${set} ${Math.round((Date.now() - t0) / 1000)}s]`, ...a)
const sleep = (ms) => new Promise((r) => setTimeout(r, ms))
const browser = await chromium.launch({ args: ['--use-angle=swiftshader', '--enable-unsafe-swiftshader', '--ignore-gpu-blocklist'] })
const ctx = await browser.newContext({ ...(set === 'phone' ? { ...devices['iPhone 13'], deviceScaleFactor: 2 } : { viewport: { width: 1440, height: 900 }, deviceScaleFactor: 1 }), locale: 'en-US', timezoneId: 'Asia/Tokyo' })
await ctx.addInitScript(() => {
  localStorage.setItem('japango.talkHint', 'done')
  localStorage.setItem('japango.wordHint', 'done')
})
const page = await ctx.newPage()
page.setDefaultTimeout(300000)
page.on('pageerror', (e) => say('pageerror', e.message.slice(0, 300)))
page.on('console', (m) => m.type() === 'error' && say('console', m.text().slice(0, 200)))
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
  const text = await page.evaluate(() => document.body.innerText.replace(/\n{2,}/g, '\n').slice(0, 1500)).catch(() => '')
  say('text:', text.replace(/\n/g, ' | ').slice(0, 600))
}

// Where the bar is: local (a, b) meters from its door, into map meters.
await page.goto(`${BASE}/`, { waitUntil: 'domcontentloaded' })
const m = await page.evaluate(() => fetch('/tiles/roppongi/manifest.json').then((r) => r.json()))
const p = m.interiors.find((i) => i.id === 'antnbee')
say('door', JSON.stringify(p))
const len = Math.hypot(p.ux, p.uy) || 1
const ux = p.ux / len
const uy = p.uy / len
const at = (a, b) => [p.x + a * ux - b * uy, p.y + a * uy + b * ux]
const z = p.z - 2.6
const [sx, sy] = at(0.6, 7.4)
await page.goto(`${BASE}/?play&time=20:00&weather=clear&at=${sx.toFixed(2)},${sy.toFixed(2)},${z.toFixed(2)}`, { waitUntil: 'domcontentloaded' })
await page.waitForFunction(() => !!window.japango, null, { timeout: 300000 })
await sleep(60000)
const go = (a, b) => page.evaluate(([x, y, z]) => (window.japango.focus.current = { ...window.japango.focus.current, x, y, z, under: true }), [...at(a, b), z])

// 1. At the bar: the bubble over the bartender.
await go(-0.9, 7.4)
await sleep(15000)
await shot('bubble-bartender')
// 2. Talk to the bartender.
await page.keyboard.press('Space')
await sleep(60000)
await shot('chat-bartender')
await page.getByText('おすすめ', { exact: false }).first().click({ force: true, timeout: 15000 }).catch(() => say('no recommend'))
await sleep(25000)
await shot('chat-bartender-recommend')
await page.keyboard.press('Escape')
await sleep(40000)
// 3. The two regulars at the standing table.
await go(0.2, 6.6)
await sleep(15000)
await shot('bubble-regulars')
await page.keyboard.press('Space')
await sleep(60000)
await shot('chat-regulars')
await browser.close()
