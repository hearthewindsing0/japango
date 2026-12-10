import { useFrame } from '@react-three/fiber'
import { useEffect, useMemo, useRef, useState } from 'react'
import * as THREE from 'three'
import { UMBRELLAS, crowdAttributes, crowdDepthMaterial, crowdGeometry, crowdMaterial, packColor, type Look } from './character'
import { KIND_NAMES, lookOf, mixAt, mostOf, placeOf, type CrowdKind, type StreetTime } from './crowd-mix'
import { lifeLive, streetLive } from './life'
import { inReach } from './lod'
import { tileGroundAt, type MapTile } from './map'
import { passerby } from './passersby'
import { MODELED_RANGE, people } from './people3d/mode'
import { LOW_POWER, QUALITY } from './quality'
import { Person, type PersonState } from './Talkers'
import type { PeopleFlow } from './people-flow'

// Passers-by walking the sidewalks and footpaths. Who is out and how many
// follows the hour, the day of the week and the place (crowd-mix.ts): office
// workers at rush hour and lunch, school kids, shoppers and sightseers in
// the afternoon, the night crowd and the people who work it after dark, the
// first-train stragglers and joggers at dawn. Fewer in the rain, and those
// out carry umbrellas.

// Most walkers a tile can hold (a busy 256 m square in Roppongi), and the
// meters of busy sidewalk per walker on a full street. Phones keep the
// lighter count; desktops fill the street up (QUALITY.crowd, quality.ts).
const MAX = Math.round(400 * QUALITY.crowd)
const PER_WALKER = 25 / QUALITY.crowd
/** Crowd build detail (character.ts) near the player and past NEAR_DETAIL
 *  meters: the simple chibi at its fewest faces far off, where a person
 *  is a few pixels tall. */
const DETAIL = [0.34, 0]
const NEAR_DETAIL = 45
/** Most passers-by drawn as modeled people at once (the nearest ones);
 *  the rest are the simple chibi build. Fewer on phones. */
const MODELED_WALKERS = LOW_POWER ? 10 : 24

interface Walker {
  line: number[] // flat x, y points
  len: number[] // cumulative lengths
  d: number // distance along
  /** The stretch of the line they walk: this tile's part, a little past. */
  lo: number
  hi: number
  dir: 1 | -1
  speed: number
  side: number // lateral offset
  phase: number // walk cycle
  look: Look
  female: boolean
  /** What kind of person (crowd-mix.ts), and their place in the queue of
   *  that kind: the first ones are out first as the street fills. */
  kind: CrowdKind
  rank: number
  umbrella: string
  /** Stable id, so the same walker is the same person (passersby.ts). */
  id: string
  seed: number
  // Where they are now, for walking up to them (life.ts useApproachable).
  x: number
  y: number
  facing: number
  on: boolean
}

/** How far past the tile's edge a walker goes before turning back, out of
 *  sight (each tile only draws its own ground). */
const OFF_TILE = 12
/** Sample step along a line, meters, for spanOnTile. */
const SPAN_STEP = 4

/** Where a walk line is on the tile: meters on it (for its share of the
 *  tile's people) and the stretch from its first to last point on it. */
function spanOnTile(l: { line: number[]; len: number[] }, tile: MapTile) {
  let on = 0
  let lo = Infinity
  let hi = -Infinity
  for (let s = 1; s < l.len.length; s++) {
    const a = (s - 1) * 2
    const segLen = l.len[s] - l.len[s - 1]
    const n = Math.max(1, Math.ceil(segLen / SPAN_STEP))
    for (let k = 0; k < n; k++) {
      const f = (k + 0.5) / n
      const x = l.line[a] + (l.line[a + 2] - l.line[a]) * f
      const y = l.line[a + 1] + (l.line[a + 3] - l.line[a + 1]) * f
      if (x < tile.x0 || x >= tile.x1 || y < tile.y0 || y >= tile.y1) continue
      const d = l.len[s - 1] + segLen * f
      on += segLen / n
      lo = Math.min(lo, d - segLen / n / 2)
      hi = Math.max(hi, d + segLen / n / 2)
    }
  }
  return on > 0 ? { on, lo: Math.max(0, lo), hi: Math.min(l.len[l.len.length - 1], hi) } : { on: 0, lo: 0, hi: 0 }
}

