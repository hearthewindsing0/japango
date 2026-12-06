// One-off: screenshots of the staff and customers in every walk-in place,
// the station staff, platform riders and people on the trains, for the PR.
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
const phone = set === 'phone'
const browser = await chromium.launch({ args: ['--use-angle=swiftshader', '--enable-unsafe-swiftshader', '--ignore-gpu-blocklist'] })
const ctx = await browser.newContext({ ...(phone ? { ...devices['iPhone 13'], deviceScaleFactor: 2 } : { viewport: { width: 1440, height: 900 }, deviceScaleFactor: 1 }), locale: 'en-US', timezoneId: 'Asia/Tokyo' })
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
const goUnder = (x, y, z) => J(([x, y, z]) => (window.japango.focus.current = { ...window.japango.focus.current, x, y, z, under: true }), [x, y, z])
/** Figures registered under a streetLive key. */
const figs = (key) => J((key) => (window.japango.streetLive.get(key)?.() ?? []).map((f) => ({ id: f.id, x: f.x, y: f.y, z: f.z })), key)
/** Stand ~1.3 m from someone, on their open side, and talk. */
async function talkTo(f, name, dx = 1.1, dy = 0.6) {
  await goUnder(f.x + dx, f.y + dy, f.z)
  await sleep(12000)
  await shot(`${name}-bubble`)
  await page.keyboard.press('Space')
  await sleep(55000)
  await shot(`${name}-chat`)
  await page.keyboard.press('Escape')
  await sleep(30000)
}

await page.goto(`${BASE}/`, { waitUntil: 'domcontentloaded' })
const m = await J(() => fetch('/tiles/roppongi/manifest.json').then((r) => r.json()))
// Find the landmarks' map points in the tiles.
const pois = await J(async (tiles) => {
  const out = {}
  const want = { donki: /^ドン・キホーテ$/, nact: /^国立新美術館$/, starbucks: /^スターバックス.*ミッドタウン/ }
  for (const [c, r] of tiles) {
    const t = await fetch(`/tiles/roppongi/${c}_${r}.json`).then((x) => (x.ok ? x.json() : null)).catch(() => null)
    for (const p of t?.pois ?? []) for (const [k, re] of Object.entries(want)) if (!out[k] && re.test(p.name)) out[k] = [p.x, p.y]
  }
  return out
}, m.tiles)
say('pois', JSON.stringify(pois))
await page.goto(`${BASE}/?play&time=13:30&weather=clear`, { waitUntil: 'domcontentloaded' })
await page.waitForFunction(() => !!window.japango?.focus, null, { timeout: 300000 })
await sleep(50000)

for (const id of ['starbucks', 'donki', 'nact']) {
  const p = pois[id]
  if (!p) {
    say('no poi', id)
    continue
  }
  await street(p[0], p[1])
  await sleep(45000)
  const door = await J((id) => {
    const it = window.japango.ug?.interiors.find((i) => i.id === id)
    if (!it) return null
    const pl = it.place
    const len = Math.hypot(pl.ux, pl.uy) || 1
    const [ux, uy] = [pl.ux / len, pl.uy / len]
    const [sx, sy] = pl.spots?.door ? [pl.spots.door[0] - uy * 3, pl.spots.door[1] + ux * 3] : [pl.x - 3 * uy, pl.y + 3 * ux]
    return { x: sx, y: sy, z: it.z }
  }, id)
  if (!door) {
    say('no interior', id)
    continue
  }
  await goUnder(door.x, door.y, door.z)
  await sleep(20000)
  const list = await figs(`room:${id}`)
  say(id, 'people', list.length, JSON.stringify(list.map((f) => f.id)))
  await shot(`${id}-inside`)
  const staff = list.find((f) => /barista-register|clerk-register-1|ticket-1|info/.test(f.id)) ?? list[0]
  if (staff) await talkTo(staff, `${id}-staff`, 0, 0)
  const guest = list.find((f) => /friend-1|couple-1|photo-1|queue-1/.test(f.id))
  if (guest && !phone) await talkTo(guest, `${id}-customers`)
}

// The station: the gate attendant, then down to a platform.
const st = await J(() => {
  const u = window.japango.ug
  const s = u?.stations[0]
  const g = s?.gates.find((g) => !g.solid)
  return s && g ? { id: s.id, x: g.x, y: g.y, z: g.z, ax: g.ax, ay: g.ay } : null
})
say('station', JSON.stringify(st))
if (st) {
  await street(st.x, st.y)
  await sleep(30000)
  await goUnder(st.x - st.ay * 2, st.y + st.ax * 2, st.z)
  await sleep(20000)
  const staff = await figs(`staff:${st.id}`)
  say('station staff', JSON.stringify(staff))
  await shot('station-gates')
  const gate = staff.find((f) => f.id.includes('gate'))
  if (gate) await talkTo(gate, 'station-gate-staff', 0.9, 0.9)
  const plat = staff.find((f) => f.id.includes('platform'))
  if (plat) {
    await goUnder(plat.x + 1.5, plat.y + 1.5, plat.z)
    await sleep(20000)
    await shot('platform')
    await talkTo(plat, 'platform-staff', 1.0, 1.0)
    // Riders: talk to one near you, then watch for a train in.
    const riders = await figs(`rider:${st.id}`)
    say('riders near', riders.length)
    if (riders[0] && !phone) await talkTo(riders[0], 'platform-rider', 1.0, 0.8)
    for (let k = 0; k < (phone ? 3 : 8); k++) {
      await sleep(25000)
      await shot(`platform-wait-${k}`)
    }
  }
}
await browser.close()
