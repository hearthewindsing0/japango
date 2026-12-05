// The small things that make an ordinary Tokyo block look lived in, added
// to every map building that isn't a hand-made landmark: balconies with
// air-con units and washing hung out on apartment blocks, stacks of tenant
// signs (袖看板) on narrow tenant buildings, wall-hung air-con units and
// drain pipes, shop awnings, vending machines by the door, and on the roofs
// stair housings (塔屋), water tanks, rows of condensers, railings, the odd
// roof garden and billboards facing the big roads.
//
// Everything is built per tile into two meshes: plain painted parts
// (vertex colors, some glowing at night) and sign faces drawn from one
// shared texture (FacadeAtlas in Facades.tsx). What goes where is seeded by
// the building, so a building that crosses a tile edge looks the same in
// both tiles.
import * as THREE from 'three'
import { RoundedBoxGeometry } from 'three/examples/jsm/geometries/RoundedBoxGeometry.js'
import { buildingHash, buildingKind, footprintArea, seeded, type BuildingKind } from './buildingKind'
import { buildingBase, type HeightFn } from './geometry'
import type { MapTile } from './map'
import { T } from './tiles'

type Pt = [number, number]
/** Ground type at a map point. */
export type CellFn = (x: number, y: number) => number

/** Sign texture layout: vertical tenant signs on top, billboards below. */
export const ATLAS = { size: 1024, tenant: { w: 64, h: 256, cols: 16, n: 32 }, board: { w: 256, h: 128, cols: 4, n: 16, y: 512 } }

/** Kinds of building that hand-made landmarks replace: no extras on those. */
const LANDMARK = /^(ALMOND|ママン|六本木ヒルズ森タワー|ドン・キホーテ|国立新美術館|ミッドタウンタワー)/

const LIVELY = new Set(['food', 'bar', 'cafe', 'konbini'])
const STREET = new Set<number>([T.ROAD, T.SIDEWALK, T.FOOTWAY, T.CROSSING])
const SOLID = new Set<number>([T.BUILDING, T.VOID, T.WATER])

const UP = new THREE.Vector3(0, 1, 0)

export type PartShape = 'box' | 'rbox' | 'cyl' | 'gem'
export const PART_SHAPES: PartShape[] = ['box', 'rbox', 'cyl', 'gem']

// One shared geometry per part shape, used by every tile's instanced meshes
// (never disposed).
let templates: Record<PartShape, THREE.BufferGeometry> | null = null
export function tpl() {
  templates ??= {
    box: new THREE.BoxGeometry(1, 1, 1),
    rbox: new RoundedBoxGeometry(1, 1, 1, 1, 0.12),
    cyl: new THREE.CylinderGeometry(0.5, 0.5, 1, 14),
    gem: new THREE.IcosahedronGeometry(0.5, 0),
  }
  return templates
}

const c = (hex: string) => new THREE.Color(hex)
const pick = <X>(r: () => number, xs: X[]) => xs[Math.floor(r() * xs.length) % xs.length]

const COL = {
  slab: c('#ebe6de'),
  rails: ['#f6f3ec', '#cfdbe2', '#a2b6c4', '#8f7f70', '#e9e1d2'].map(c),
  divider: c('#dcd6cc'),
  ac: c('#eeede6'),
  acDark: c('#6a6e74'),
  bracket: c('#8a8c90'),
  pipe: ['#d9d3c6', '#b9bcc0', '#cdbfa8'].map(c),
  cloth: ['#f2c14e', '#7ec4cf', '#f28b82', '#ffffff', '#a7d8a0', '#c3a6e0', '#f5f0e6'].map(c),
  pot: c('#b0714b'),
  leaf: ['#6cb257', '#7cc062', '#5ea64f', '#8bc96a'].map(c),
  frame: c('#4b4e57'),
  awnings: ['#d9534f', '#3f7fbf', '#2e8b57', '#e0a030', '#8b4a6b', '#4a5260', '#c0603a'].map(c),
  awningStripe: c('#f6f1e7'),
  vending: ['#f2f2ef', '#d8343c', '#2e6cc7', '#3a9a5b', '#f2f2ef', '#e9842c', '#34363c'].map(c),
  display: c('#eef6ff'),
  slot: c('#3a3c42'),
  drinks: ['#e8463c', '#f2b632', '#3a7bd5', '#46a35a', '#8c5a3c', '#f3f0e8'].map(c),
  bin: c('#3d6db5'),
  penthouse: ['#efe9df', '#e3e6ea', '#eadfd2', '#dfe5dc', '#ece2e6'].map(c),
  door: c('#7d8794'),
  tankPanel: c('#d6e4ea'),
  tankBand: c('#b4c6ce'),
  tankRound: c('#ece6d6'),
  steel: c('#8e9399'),
  condenser: c('#e4e5e1'),
  roofRail: c('#f4f2ec'),
  planter: c('#a87a57'),
  pad: c('#6d7078'),
  padRing: c('#f0c64a'),
  padMark: c('#f7f3ea'),
}

