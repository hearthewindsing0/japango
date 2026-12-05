// UI audit: walks the game through every UI state and screenshots it.
// Run against `bun run dev` (dev build, so window.japango exists):
//   bun ui-audit/shoot.mjs desktop|phone|onboarding [baseUrl]
// Writes ui-audit/out/<set>/NN-name.png and ui-audit/out/<set>/log.json
// (the visible HUD text in each shot, to list widgets).
import { mkdirSync, writeFileSync } from 'node:fs'
import { chromium, devices } from 'playwright'

const set = process.argv[2] ?? 'desktop'
const BASE = (process.argv[3] ?? 'http://localhost:5173').replace(/\/$/, '')
const OUT = `ui-audit/out/${set}`
mkdirSync(OUT, { recursive: true })
const log = []
let n = 0
const t0 = Date.now()
const say = (...a) => console.log(`[${set} ${Math.round((Date.now() - t0) / 1000)}s]`, ...a)
const sleep = (ms) => new Promise((r) => setTimeout(r, ms))

const browser = await chromium.launch({
  args: ['--use-angle=swiftshader', '--enable-unsafe-swiftshader', '--ignore-gpu-blocklist', '--autoplay-policy=no-user-gesture-required'],
})
const ctxOpts =
  set === 'phone'
    ? { ...devices['iPhone 13'], deviceScaleFactor: 2 }
    : { viewport: { width: 1440, height: 900 }, deviceScaleFactor: 1 }

const AVATAR = null // let the game use its default avatar

async function open(query, { fresh = false, tipsSeen = false } = {}) {
  const ctx = await browser.newContext({ ...ctxOpts, locale: 'en-US', timezoneId: 'Asia/Tokyo' })
  if (tipsSeen)
    await ctx.addInitScript(() => {
      // A returning player: the one-time tips are gone.
      for (const k of Object.keys(localStorage)) void k
      localStorage.setItem('japango.talkHint', 'done')
      localStorage.setItem('japango.wordHint', 'done')
    })
  void fresh
  void AVATAR
  const page = await ctx.newPage()
  page.setDefaultTimeout(240000)
  page.on('pageerror', (e) => say('pageerror', e.message.slice(0, 200)))
  const cdp = await ctx.newCDPSession(page)
  page._cdp = cdp
  say('open', query)
  await page.goto(`${BASE}/${query}`, { waitUntil: 'domcontentloaded', timeout: 240000 })
  return page
}

async function ready(page, extra = 25000) {
  // The hotbar appears once the map is loaded and the game is playing.
  await page.waitForFunction(() => document.body.innerText.includes('ふりがな') || document.body.innerText.includes('Furigana'), null, { timeout: 300000 }).catch(() => say('hotbar never appeared'))
  await sleep(extra)
}

async function shot(page, name, note = '') {
  n += 1
  const file = `${String(n).padStart(2, '0')}-${name}.png`
  try {
    const { data } = await page._cdp.send('Page.captureScreenshot', { format: 'png' })
    writeFileSync(`${OUT}/${file}`, Buffer.from(data, 'base64'))
  } catch (e) {
    say('screenshot failed', name, e.message)
  }
  const hud = await page
    .evaluate(() => {
      // Every visible box in the HUD with a bit of its text, top to bottom.
      const out = []
      const vw = innerWidth
      const vh = innerHeight
      for (const el of document.querySelectorAll('button, [role=dialog], .ja, input, textarea, [class*="corner"], [class*="Panel"], [data-slot]')) {
        const r = el.getBoundingClientRect()
        if (r.width < 4 || r.height < 4 || r.bottom < 0 || r.right < 0 || r.top > vh || r.left > vw) continue
        const s = getComputedStyle(el)
        if (s.visibility === 'hidden' || s.display === 'none' || Number(s.opacity) === 0) continue
        const text = (el.innerText || el.getAttribute('aria-label') || el.getAttribute('title') || '').replace(/\s+/g, ' ').trim().slice(0, 90)
        if (!text) continue
        out.push({ tag: el.tagName.toLowerCase(), x: Math.round(r.left), y: Math.round(r.top), w: Math.round(r.width), h: Math.round(r.height), text })
      }
      return { text: document.body.innerText.replace(/\n{2,}/g, '\n').slice(0, 4000), boxes: out.slice(0, 120), coverage: out.length }
    })
    .catch(() => null)
  log.push({ file, name, note, hud })
  writeFileSync(`${OUT}/log.json`, JSON.stringify(log, null, 1))
  say('shot', file)
}

