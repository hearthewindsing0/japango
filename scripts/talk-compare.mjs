// A page to compare conversations before and after: the live scenes
// (public/talk/<area>.json) next to a preview written with
// `fetch-conversations.mjs --preview` and voiced with
// `voice-conversations.mjs --preview`. Each scene can be played the way the
// game plays it: the old one with even gaps, the new one with its pauses,
// cut-ins and aizuchi. Writes compare/index.html with the clips inside it,
// for the Conversations workflow to keep as a download.
//
// Usage: bun scripts/talk-compare.mjs [--out=compare]
import { existsSync } from 'node:fs'
import { mkdir, readFile, writeFile } from 'node:fs/promises'
import { AREA } from './area.mjs'

const OUT = process.argv.find((a) => a.startsWith('--out='))?.slice(6) || 'compare'
const read = async (f) => (existsSync(f) ? JSON.parse(await readFile(f, 'utf8')) : { conversations: [] })
const before = await read(`public/talk/${AREA.id}.json`)
const after = await read(`public/talk/${AREA.id}.preview.json`)
if (!after.conversations.length) throw new Error('No preview to compare: run fetch-conversations.mjs --preview first')

/** A clip inside the page itself, so the page works on its own, even
 *  opened straight from a download. */
async function bring(path) {
  if (!path || !existsSync(`public/${path}`)) return null
  return `data:audio/mpeg;base64,${(await readFile(`public/${path}`)).toString('base64')}`
}

const scenes = []
for (const a of after.conversations) {
  const b = before.conversations.find((c) => c.id === a.id)
  const side = async (conv) =>
    conv && {
      title: conv.title,
      speakers: conv.speakers.map((s) => `${s.name} (${s.about}; ${s.voice})`),
      lines: await Promise.all(
        conv.lines.map(async (l) => ({
          ...l,
          name: conv.speakers[l.s]?.name ?? l.s,
          audio: await bring(l.audio),
          backAudio: await bring(l.backAudio),
        })),
      ),
      qa: conv.qa,
      draft: conv.draft,
      note: conv.note,
    }
  scenes.push({ id: a.id, before: await side(b), after: await side(a) })
}