/** One tile's parts of one shape: a matrix, a color and a night glow each. */
export interface PartInstances {
  count: number
  matrices: Float32Array
  colors: Float32Array
  glow: Float32Array
  /** Covers every part, for frustum culling. */
  bounds: THREE.Sphere
}

/** Collects parts as instances of the shared shapes (one InstancedMesh per
 *  shape per tile), instead of copying every vertex: a rounded box is 64
 *  bytes of matrix rather than ~13 KB of vertices. */
class Writer {
  private shapes = new Map<THREE.BufferGeometry, PartShape>()
  private m: Record<PartShape, number[]> = { box: [], rbox: [], cyl: [], gem: [] }
  private col: Record<PartShape, number[]> = { box: [], rbox: [], cyl: [], gem: [] }
  private glw: Record<PartShape, number[]> = { box: [], rbox: [], cyl: [], gem: [] }
  private box = new THREE.Box3()
  private v = new THREE.Vector3()
  constructor() {
    const t = tpl()
    for (const k of PART_SHAPES) this.shapes.set(t[k], k)
  }
  add(g: THREE.BufferGeometry, m: THREE.Matrix4, color: THREE.Color, glow = 0) {
    const k = this.shapes.get(g)
    if (!k) throw new Error('facade part must use a tpl() shape')
    for (const e of m.elements) this.m[k].push(e)
    this.col[k].push(color.r, color.g, color.b)
    this.glw[k].push(glow)
    this.box.expandByPoint(this.v.setFromMatrixPosition(m))
  }
  instances(): Record<PartShape, PartInstances> {
    const bounds = this.box.isEmpty() ? new THREE.Sphere() : this.box.getBoundingSphere(new THREE.Sphere())
    // Parts stick out a few meters from their centers (billboards, H pads).
    bounds.radius += 6
    const out = {} as Record<PartShape, PartInstances>
    for (const k of PART_SHAPES)
      out[k] = {
        count: this.glw[k].length,
        matrices: Float32Array.from(this.m[k]),
        colors: Float32Array.from(this.col[k]),
        glow: Float32Array.from(this.glw[k]),
        bounds,
      }
    return out
  }
}

/** Sign faces: textured quads. */
class SignWriter {
  pos: number[] = []
  nor: number[] = []
  uv: number[] = []
  quad(center: THREE.Vector3, normal: THREE.Vector3, w: number, h: number, r: [number, number, number, number]) {
    const right = new THREE.Vector3()
      .crossVectors(UP, normal)
      .normalize()
      .multiplyScalar(w / 2)
    const top = UP.clone().multiplyScalar(h / 2)
    const BL = center.clone().sub(right).sub(top)
    const BR = center.clone().add(right).sub(top)
    const TR = center.clone().add(right).add(top)
    const TL = center.clone().sub(right).add(top)
    const [u0, v0, u1, v1] = r
    for (const [p, u, v] of [
      [BL, u0, v0],
      [BR, u1, v0],
      [TR, u1, v1],
      [BL, u0, v0],
      [TR, u1, v1],
      [TL, u0, v1],
    ] as const) {
      this.pos.push(p.x, p.y, p.z)
      this.nor.push(normal.x, normal.y, normal.z)
      this.uv.push(u, v)
    }
  }
  geometry() {
    const g = new THREE.BufferGeometry()
    g.setAttribute('position', new THREE.Float32BufferAttribute(this.pos, 3))
    g.setAttribute('normal', new THREE.Float32BufferAttribute(this.nor, 3))
    g.setAttribute('uv', new THREE.Float32BufferAttribute(this.uv, 2))
    g.computeBoundingSphere()
    return g
  }
}

const S = ATLAS.size
const tenantCell = (i: number): [number, number, number, number] => {
  const { w, h, cols } = ATLAS.tenant
  const x = (i % cols) * w
  const y = Math.floor(i / cols) * h
  return [(x + 1) / S, 1 - (y + h - 1) / S, (x + w - 1) / S, 1 - (y + 1) / S]
}
const boardCell = (i: number): [number, number, number, number] => {
  const { w, h, cols, y: y0 } = ATLAS.board
  const x = (i % cols) * w
  const y = y0 + Math.floor(i / cols) * h
  return [(x + 1) / S, 1 - (y + h - 1) / S, (x + w - 1) / S, 1 - (y + 1) / S]
}

/** A local frame: x along a wall, y up, z out of it (or any heading). */
interface Frame {
  m: THREE.Matrix4
  t: THREE.Vector3
  n: THREE.Vector3
  o: THREE.Vector3
}
function frame(ox: number, oz: number, t: THREE.Vector3, n: THREE.Vector3): Frame {
  const m = new THREE.Matrix4().makeBasis(t, UP, n)
  m.setPosition(ox, 0, oz)
  return { m, t, n, o: new THREE.Vector3(ox, 0, oz) }
}
const L = new THREE.Matrix4()
const R = new THREE.Matrix4()
const Sc = new THREE.Matrix4()
const M = new THREE.Matrix4()
/** World matrix for a part centered at (x, y, z) in the frame, sized
 *  (sx, sy, sz), tipped by `tilt` round the frame's x axis. y is world height. */