const key = async (page, k, wait = 4000) => {
  await page.keyboard.press(k)
  await sleep(wait)
}
const clickText = async (page, text, wait = 5000) => {
  const ok = await page
    .getByText(text, { exact: false })
    .first()
    .click({ timeout: 15000, force: true })
    .then(
      () => true,
      () => false,
    )
  if (!ok) say('no button', text)
  await sleep(wait)
  return ok
}
const teleport = (page, x, y) =>
  page.evaluate(([x, y]) => {
    const j = window.japango
    j.focus.current = { ...j.focus.current, x, y, under: false, z: undefined }
  }, [x, y])

/** The map manifest: discoveries, slopes, interiors, spawn. */
const manifest = async (page) => page.evaluate(() => fetch('/tiles/roppongi/manifest.json').then((r) => r.json()))

/** Teleport next to the nearest standing pair (or anyone) on the street. */
async function nextToSomeone(page, preferGroup = true) {
  return page.evaluate((preferGroup) => {
    const j = window.japango
    const f = j.focus.current
    let best = null
    let bd = Infinity
    for (const [, list] of j.streetLive)
      for (const w of list()) {
        if (preferGroup && w.walking) continue
        const d = Math.hypot(w.x - f.x, w.y - f.y)
        if (d < bd) [bd, best] = [d, w]
      }
    if (!best) return null
    j.focus.current = { ...f, x: best.x + 1.2, y: best.y + 0.6 }
    return { id: best.id, d: bd, walking: best.walking }
  }, preferGroup)
}

async function firstWord(page) {
  // An underlined word in any Japanese text on the HUD.
  const b = page.locator('.ja button').first()
  const ok = await b.click({ timeout: 10000, force: true }).then(
    () => true,
    () => false,
  )
  await sleep(4000)
  return ok
}