/** Walkable lines: footpaths, plus a line down each sidewalk. */
function walkLines(map: MapTile) {
  // Sidewalks of the big streets are busiest.
  const lines: { p: number[]; busy: number }[] = []
  for (const p of map.paths) if (p.t !== 'crossing' && p.t !== 'steps') lines.push({ p: p.p, busy: p.t === 'pedestrian' ? 2 : 1 })
  for (const r of map.roads) {
    if (r.s <= 0 || r.b) continue
    const off = r.w / 2 + r.s / 2
    for (const sgn of [1, -1]) {
      const out: number[] = []
      for (let i = 0; i < r.p.length; i += 2) {
        const j = Math.min(i, r.p.length - 4)
        const dx = r.p[j + 2] - r.p[j]
        const dy = r.p[j + 3] - r.p[j + 1]
        const l = Math.hypot(dx, dy) || 1
        out.push(r.p[i] - (dy / l) * off * sgn, r.p[i + 1] + (dx / l) * off * sgn)
      }
      lines.push({ p: out, busy: r.t.startsWith('trunk') || r.t.startsWith('primary') ? 4 : 2 })
    }
  }
  return keepOffBigRoads(lines, map)
    .map(({ p: line, busy }) => {
      const len = [0]
      for (let i = 2; i < line.length; i += 2) len.push(len[len.length - 1] + Math.hypot(line[i] - line[i - 2], line[i + 1] - line[i - 1]))
      return { line, len, busy }
    })
    .filter((l) => l.len[l.len.length - 1] > 15)
}

// Roads nobody walks along or across except at a zebra (as
// scripts/life/walk.mjs). Crowd walkers never cross: they turn back.
const BIG_ROADS = /^(motorway|trunk|primary|secondary|tertiary)/
const CELL = 16

/** Cut each line where it runs inside a big road: a pavement line carries
 *  straight on across a junction, and OSM draws some footpaths a little
 *  inside the road, which put walkers in the middle of the traffic. */
function keepOffBigRoads(lines: { p: number[]; busy: number }[], map: MapTile) {
  // The big roads' segments, bucketed on a coarse grid.
  const buckets = new Map<string, number[][]>()
  for (const r of map.roads) {
    if (r.b || !BIG_ROADS.test(r.t)) continue
    const half = r.w / 2 + 0.3
    for (let i = 0; i + 3 < r.p.length; i += 2) {
      const seg = [r.p[i], r.p[i + 1], r.p[i + 2], r.p[i + 3], half]
      for (let gx = Math.floor((Math.min(seg[0], seg[2]) - half) / CELL); gx <= Math.floor((Math.max(seg[0], seg[2]) + half) / CELL); gx++)
        for (let gy = Math.floor((Math.min(seg[1], seg[3]) - half) / CELL); gy <= Math.floor((Math.max(seg[1], seg[3]) + half) / CELL); gy++) {
          const k = `${gx},${gy}`
          const list = buckets.get(k) ?? []
          list.push(seg)
          buckets.set(k, list)
        }
    }
  }
  const inRoad = (x: number, y: number) => {
    for (const [ax, ay, bx, by, half] of buckets.get(`${Math.floor(x / CELL)},${Math.floor(y / CELL)}`) ?? []) {
      const dx = bx - ax
      const dy = by - ay
      const t = Math.max(0, Math.min(1, ((x - ax) * dx + (y - ay) * dy) / (dx * dx + dy * dy || 1)))
      if (Math.hypot(ax + dx * t - x, ay + dy * t - y) < half) return true
    }
    return false
  }
  const out: { p: number[]; busy: number }[] = []
  for (const { p, busy } of lines) {
    let run: number[] = []
    const flush = () => {
      if (run.length >= 4) out.push({ p: run, busy })
      run = []
    }
    for (let i = 0; i + 3 < p.length; i += 2) {
      const dx = p[i + 2] - p[i]
      const dy = p[i + 3] - p[i + 1]
      const n = Math.max(1, Math.ceil(Math.hypot(dx, dy)))
      for (let k = i === 0 ? 0 : 1; k <= n; k++) {
        const x = p[i] + (dx * k) / n
        const y = p[i + 1] + (dy * k) / n
        if (inRoad(x, y)) flush()
        else if (k === 0 || k === n || !run.length) run.push(x, y)
        else {
          // Keep only the corners and the ends of a run, not every meter.
          const L = run.length
          if (L >= 4 && Math.abs((run[L - 2] - run[L - 4]) * (y - run[L - 1]) - (run[L - 1] - run[L - 3]) * (x - run[L - 2])) < 1e-6) {
            run[L - 2] = x
            run[L - 1] = y
          } else run.push(x, y)
        }
      }
    }
    flush()
  }
  return out
}