function at(f: Frame, x: number, y: number, z: number, sx: number, sy: number, sz: number, tilt = 0) {
  L.makeTranslation(x, y, z)
  if (tilt) L.multiply(R.makeRotationX(tilt))
  L.multiply(Sc.makeScale(sx, sy, sz))
  return M.multiplyMatrices(f.m, L)
}
/** Like `at`, for a disc (cylinder) facing out of the frame (+z). */
function disc(f: Frame, x: number, y: number, z: number, r: number, depth: number) {
  L.makeTranslation(x, y, z)
  L.multiply(R.makeRotationX(Math.PI / 2))
  L.multiply(Sc.makeScale(r * 2, depth, r * 2))
  return M.multiplyMatrices(f.m, L)
}
/** A point in the frame, in world coordinates. */
const pt = (f: Frame, x: number, y: number, z: number) => f.o.clone().addScaledVector(f.t, x).addScaledVector(f.n, z).setY(y)

function toRing(p: number[]) {
  const r: Pt[] = []
  for (let i = 0; i + 1 < p.length; i += 2) r.push([p[i], p[i + 1]])
  const a = r[0]
  const b = r[r.length - 1]
  if (r.length > 1 && a[0] === b[0] && a[1] === b[1]) r.pop()
  return r
}
function inside(r: Pt[], x: number, y: number) {
  let hit = false
  for (let i = 0, j = r.length - 1; i < r.length; j = i++) {
    const [xi, yi] = r[i]
    const [xj, yj] = r[j]
    if (yi > y !== yj > y && x < ((xj - xi) * (y - yi)) / (yj - yi) + xi) hit = !hit
  }
  return hit
}

interface Edge {
  f: Frame
  len: number
  /** The wall shader's u (distance round the outline) at the frame's
   *  origin, and which way it runs along the frame. */
  uStart: number
  dir: 1 | -1
  street: boolean
  /** Open ground just outside (not against a neighbor's wall). */
  open: boolean
  /** Open ground in front where a vending machine can stand. */
  front: boolean
}

/** First-come answers for which walls face a street, so a building split
 *  across two tiles is decided once (the neighbor may not be loaded). */
const edgeCache = new Map<number, { street: boolean; open: boolean; front: boolean }[]>()

function edgesOf(ring: Pt[], hash: number, cell: CellFn): Edge[] {
  const out: Edge[] = []
  const cached = edgeCache.get(hash)
  const fresh: { street: boolean; open: boolean; front: boolean }[] = []
  let u = 0
  for (let i = 0; i < ring.length; i++) {
    const [ax, az] = ring[i]
    const [bx, bz] = ring[(i + 1) % ring.length]
    const len = Math.hypot(bx - ax, bz - az)
    const u0 = u
    u += len
    if (len < 0.01) {
      fresh.push({ street: false, open: false, front: false })
      continue
    }
    const tx = (bx - ax) / len
    const tz = (bz - az) / len
    let n = new THREE.Vector3(tz, 0, -tx)
    const mx = (ax + bx) / 2
    const mz = (az + bz) / 2
    if (inside(ring, mx + n.x * 0.3, mz + n.z * 0.3)) n = n.negate()
    // Right-handed frame (t, up, n): t = up × n... flipped to suit n.
    const t = new THREE.Vector3(n.z, 0, -n.x)
    // The frame starts at whichever end t runs from.
    const fromA = t.x * (bx - ax) + t.z * (bz - az) > 0
    const [ox, oz] = fromA ? [ax, az] : [bx, bz]
    let info = cached?.[i]
    if (!info) {
      const at = (d: number, along = 0.5) => cell(ax + (bx - ax) * along + n.x * d, az + (bz - az) * along + n.z * d)
      const street = [2, 4.5].some((d) => [0.3, 0.5, 0.7].some((s) => STREET.has(at(d, s))))
      const open = [0.25, 0.5, 0.75].filter((s) => !SOLID.has(at(1.2, s))).length >= 2
      const front = !SOLID.has(at(1.2)) && !SOLID.has(at(0.8))
      info = { street, open, front }
    }
    fresh.push(info)
    // The wall shader's u runs from ring point i; keep that phase whichever
    // way the frame runs.
    out.push({ f: frame(ox, oz, t, n), len, uStart: fromA ? u0 : u0 + len, dir: fromA ? 1 : -1, ...info })
  }
  if (!cached) edgeCache.set(hash, fresh)
  return out
}

/** Positions along an edge where the wall shader's u is `offset` plus a
 *  whole number of `step`s: where its repeating windows line up. */
function beats(e: Edge, step: number, margin: number, offset = 0) {
  const out: number[] = []
  const raw = e.dir > 0 ? offset - e.uStart : e.uStart - offset
  const first = ((raw % step) + step) % step
  for (let s = first; s <= e.len - margin; s += step) if (s >= margin) out.push(s)
  return out
}