const esc = (s) => String(s ?? '').replace(/[&<>"]/g, (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;' })[c])
const marks = (l) =>
  [l.pause && l.pause !== 'normal' ? `pause ${l.pause}` : '', l.overlap ? 'cuts in' : '', l.tone ? l.tone : '', l.back ? `listener: ${l.back}` : '', l.say ? `read as ${l.say}` : '']
    .filter(Boolean)
    .map((m) => `<span class="mark">${esc(m)}</span>`)
    .join(' ')
const column = (side, label, id) =>
  side
    ? `<div class="col"><h3>${label} <button data-play="${id}:${label === 'Before' ? 'b' : 'a'}">▶ Play scene</button></h3>
<p class="who">${side.speakers.map(esc).join('<br>')}</p>
<ol start="0">${side.lines
        .map(
          (l, i) =>
            `<li${side.qa?.lines?.[i] != null && side.qa.lines[i] < 4 ? ' class="weak"' : ''}><b>${esc(l.name)}</b> ${esc(l.ja)} ${l.audio ? `<button data-clip="${id}:${label === 'Before' ? 'b' : 'a'}:${i}">▶</button>` : ''}<br><small>${esc(l.en)}</small> ${marks(l)}${side.qa?.lines?.[i] != null ? ` <span class="score">${side.qa.lines[i]}/5</span>` : ''}</li>`,
        )
        .join('')}</ol>
${side.qa ? `<p class="qa">Native-ear check after ${side.qa.rounds} rewrite(s): natural ${side.qa.natural}/5, distinct voices ${side.qa.distinct}/5, register ${side.qa.register}/5, story ${side.qa.story}/5. ${esc(side.qa.summary)}</p>` : ''}
${side.draft ? `<details><summary>First draft, before the critic</summary><ol start="0">${side.draft.map((l) => `<li>${esc(l.ja)} <small>${esc(l.en)}</small></li>`).join('')}</ol></details>` : ''}
</div>`
    : `<div class="col"><h3>${label}</h3><p>(no such scene before)</p></div>`

const html = `<!doctype html><html lang="en"><meta charset="utf-8"><meta name="viewport" content="width=device-width,initial-scale=1">
<title>Conversations before and after</title>
<style>
body{font:15px/1.5 system-ui,'Hiragino Sans','Noto Sans JP',sans-serif;margin:0 auto;max-width:1200px;padding:16px;color:#222}
h2{margin-top:2em;border-bottom:1px solid #ddd}.row{display:flex;gap:24px;flex-wrap:wrap}.col{flex:1 1 420px}
li{margin:.4em 0}li.weak{background:#fff4e5}small{color:#666}.mark{font-size:12px;background:#eef;border-radius:4px;padding:0 4px;margin-left:2px}
.score{font-size:12px;color:#080}.who{font-size:13px;color:#555}.qa{font-size:13px;background:#f5f5f5;padding:8px;border-radius:6px}
button{cursor:pointer;border:1px solid #ccc;background:#fff;border-radius:6px;padding:0 6px}
</style>
<h1>Conversations: before and after</h1>
<p>Before: the scenes in the game now. After: written by ${esc(after.attribution?.replace('Conversations written by ', '') ?? 'Claude')} with real-speech examples, style sheets and a native-ear critic, then voiced with each person's delivery, tone, fillers and aizuchi. ▶ Play scene plays it with the game's timing.</p>
${scenes.map((s) => `<h2>${esc(s.after.title)} <small>(${esc(s.id)})</small></h2><div class="row">${column(s.before, 'Before', s.id)}${column(s.after, 'After', s.id)}</div>`).join('\n')}
<script>
const scenes = ${JSON.stringify(Object.fromEntries(scenes.map((s) => [s.id, { b: s.before?.lines ?? [], a: s.after.lines }])))}
const PAUSE = { none: 0.08, short: 0.25, normal: 0.5, long: 1.2 }
let ctx, stopAll = () => {}
const load = async (p) => ctx.decodeAudioData(await (await fetch(p)).arrayBuffer())
async function playScene(lines, timed) {
  stopAll()
  ctx ??= new AudioContext()
  const room = ctx.createConvolver()
  const len = ctx.sampleRate * 0.6, ir = ctx.createBuffer(2, len, ctx.sampleRate)
  for (let c = 0; c < 2; c++) { const d = ir.getChannelData(c); let lp = 0; for (let i = 0; i < len; i++) { lp += (Math.random() * 2 - 1 - lp) * 0.25; d[i] = lp * 0.35 * Math.exp(-i / (ctx.sampleRate * 0.12)) } }
  room.buffer = ir
  const wet = ctx.createGain(); wet.gain.value = timed ? 0.16 : 0; room.connect(wet).connect(ctx.destination)
  const bufs = await Promise.all(lines.map(async (l) => [l.audio && (await load(l.audio)), l.backAudio && (await load(l.backAudio))]))
  const srcs = []
  let t = ctx.currentTime + 0.2
  lines.forEach((l, i) => {
    const [buf, back] = bufs[i]
    if (!buf) return
    if (i) t += timed ? (l.overlap ? -0.35 : PAUSE[l.pause ?? 'normal']) : 0.6
    const s = ctx.createBufferSource(); s.buffer = buf
    const pan = ctx.createStereoPanner(); pan.pan.value = timed ? (l.s ? 0.35 : -0.35) : 0
    s.connect(pan); pan.connect(ctx.destination); pan.connect(room); s.start(t); srcs.push(s)
    if (timed && back && buf.duration > 1.2) {
      const bs = ctx.createBufferSource(); bs.buffer = back
      const g = ctx.createGain(); g.gain.value = 0.75
      const bp = ctx.createStereoPanner(); bp.pan.value = l.s ? -0.35 : 0.35
      bs.connect(g).connect(bp); bp.connect(ctx.destination); bp.connect(room)
      bs.start(t + Math.max(0.3, Math.min(buf.duration * 0.5, buf.duration - back.duration - 0.2))); srcs.push(bs)
    }
    t += buf.duration
  })
  stopAll = () => srcs.forEach((s) => { try { s.stop() } catch {} })
}
document.addEventListener('click', async (e) => {
  const b = e.target.closest('button'); if (!b) return
  if (b.dataset.clip) { const [id, side, i] = b.dataset.clip.split(':'); stopAll(); new Audio(scenes[id][side][i].audio).play() }
  if (b.dataset.play) { const [id, side] = b.dataset.play.split(':'); playScene(scenes[id][side], side === 'a') }
})
</script>
`
await mkdir(OUT, { recursive: true })
await writeFile(`${OUT}/index.html`, html)
console.log(`Wrote ${OUT}/index.html (${scenes.length} scenes)`)