async function streetSet() {
  const phone = set === 'phone'
  // 1. First arrival on the street (tips not yet seen), daytime.
  let p = await open('?play&time=13:00&weather=clear')
  await ready(p, 35000)
  await shot(p, 'street-day-first-visit', 'Spawn in front of ALMOND, first time: one-time tips showing')
  const m = await manifest(p).catch(() => null)

  // 2. Walking / running.
  if (!phone) {
    await p.keyboard.down('Shift')
    await p.keyboard.down('ArrowUp')
    await sleep(6000)
    await shot(p, 'street-running', 'Holding Shift + Up (running)')
    await p.keyboard.up('ArrowUp')
    await p.keyboard.up('Shift')
    await sleep(3000)
  }

  // 3. A discovery, a slope sign, a door sign, a place card.
  if (m?.discoveries?.length) {
    const d = m.discoveries.find((d) => d.stamp) ?? m.discoveries[0]
    await teleport(p, d.x + 1, d.y + 1)
    await sleep(20000)
    await shot(p, 'discovery-card', `Next to discovery ${d.en}`)
  }
  if (m?.slopes?.length) {
    const s = m.slopes[0].signs[0]
    await teleport(p, s.x + 0.5, s.y + 0.5)
    await sleep(20000)
    await shot(p, 'slope-sign', `At the ${m.slopes[0].name} sign`)
  }
  const bar = m?.interiors?.find((i) => /ant/i.test(i.id ?? '')) ?? m?.interiors?.[0]
  if (bar) {
    await teleport(p, bar.x + bar.uy * 1.6, bar.y - bar.ux * 1.6)
    await sleep(20000)
    await shot(p, 'door-sign', `Outside the door of ${bar.id}`)
  }

  // 4. Overheard talk + approach + chat, back at the crossing.
  await teleport(p, m?.spawn?.x ?? 0, m?.spawn?.y ?? 0)
  await sleep(15000)
  const who = await nextToSomeone(p, true)
  say('next to', JSON.stringify(who))
  await sleep(15000)
  await shot(p, 'approach-bubble', 'Standing next to a talking pair: bubble + Join prompt (and any overheard caption)')
  await firstWord(p)
  await shot(p, 'word-card', 'Tapped an underlined word')
  await key(p, 'Escape', 3000)
  await key(p, 'f', 4000)
  await shot(p, 'furigana-on', 'Furigana on (F)')
  await key(p, 'f', 2000)
  await key(p, 't', 4000)
  await shot(p, 'english-on', 'English on (T)')
  await key(p, 't', 2000)

  // Talk: Space (desktop) or tap the Join prompt.
  if (phone) await clickText(p, 'Join the conversation', 3000) || (await clickText(p, 'Talk to', 3000))
  else await key(p, 'Space', 2000)
  await sleep(45000)
  await shot(p, 'chat-greeting', 'Chat opened: over-the-shoulder camera, greeting + stock replies')
  await clickText(p, 'このへんで', 30000)
  await shot(p, 'chat-reply', 'Picked a stock reply; their answer')
  await clickText(p, 'Type', 3000)
  await clickText(p, '🎤', 4000)
  await shot(p, 'chat-input', 'Typing / voice input area')
  await key(p, 'Escape', 30000)
  await shot(p, 'after-chat', 'Left the chat; camera back up')

  // 5. Windows from the hotbar.
  await p.keyboard.press('Escape')
  if (phone) await clickText(p, 'Map', 6000)
  else await key(p, 'm', 6000)
  await shot(p, 'big-map', 'Big map (M)')
  if (phone) await clickText(p, 'Map', 3000)
  else await key(p, 'm', 3000)
  if (phone) await clickText(p, 'Stamps', 5000)
  else await key(p, 'b', 5000)
  await shot(p, 'stamp-book', 'Stamp book (B)')
  await p.keyboard.press('Escape')
  await sleep(2000)
  if (phone) await clickText(p, 'IC card', 6000)
  else await key(p, 'c', 6000)
  await shot(p, 'ic-card-window', 'KAERU card window (C); no card API in this dev run')
  await p.keyboard.press('Escape')
  await sleep(2000)
  await clickText(p, 'AI', 5000)
  await shot(p, 'ai-settings', 'AI settings window (🤖)')
  await p.keyboard.press('Escape')
  await sleep(2000)
  if (!phone) {
    await key(p, 'h', 5000)
    await shot(p, 'controls-help', 'Controls window (H)')
    await p.keyboard.press('Escape')
    await sleep(2000)
  }
  // Credits button, bottom left
  await clickText(p, 'Credits', 5000)
  await shot(p, 'credits', 'Credits box open')
  await p.context().close()

  // 6. Returning player, night, no tips.
  p = await open('?play&time=21:30&weather=clear', { tipsSeen: true })
  await ready(p, 35000)
  await shot(p, 'street-night-returning', 'Night, returning player (tips already seen)')
  await p.context().close()

  // 7. Rain.
  p = await open('?play&time=16:00&weather=rain', { tipsSeen: true })
  await ready(p, 35000)
  await shot(p, 'street-rain', 'Rain, late afternoon')
  await p.context().close()

  // 8. Underground: concourse, platforms.
  for (const [q, name, note] of [
    ['?at=604,403.6,6.14&time=13:00', 'station-underground', 'Inside Roppongi station (exit corridor)'],
    ['?at=975,943,9.78&time=13:00', 'platform-hibiya', 'Hibiya line platform (eye-level camera, LED board)'],
    ['?at=1074,868,-1.2&time=13:00', 'platform-oedo', 'Oedo line platform'],
  ]) {
    p = await open(q, { tipsSeen: true })
    await ready(p, 40000)
    await shot(p, name, note)
    await p.context().close()
  }

  // 9. Ant 'n Bee bar, then its menu.
  p = await open('?at=1112.2,1039.1,11.73&time=21:00', { tipsSeen: true })
  await ready(p, 40000)
  await shot(p, 'bar-inside', "Inside Ant 'n Bee")
  await clickText(p, 'メニュー', 5000)
  await shot(p, 'bar-menu', 'Bar menu open')
  await p.context().close()
}

async function onboardingSet() {
  const p = await open('?time=13:00&weather=clear')
  await p.waitForFunction(() => document.body.innerText.includes('Start'), null, { timeout: 300000 }).catch(() => say('no title'))
  await sleep(30000)
  await shot(p, 'title', 'Title screen (new player)')
  await clickText(p, 'Start', 30000)
  await shot(p, 'creator-look', 'Character creator: look')
  await clickText(p, 'Next', 8000)
  await shot(p, 'creator-name', 'Character creator: name')
  await p
    .locator('input')
    .first()
    .fill('Henry')
    .catch(() => {})
  await sleep(4000)
  await shot(p, 'creator-name-filled', 'Name typed, katakana shown')
  await clickText(p, 'Start!', 40000)
  await shot(p, 'arrival', 'Arrival walk up from the station')
  await sleep(60000)
  await shot(p, 'arrival-later', 'Arrival, a minute later')
  await p.context().close()
}

try {
  if (set === 'onboarding') await onboardingSet()
  else await streetSet()
} catch (e) {
  say('FAILED', e.stack)
} finally {
  await browser.close()
  say('done', n, 'shots')
}