export interface FacadeGeometry {
  parts: Record<PartShape, PartInstances>
  signs: THREE.BufferGeometry
}

export function buildFacades(tile: MapTile, cell: CellFn, height: HeightFn): FacadeGeometry {
  const w = new Writer()
  const sw = new SignWriter()
  const landmarkPois = tile.pois.filter((p) => LANDMARK.test(p.name))
  const signsBy = new Map<number, { x: number; y: number }[]>()
  for (const s of tile.signs) signsBy.set(s.b, [...(signsBy.get(s.b) ?? []), s])

  tile.buildings.forEach((b, bi) => {
    const ring = toRing(b.p)
    if (ring.length < 3) return
    const area = footprintArea(b.p)
    if (area < 20) return
    if (landmarkPois.some((p) => inside(ring, p.x, p.y))) return
    const kind = buildingKind(b)
    const hash = buildingHash(b.p)
    const rand = seeded(hash)
    const base = buildingBase(b.p, height)
    const h = b.h
    const edges = edgesOf(ring, hash, cell)
    const shopSigns = signsBy.get(bi) ?? []
    const nearSign = (e: Edge, s: number, r: number) => shopSigns.some((g) => pt(e.f, s, 0, 0).distanceTo(new THREE.Vector3(g.x, 0, g.y)) < r)
    const streetEdges = edges.filter((e) => e.street && e.open && e.len >= 3).sort((a, b) => b.len - a.len)
    const openEdges = edges.filter((e) => e.open && e.len >= 2.4)
    const sideEdges = openEdges.filter((e) => !e.street)

    // Rows of floors above the shop floor: the y of each floor (where the
    // wall shader's window rows start), up to the cornice.
    const floors: number[] = []
    for (let y = 3.0; y + 1.6 <= h - 0.3; y += 3.2) floors.push(y)

    // --- Walls ---------------------------------------------------------
    if (kind === 'mansion') {
      const rail = pick(rand, COL.rails)
      const balc = [...openEdges].filter((e) => e.len >= 4.5).sort((a, b) => Number(b.street) * 20 + b.len - (Number(a.street) * 20 + a.len))
      for (const e of balc.slice(0, balc[1] && (balc[1].street || balc[1].len > 9) ? 2 : 1)) balconies(w, e, floors, base, rail, rand)
      for (const e of sideEdges.filter((e) => !balc.slice(0, 2).includes(e))) wallUnits(w, e, floors, base, 3.6, 0.35, rand)
    } else if (kind === 'zakkyo' || kind === 'plain' || kind === 'low') {
      const step = kind === 'zakkyo' ? 2.0 : 2.4
      for (const e of sideEdges) wallUnits(w, e, kind === 'low' ? [] : floors, base, step, kind === 'zakkyo' ? 0.55 : 0.4, rand)
      if (kind === 'low') for (const e of sideEdges.slice(0, 2)) groundUnits(w, e, base, height, rand)
    } else if (kind === 'office') {
      for (const e of sideEdges.slice(0, 1)) if (rand() < 0.5) pipe(w, e, rand() * e.len, base, h, rand)
    }

    // Tenant sign stack on the street side of a tenant building.
    // Mostly on lively streets, with restaurants and bars about.
    const [cx, cz] = ring.reduce(([x, z], [px, pz]) => [x + px / ring.length, z + pz / ring.length], [0, 0])
    const lively = tile.pois.some((p) => LIVELY.has(p.kind) && Math.hypot(p.x - cx, p.y - cz) < 35)
    if (kind === 'zakkyo' && floors.length >= 1 && (lively || rand() < 0.2)) {
      const e = streetEdges[0]
      if (e && e.len >= 3) {
        const s = rand() < 0.5 ? 0.45 : e.len - 0.45
        if (!nearSign(e, s, 1.2)) signStack(w, sw, e, s, floors, base, h, rand)
        // On a wide front, a second stack at the other end.
        if (e.len > 9 && rand() < 0.5 && !nearSign(e, e.len - s, 1.2)) signStack(w, sw, e, e.len - s, floors, base, h, rand)
      }
    }

    // Shop awnings over the ground floor on the street.
    if (kind !== 'tower' && kind !== 'office') {
      for (const e of streetEdges.slice(0, 2)) {
        if (rand() > (kind === 'mansion' ? 0.35 : 0.65)) continue
        const color = pick(rand, COL.awnings)
        const striped = rand() < 0.5
        // Over the shop windows, which the wall shader centers at u = 2.14 + 4k.
        for (const s of beats(e, 4, 1.7, 2.14)) {
          if (nearSign(e, s, 2.2) || rand() < 0.25) continue
          awning(w, e, s, base, color, striped)
        }
      }
    }

    // Vending machines by the door.
    if (kind !== 'tower' && rand() < (kind === 'office' ? 0.3 : 0.42)) {
      const e = edges.filter((e) => e.street && e.front && e.len >= 3.2)[0]
      if (e) {
        const n = Math.min(1 + Math.floor(rand() * 3), Math.floor((e.len - 1.2) / 1.05))
        const s0 = 0.6 + rand() * (e.len - 1.2 - n * 1.05)
        if (n > 0 && !nearSign(e, s0 + n * 0.5, 1.4)) vending(w, e, s0, n, height, rand)
      }
    }

    // --- Roof ----------------------------------------------------------
    roof(w, sw, ring, edges, streetEdges, kind, base + h + 0.3, area, rand)
  })
  return { parts: w.instances(), signs: sw.geometry() }
}