export function Crowd({ tile, clip, flow, when, rain }: { tile: MapTile; clip: THREE.Plane[]; flow?: PeopleFlow; when: StreetTime; rain: number }) {
  const lines = useMemo(() => walkLines(tile), [tile])
  const { walkers, full } = useMemo(() => {
    // Seeded so the same people appear each visit.
    let seed = 12345 + tile.col * 7919 + tile.row * 104729
    const rand = () => ((seed = (Math.imul(seed, 1664525) + 1013904223) >>> 0) / 4294967296)
    // Longer lines get more people. Only the part of a line on this tile
    // counts (lines are shared with the neighbors), and this tile's walkers
    // keep to that part: the rest is clipped out of sight, so people put
    // there would never be seen.
    const spans = lines.map((l) => spanOnTile(l, tile))
    const weights = lines.map((l, i) => spans[i].on * l.busy)
    const total = weights.reduce((a, w) => a + w, 0)
    const out: Walker[] = []
    // A full street: about one walker per PER_WALKER m of busy sidewalk. Each kind
    // of person gets as many as can ever be out at once (a Saturday night's
    // drinkers, a weekday's 8:30 office crowd), so the tile keeps more people
    // than are ever out together; most are at home at any hour.
    const full = Math.min(MAX, Math.round(total / PER_WALKER))
    const kinds: CrowdKind[] = []
    if (total > 0) for (const k of KIND_NAMES) for (let j = 0; j < Math.ceil(full * mostOf(k)); j++) kinds.push(k)
    const ranks = new Map<CrowdKind, number>()
    for (let i = 0; i < kinds.length; i++) {
      const kind = kinds[i]
      const rank = ranks.get(kind) ?? 0
      ranks.set(kind, rank + 1)
      let pick = rand() * total
      let li = 0
      for (; li < lines.length - 1; li++) {
        const l = weights[li]
        if (pick <= l) break
        pick -= l
      }
      const l = lines[li]
      const who = lookOf(kind, rand)
      out.push({
        line: l.line,
        len: l.len,
        d: spans[li].lo + rand() * (spans[li].hi - spans[li].lo),
        lo: Math.max(0, spans[li].lo - OFF_TILE),
        hi: Math.min(l.len[l.len.length - 1], spans[li].hi + OFF_TILE),
        dir: rand() < 0.5 ? 1 : -1,
        speed: who.speed,
        side: (rand() - 0.5) * 1.2,
        phase: rand() * Math.PI * 2,
        look: who.look,
        female: who.female,
        kind,
        rank,
        umbrella: UMBRELLAS[Math.floor(rand() * UMBRELLAS.length)],
        // The kind is in the id, so the same id is always the same person.
        id: `crowd:${tile.col}:${tile.row}:${kind}:${rank}`,
        seed: Math.floor(rand() * 4294967296),
        x: 0,
        y: 0,
        facing: 0,
        on: false,
      })
    }
    return { walkers: out, full }
  }, [lines, tile])

  const hourNow = useRef(when.hour)
  useEffect(() => {
    hourNow.current = when.hour
  }, [when.hour])
  // Shared with useApproachable: everyone on this tile is someone you can
  // walk up to and talk to.
  useEffect(() => {
    const key = `crowd:${tile.col}:${tile.row}`
    streetLive.set(key, () => {
      // Only those near the player: the rest are too far to talk to.
      const f = lifeLive.player
      const out = []
      // Walk lines run on into the next tile, but each tile only draws its
      // own ground (clipped at the edges): past it, they're out of sight.
      const seen = (w: Walker) => w.x >= tile.x0 && w.x < tile.x1 && w.y >= tile.y0 && w.y < tile.y1
      for (const w of walkers) if (w.on && seen(w) && Math.abs(w.x - f.x) < 8 && Math.abs(w.y - f.y) < 8) out.push({ id: w.id, x: w.x, y: w.y, walking: true, person: () => passerby(w.id, w.seed, w.look, w.female, undefined, undefined, { kind: w.kind, hour: hourNow.current }) })
      return out
    })
    return () => {
      streetLive.delete(key)
    }
  }, [walkers, tile])

  // Who's out now: how many of each kind, for this place and time.
  const place = useMemo(() => placeOf(flow, (tile.x0 + tile.x1) / 2, (tile.y0 + tile.y1) / 2, when.month), [flow, tile, when.month])
  const mix = mixAt(place, when, rain)
  const outOf = {} as Record<CrowdKind, number>
  for (const k of KIND_NAMES) outOf[k] = Math.round(full * mix.out[k])
  const wet = rain > 0

  // Everyone on the tile is one instanced mesh (see character.ts): the same
  // build as the player, in each walker's own clothes.
  const mat = useMemo(() => crowdMaterial(clip), [clip])
  const depthMat = useMemo(() => crowdDepthMaterial(clip), [clip])
  useEffect(
    () => () => {
      mat.dispose()
      depthMat.dispose()
    },
    [mat, depthMat],
  )
  // Each tile's crowd has its own copies of the body geometry, carrying its
  // people's colors and poses: one bevel step on the rounded boxes for those
  // near the player, plain boxes (a sixth of the triangles) past NEAR_DETAIL.
  // Which walker each drawn slot holds: only walkers within reach of the
  // player (lod.ts) are drawn, packed to the front of the instance buffers,
  // so their colors follow them into whatever slot they get.
  const bands = useMemo(
    () =>
      DETAIL.map((detail) => {
        const geo = crowdGeometry(detail)
        const attrs = crowdAttributes(Math.max(1, walkers.length))
        geo.setAttribute('iColorsA', attrs.iColorsA)
        geo.setAttribute('iColorsB', attrs.iColorsB)
        geo.setAttribute('iPose', attrs.iPose)
        return { geo, attrs, slotOf: new Int32Array(Math.max(1, walkers.length)).fill(-1), count: 0, recolor: false }
      }),
    [walkers],
  )
  useEffect(() => () => bands.forEach((b) => b.geo.dispose()), [bands])
  const meshes = useRef<(THREE.InstancedMesh | null)[]>([])

  const m = useMemo(() => new THREE.Matrix4(), [])
  const q = useMemo(() => new THREE.Quaternion(), [])
  const up = useMemo(() => new THREE.Vector3(0, 1, 0), [])
  const p = useMemo(() => new THREE.Vector3(), [])
  const scale = useMemo(() => new THREE.Vector3(), [])

  const [standIns, setStandIns] = useState<Walker[]>([])
  const standKey = useRef('')
  const standSet = useRef(new Set<string>())

  useFrame((_, dtRaw) => {
    const dt = Math.min(dtRaw, 0.05)
    // Modeled people preview: the nearest passers-by (and anyone you stop
    // to talk to) are drawn as modeled people instead of instances.
    const modeled = people.mode === 'modeled'
    const talking: Walker[] = []
    const close: [number, Walker][] = []
    const pl = lifeLive.player
    const shown = standSet.current
    for (const b of bands) b.count = 0
    const draw = (i: number, w: Walker, swing: number) => {
      // Near the player: the rounded build; further off: plain boxes.
      const b = bands[(w.x - pl.x) ** 2 + (w.y - pl.y) ** 2 < NEAR_DETAIL ** 2 ? 0 : 1]
      const k = b.count++
      meshes.current[b === bands[0] ? 0 : 1]?.setMatrixAt(k, m)
      b.attrs.iPose.setXYZW(k, swing, w.look.backpack ? 1 : 0, w.look.longHair ? 1 : 0, wet ? 1 : 0)
      if (b.slotOf[k] !== i) {
        b.slotOf[k] = i
        b.attrs.iColorsA.setXYZ(k, packColor(w.look.pants), packColor(w.look.shirt), packColor(w.look.skin))
        b.attrs.iColorsB.setXYZ(k, packColor(w.look.hair), packColor(w.look.bag), packColor(w.umbrella))
        b.recolor = true
      }
    }
    for (let i = 0; i < walkers.length; i++) {
      const w = walkers[i]
      // Out now, or at home. Someone talking to you stays till you're done.
      w.on = w.rank < outOf[w.kind] || lifeLive.paused.has(w.id)
      if (!w.on) continue
      // Stopped to talk to the player: stand still and face them.
      if (lifeLive.paused.has(w.id)) {
        if (modeled) talking.push(w)
        const f = lifeLive.player
        let df = Math.atan2(f.x - w.x, f.y - w.y) - w.facing
        df = Math.atan2(Math.sin(df), Math.cos(df))
        w.facing += df * Math.min(1, dt * 6)
        p.set(w.x, tileGroundAt(tile, w.x, w.y), w.y)
        q.setFromAxisAngle(up, w.facing)
        // A modeled person stands in for them while you talk (below).
        scale.setScalar(people.mode === 'modeled' ? 0 : w.look.height)
        m.compose(p, q, scale)
        draw(i, w, 0)
        continue
      }
      // Back and forth along their stretch; the turns past the tile's edge
      // are out of sight.
      w.d += w.speed * w.dir * dt
      if (w.d > w.hi) {
        w.d = w.hi
        w.dir = -1
      } else if (w.d < w.lo) {
        w.d = w.lo
        w.dir = 1
      }
      // Find the segment.
      let s = 1
      while (s < w.len.length - 1 && w.len[s] < w.d) s++
      const a = (s - 1) * 2
      const segLen = w.len[s] - w.len[s - 1] || 1
      const f = (w.d - w.len[s - 1]) / segLen
      const dx = (w.line[a + 2] - w.line[a]) / segLen
      const dy = (w.line[a + 3] - w.line[a + 1]) / segLen
      const x = w.line[a] + dx * segLen * f - dy * w.side
      const y = w.line[a + 1] + dy * segLen * f + dx * w.side
      // Walk cycle, like the player's: about one stride a second.
      w.phase += dt * w.speed * 4
      w.x = x
      w.y = y
      w.facing = Math.atan2(dx * w.dir, dy * w.dir)
      // Out of reach: keep walking, but don't draw them.
      if (!inReach(x, y)) continue
      if (modeled) {
        const d = Math.hypot(x - pl.x, y - pl.y)
        // A little slack for those already modeled, so they don't flicker.
        if (d < MODELED_RANGE + (shown.has(w.id) ? 3 : 0)) close.push([d, w])
        if (shown.has(w.id)) continue
      }
      const swing = Math.sin(w.phase) * 0.45
      const bob = Math.abs(Math.cos(w.phase)) * 0.04
      p.set(x, tileGroundAt(tile, x, y) + bob, y)
      q.setFromAxisAngle(up, w.facing)
      scale.setScalar(w.look.height)
      m.compose(p, q, scale)
      draw(i, w, swing)
    }
    bands.forEach((b, j) => {
      const mesh = meshes.current[j]
      if (mesh) {
        mesh.count = b.count
        mesh.instanceMatrix.needsUpdate = true
      }
      b.attrs.iPose.needsUpdate = true
      if (b.recolor) {
        b.attrs.iColorsA.needsUpdate = true
        b.attrs.iColorsB.needsUpdate = true
        b.recolor = false
      }
    })
    close.sort((a, b) => a[0] - b[0])
    const next = [...talking, ...close.slice(0, MODELED_WALKERS).map(([, w]) => w)]
    const key = next.map((w) => w.id).join()
    if (key !== standKey.current) {
      standKey.current = key
      standSet.current = new Set(next.map((w) => w.id))
      setStandIns(next)
    }
  })

  return (
    <>
      {bands.map((b, j) => (
        <instancedMesh
          key={j}
          ref={(el) => {
            meshes.current[j] = el
          }}
          args={[b.geo, mat, Math.max(1, walkers.length)]}
          customDepthMaterial={depthMat}
          frustumCulled={false}
          castShadow
        />
      ))}
      {standIns.map((w) => (
        <StandIn key={w.id} w={w} tile={tile} />
      ))}
    </>
  )
}

/** A passer-by near you, or one you stopped to talk to, as a modeled
 *  person (people3d/). */
function StandIn({ w, tile }: { w: Walker; tile: MapTile }) {
  const g = useRef<THREE.Group>(null)
  // Same person (and voice) as passersby.ts makes them.
  const female = w.female
  useFrame(() => {
    g.current?.position.set(w.x, tileGroundAt(tile, w.x, w.y), w.y)
    if (g.current) g.current.rotation.y = w.facing
  })
  const state = (): PersonState => {
    if (!lifeLive.paused.has(w.id)) return 'walk'
    const sp = lifeLive.speaking
    return sp?.outing === 'player' && sp.person === w.id ? 'speak' : 'listen'
  }
  return (
    <group ref={g}>
      <Person look={w.look} phase={0} rain={false} state={state} id={w.id} female={female} />
    </group>
  )
}