/** An apartment block's balconies along one wall: a slab and a railing per
 *  floor, partitions between the flats, an air-con unit on each, and
 *  washing or a pot plant here and there. */
function balconies(w: Writer, e: Edge, floors: number[], base: number, rail: THREE.Color, rand: () => number) {
  const { box, rbox, cyl, gem } = tpl()
  const f = e.f
  const L0 = 0.25
  const L1 = e.len - 0.25
  const mid = (L0 + L1) / 2
  const len = L1 - L0
  const D = 1.1
  const cap = rail.clone().lerp(new THREE.Color('#ffffff'), 0.4)
  const walls = beats(e, 3.6, 0.6)
  for (const y0 of floors) {
    const y = base + y0
    w.add(box, at(f, mid, y - 0.08, D / 2, len, 0.16, D), COL.slab)
    w.add(box, at(f, mid, y + 0.5, D - 0.04, len, 0.9, 0.07), rail)
    w.add(box, at(f, mid, y + 0.98, D - 0.04, len + 0.04, 0.07, 0.13), cap)
    for (const s of [L0 + 0.03, L1 - 0.03]) w.add(box, at(f, s, y + 0.5, D / 2, 0.06, 0.9, D), rail)
    for (const s of walls) w.add(box, at(f, s, y + 1.1, D / 2, 0.06, 2.2, D - 0.05), COL.divider)
    // One flat between each pair of partitions.
    const edgesOfFlats = [L0, ...walls, L1]
    for (let k = 0; k + 1 < edgesOfFlats.length; k++) {
      const a = edgesOfFlats[k]
      const b = edgesOfFlats[k + 1]
      if (b - a < 1.4) continue
      const acS = rand() < 0.5 ? a + 0.55 : b - 0.55
      w.add(rbox, at(f, acS, y + 0.3, 0.42, 0.72, 0.56, 0.3), COL.ac)
      w.add(cyl, disc(f, acS + 0.08, y + 0.3, 0.58, 0.19, 0.03), COL.acDark)
      const r = rand()
      if (r < 0.32 && b - a > 2.2) {
        // Washing on a pole.
        const pole = b - a - 0.4
        w.add(box, at(f, (a + b) / 2, y + 1.75, 0.82, pole, 0.035, 0.035), COL.steel)
        const k2 = 2 + Math.floor(rand() * 3)
        for (let j = 0; j < k2; j++) {
          const s = a + 0.4 + ((j + 0.5) / k2) * (pole - 0.2)
          const tall = 0.45 + rand() * 0.4
          w.add(box, at(f, s, y + 1.73 - tall / 2, 0.82, 0.3 + rand() * 0.25, tall, 0.04), pick(rand, COL.cloth))
        }
      } else if (r < 0.5) {
        const s = acS < (a + b) / 2 ? b - 0.45 : a + 0.45
        w.add(rbox, at(f, s, y + 0.15, 0.75, 0.32, 0.3, 0.32), COL.pot)
        w.add(gem, at(f, s, y + 0.5, 0.75, 0.55, 0.55, 0.55), pick(rand, COL.leaf))
      }
    }
  }
}

/** Air-con units hung on a wall under the windows, on little brackets,
 *  with a drain pipe down the wall. */
function wallUnits(w: Writer, e: Edge, floors: number[], base: number, step: number, chance: number, rand: () => number) {
  const { box, rbox, cyl } = tpl()
  const f = e.f
  const spots = beats(e, step, 0.5)
  if (!spots.length) return
  for (const y0 of floors) {
    for (const s of spots) {
      if (rand() > chance) continue
      const y = base + y0 + 0.42
      w.add(rbox, at(f, s, y, 0.22, 0.72, 0.56, 0.3), COL.ac)
      w.add(cyl, disc(f, s + 0.08, y, 0.38, 0.19, 0.03), COL.acDark)
      w.add(box, at(f, s, y - 0.31, 0.2, 0.62, 0.05, 0.34), COL.bracket)
    }
  }
  if (floors.length && rand() < 0.6) pipe(w, e, spots[Math.floor(rand() * spots.length)] + 0.5, base, floors[floors.length - 1] + 3, rand)
}

function pipe(w: Writer, e: Edge, s: number, base: number, top: number, rand: () => number) {
  if (s < 0.3 || s > e.len - 0.3) return
  w.add(tpl().cyl, at(e.f, s, base + top / 2, 0.1, 0.1, top, 0.1), pick(rand, COL.pipe))
}

/** Outdoor units standing on the ground by a low building. */
function groundUnits(w: Writer, e: Edge, base: number, height: HeightFn, rand: () => number) {
  const { rbox, cyl } = tpl()
  if (rand() < 0.4) return
  const s = 0.8 + rand() * (e.len - 1.6)
  const p = pt(e.f, s, 0, 0.3)
  const g = Math.max(base + 0.3, height(p.x, p.z))
  w.add(rbox, at(e.f, s, g + 0.3, 0.3, 0.8, 0.6, 0.32), COL.ac)
  w.add(cyl, disc(e.f, s + 0.1, g + 0.3, 0.47, 0.2, 0.03), COL.acDark)
}

/** A stack of tenant signs (袖看板) sticking out from the wall, one per
 *  floor, each a bar, clinic or restaurant upstairs. */
function signStack(w: Writer, sw: SignWriter, e: Edge, s: number, floors: number[], base: number, h: number, rand: () => number) {
  const { box } = tpl()
  const f = e.f
  const y0 = base + floors[0] - 0.1
  const y1 = Math.min(base + h - 0.15, base + floors[floors.length - 1] + 3.1)
  const D0 = 0.15
  const D1 = 1.15
  const dm = (D0 + D1) / 2
  w.add(box, at(f, s, (y0 + y1) / 2, dm, 0.16, y1 - y0 + 0.12, D1 - D0 + 0.12), COL.frame)
  // Brackets back to the wall.
  for (const y of [y0 + 0.2, y1 - 0.2]) w.add(box, at(f, s, y, D0 / 2, 0.08, 0.08, D0 + 0.02), COL.steel)
  const n = floors.length
  const ph = (y1 - y0) / n
  let used = -1
  for (let k = 0; k < n; k++) {
    let cell = Math.floor(rand() * ATLAS.tenant.n)
    if (cell === used) cell = (cell + 7) % ATLAS.tenant.n
    used = cell
    const y = y0 + ph * (k + 0.5)
    for (const side of [1, -1]) {
      const normal = f.t.clone().multiplyScalar(side)
      const center = pt(f, s + side * 0.085, y, dm)
      sw.quad(center, normal, D1 - D0, ph - 0.1, tenantCell(cell))
    }
  }
}

/** A shop awning: a sloping cloth over the ground-floor window. */
function awning(w: Writer, e: Edge, s: number, base: number, color: THREE.Color, striped: boolean) {
  const { box } = tpl()
  const f = e.f
  const W = 3.1
  const tilt = 0.42
  const depth = 1.05
  const y = base + 2.72 - (Math.sin(tilt) * depth) / 2
  const z = (Math.cos(tilt) * depth) / 2 + 0.02
  const strips = striped ? 7 : 1
  for (let i = 0; i < strips; i++) {
    const sx = s - W / 2 + (W / strips) * (i + 0.5)
    w.add(box, at(f, sx, y, z, W / strips, 0.05, depth, tilt), striped && i % 2 ? COL.awningStripe : color)
  }
  // Valance along the front edge.
  const fy = base + 2.72 - Math.sin(tilt) * depth
  w.add(box, at(f, s, fy - 0.1, Math.cos(tilt) * depth + 0.03, W, 0.24, 0.04), color)
}

/** A row of drinks vending machines, lit up, and a can bin. */
function vending(w: Writer, e: Edge, s0: number, n: number, height: HeightFn, rand: () => number) {
  const { box, rbox } = tpl()
  const f = e.f
  for (let i = 0; i < n; i++) {
    const s = s0 + i * 1.05 + 0.5
    const p = pt(f, s, 0, 0.45)
    const g = height(p.x, p.z)
    const body = pick(rand, COL.vending)
    w.add(rbox, at(f, s, g + 0.93, 0.42, 1.0, 1.86, 0.74), body)
    w.add(box, at(f, s, g + 1.32, 0.8, 0.84, 0.8, 0.03), COL.display, 1)
    for (const dy of [-0.22, 0.02, 0.26]) {
      w.add(box, at(f, s - 0.2, g + 1.32 + dy, 0.82, 0.3, 0.13, 0.02), pick(rand, COL.drinks), 0.6)
      w.add(box, at(f, s + 0.2, g + 1.32 + dy, 0.82, 0.3, 0.13, 0.02), pick(rand, COL.drinks), 0.6)
    }
    w.add(box, at(f, s, g + 0.6, 0.8, 0.84, 0.12, 0.03), COL.display, 0.5)
    w.add(box, at(f, s, g + 0.32, 0.8, 0.62, 0.2, 0.04), COL.slot)
  }
  if (rand() < 0.75) {
    const s = s0 + n * 1.05 + 0.3
    if (s < e.len - 0.25) {
      const p = pt(f, s, 0, 0.3)
      const g = height(p.x, p.z)
      w.add(rbox, at(f, s, g + 0.36, 0.3, 0.4, 0.72, 0.4), COL.bin)
    }
  }
}

/** What stands on a roof. */
function roof(w: Writer, sw: SignWriter, ring: Pt[], edges: Edge[], streetEdges: Edge[], kind: BuildingKind, top: number, area: number, rand: () => number) {
  const { box, rbox, cyl, gem } = tpl()
  const longest = edges.reduce((a, b) => (b.len > a.len ? b : a))
  const t = longest.f.t
  const n = longest.f.n
  let minX = Infinity
  let minZ = Infinity
  let maxX = -Infinity
  let maxZ = -Infinity
  for (const [x, z] of ring) {
    minX = Math.min(minX, x)
    maxX = Math.max(maxX, x)
    minZ = Math.min(minZ, z)
    maxZ = Math.max(maxZ, z)
  }
  const placed: { x: number; z: number; r: number }[] = []
  /** A free spot on the roof for something sx by sz (along t, along n). */
  const spot = (sx: number, sz: number, margin = 0.45) => {
    const r = Math.hypot(sx, sz) / 2
    for (let tries = 0; tries < 24; tries++) {
      const x = minX + rand() * (maxX - minX)
      const z = minZ + rand() * (maxZ - minZ)
      const ok = [
        [-1, -1],
        [1, -1],
        [1, 1],
        [-1, 1],
      ].every(([a, b]) => inside(ring, x + t.x * a * (sx / 2 + margin) + n.x * b * (sz / 2 + margin), z + t.z * a * (sx / 2 + margin) + n.z * b * (sz / 2 + margin)))
      if (!ok || placed.some((p) => Math.hypot(p.x - x, p.z - z) < p.r + r + 0.3)) continue
      placed.push({ x, z, r })
      return frame(x, z, t, n)
    }
    return null
  }

  // Billboard on the street edge of a tenant or office building.
  const bEdge = streetEdges.find((e) => e.len >= 6)
  if (bEdge && (kind === 'zakkyo' || kind === 'office' || kind === 'plain') && rand() < 0.3) {
    const f = bEdge.f
    const s = bEdge.len / 2
    const W = Math.min(6, bEdge.len - 1.5)
    const H = W / 2
    for (const dx of [-W / 2 + 0.5, W / 2 - 0.5]) w.add(box, at(f, s + dx, top + 0.7, -0.75, 0.14, 1.4, 0.14), COL.steel)
    w.add(box, at(f, s, top + 1.4 + H / 2, -0.75, W + 0.2, H + 0.2, 0.16), COL.frame)
    // Two-sided: an ad each way along the street.
    const ad = Math.floor(rand() * ATLAS.board.n)
    sw.quad(pt(f, s, top + 1.4 + H / 2, -0.66), f.n, W, H, boardCell(ad))
    sw.quad(pt(f, s, top + 1.4 + H / 2, -0.84), f.n.clone().negate(), W, H, boardCell((ad + 5) % ATLAS.board.n))
    // Lamps on arms over the board.
    for (const dx of [-W / 3, 0, W / 3]) w.add(box, at(f, s + dx, top + 1.55 + H + 0.1, -0.45, 0.25, 0.08, 0.5), COL.display, 1)
    const cx = pt(f, s, 0, -0.75)
    placed.push({ x: cx.x, z: cx.z, r: W / 2 })
  }

  // Stair housing (塔屋), often with the water tank up on top.
  let tankOnTop: Frame | null = null
  let tankY = 0
  if (kind !== 'low' && area >= 60) {
    const sx = 2.2 + rand() * 1.2
    const sz = 2.2 + rand() * 0.8
    const sy = kind === 'tower' || kind === 'office' ? 3.0 : 2.5
    const f = spot(sx, sz)
    if (f) {
      const col = pick(rand, COL.penthouse)
      w.add(rbox, at(f, 0, top + sy / 2, 0, sx, sy, sz), col)
      w.add(box, at(f, 0, top + sy + 0.06, 0, sx + 0.25, 0.12, sz + 0.25), col.clone().multiplyScalar(0.93))
      w.add(box, at(f, -sx / 2 + 0.7, top + 1.0, sz / 2 + 0.02, 0.85, 1.95, 0.04), COL.door)
      if (kind !== 'tower' && kind !== 'office' && rand() < 0.55 && sx >= 2.2) {
        tankOnTop = f
        tankY = top + sy + 0.12
      }
    }
  }

  // Water tank (受水槽): panel tanks on a steel stand, or a round one.
  const tankChance = kind === 'zakkyo' ? 0.75 : kind === 'mansion' ? 0.6 : kind === 'plain' ? 0.55 : kind === 'low' ? 0.15 : 0
  if (tankOnTop || rand() < tankChance) {
    const f = tankOnTop ?? spot(2.2, 2.2)
    if (f) {
      const y = tankOnTop ? tankY : top + 0.9
      if (!tankOnTop) {
        for (const [a, b] of [
          [-1, -1],
          [1, -1],
          [1, 1],
          [-1, 1],
        ])
          w.add(box, at(f, a * 0.85, top + 0.45, b * 0.85, 0.09, 0.9, 0.09), COL.steel)
        w.add(box, at(f, 0, top + 0.86, 0, 2.0, 0.08, 2.0), COL.steel)
      }
      if (rand() < 0.65) {
        w.add(rbox, at(f, 0, y + 0.8, 0, 1.8, 1.6, 1.8), COL.tankPanel)
        for (const dy of [0.45, 1.15]) w.add(box, at(f, 0, y + dy, 0, 1.84, 0.06, 1.84), COL.tankBand)
        w.add(box, at(f, 0.4, y + 1.64, 0.4, 0.5, 0.1, 0.5), COL.tankBand)
      } else {
        w.add(cyl, at(f, 0, y + 0.85, 0, 1.6, 1.7, 1.6), COL.tankRound)
        w.add(cyl, at(f, 0, y + 1.72, 0, 1.0, 0.08, 1.0), COL.tankRound.clone().multiplyScalar(0.92))
      }
    }
  }

  // Big buildings: a rescue landing pad (the H on Tokyo's tall roofs), a
  // second machine room and a cooling tower.
  if (kind === 'tower' || kind === 'office') {
    if (kind === 'tower' && area > 900) {
      const f = spot(9, 9, 0.6)
      if (f) {
        w.add(cyl, at(f, 0, top + 0.04, 0, 9, 0.08, 9), COL.pad)
        w.add(cyl, at(f, 0, top + 0.05, 0, 8.2, 0.08, 8.2), COL.padRing)
        w.add(cyl, at(f, 0, top + 0.06, 0, 7.6, 0.08, 7.6), COL.pad)
        for (const x of [-1.1, 1.1]) w.add(box, at(f, x, top + 0.1, 0, 0.5, 0.04, 3.6), COL.padMark)
        w.add(box, at(f, 0, top + 0.1, 0, 2.2, 0.04, 0.5), COL.padMark)
      }
    }
    const extra = spot(3 + rand() * 2, 2.5 + rand())
    if (extra) w.add(rbox, at(extra, 0, top + 1.3, 0, 3.4, 2.6, 2.8), pick(rand, COL.penthouse))
    const ct = spot(2.6, 2.6)
    if (ct) {
      w.add(rbox, at(ct, 0, top + 1.0, 0, 2.6, 2.0, 2.6), COL.condenser)
      w.add(cyl, at(ct, 0, top + 2.02, 0, 1.9, 0.06, 1.9), COL.acDark)
      w.add(cyl, at(ct, 0, top + 2.06, 0, 0.4, 0.05, 0.4), COL.condenser)
    }
  }

  // Air-con condensers, fans up, in little rows.
  const units = kind === 'tower' || kind === 'office' ? Math.min(14, Math.floor(area / 60)) : kind === 'low' ? Math.min(2, Math.floor(area / 50)) : Math.min(6, Math.floor(area / 70))
  let left = units
  for (let tries = 0; left > 0 && tries < 10; tries++) {
    const row = Math.min(left, 2 + Math.floor(rand() * 4))
    const f = spot(row * 1.05, 1.0)
    if (!f) continue
    left -= row
    for (let i = 0; i < row; i++) {
      const x = (i - (row - 1) / 2) * 1.05
      w.add(rbox, at(f, x, top + 0.42, 0, 0.95, 0.84, 0.95), COL.condenser)
      w.add(cyl, at(f, x, top + 0.86, 0, 0.7, 0.04, 0.7), COL.acDark)
      w.add(cyl, at(f, x, top + 0.885, 0, 0.18, 0.03, 0.18), COL.condenser)
    }
  }

  // Railing round apartment roofs.
  if (kind === 'mansion' || (kind === 'plain' && rand() < 0.3)) {
    for (const e of edges) {
      if (e.len < 1.2) continue
      const f = e.f
      w.add(box, at(f, e.len / 2, top + 1.0, -0.3, e.len - 0.5, 0.06, 0.06), COL.roofRail)
      w.add(box, at(f, e.len / 2, top + 0.55, -0.3, e.len - 0.5, 0.04, 0.04), COL.roofRail)
      const posts = Math.max(1, Math.round((e.len - 0.5) / 1.6))
      for (let i = 0; i <= posts; i++) w.add(box, at(f, 0.25 + ((e.len - 0.5) * i) / posts, top + 0.5, -0.3, 0.06, 1.0, 0.06), COL.roofRail)
    }
  }

  // A roof garden now and then.
  if ((kind === 'mansion' || kind === 'plain' || kind === 'low') && area > 90 && rand() < 0.2) {
    for (let i = 0; i < 5; i++) {
      const f = spot(1.4, 0.7)
      if (!f) break
      w.add(rbox, at(f, 0, top + 0.22, 0, 1.4, 0.44, 0.7), COL.planter)
      for (const dx of [-0.35, 0.35]) {
        const s = 0.6 + rand() * 0.4
        w.add(gem, at(f, dx, top + 0.45 + s / 2, 0, s, s, s), pick(rand, COL.leaf))
      }
    }
  }
}
