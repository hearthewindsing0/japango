import { useFrame } from '@react-three/fiber'
import { useEffect, useMemo } from 'react'
import * as THREE from 'three'
import { RoundedBoxGeometry } from 'three/examples/jsm/geometries/RoundedBoxGeometry.js'
import { groundAt, type GameMap, type MapTile } from './map'
import { tokyoMinute } from './life'
import { pedSignals, signalState, walkPhase, type PedCrossing } from './signals'
import { buildNetwork, pointAt } from './traffic'
import { toyLift } from './Toy'

// Working traffic lights: a Japanese three-lamp head (green, amber, red
// from the left) over the road at each stop line the cars wait at, and a
// pedestrian light (red man over green man) at each end of the zebras
// near them. They run on the same clock as the cars and the people
// (signals.ts). The crossings' chimes are in ambience.ts, from `pedSignals`.

/** A light facing the people or cars it's for. */
interface Head {
  x: number
  y: number
  z: number
  /** Unit direction the lamps face, on the map. */
  fx: number
  fy: number
  axis: 0 | 1
  /** x the phase is staggered by (signals.ts). */
  px: number
}
interface CarHead extends Head {
  /** Meters from the pole out to the lamps. */
  arm: number
}

/** How close a zebra must be to a traffic light to be controlled by it
 *  (as scripts/life/walk.mjs LIGHT_NEAR). */
const LIGHT_NEAR = 30

function layout(map: GameMap, tiles: MapTile[]) {
  const net = buildNetwork(tiles, null)
  const cars: CarHead[] = []
  const seen = new Set<string>()
  for (const w of net.ways) {
    for (const s of w.stops) {
      // Just past the stop line, on the left kerb, an arm out over the lanes.
      const d = Math.max(0, Math.min(w.total, s.d + 1.2 * s.dir))
      const pt = pointAt(w, d)
      const tx = pt.tx * s.dir
      const ty = pt.ty * s.dir
      // Left of the direction of travel (y points south on the map).
      const lx = ty
      const ly = -tx
      const half = w.oneway ? (w.lanes * w.laneW) / 2 : w.lanes * w.laneW
      const kerb = half + 0.7
      const x = pt.x + lx * kerb
      const y = pt.y + ly * kerb
      const k = `${Math.round(x / 3)},${Math.round(y / 3)},${Math.round(Math.atan2(tx, ty) * 2)}`
      if (seen.has(k)) continue
      seen.add(k)
      const z = pt.z ?? groundAt(map, x, y)
      cars.push({ x, y, z, fx: -tx, fy: -ty, axis: s.axis, px: pointAt(w, s.d).x, arm: Math.min(kerb - 0.3, Math.max(2.4, half * 0.55 + 0.7)) })
    }
  }
  // Traffic light points, for which zebras have lights.
  const lights: number[] = []
  for (const t of tiles) for (const r of t.roads) for (const i of r.sg ?? []) lights.push(r.p[i * 2], r.p[i * 2 + 1])
  const peds: Head[] = []
  const crossings: PedCrossing[] = []
  const done = new Set<string>()
  for (const t of tiles)
    for (const c of t.paths) {
      if (c.t !== 'crossing' || c.p.length < 4) continue
      const sig = c.p.join(',')
      if (done.has(sig)) continue
      done.add(sig)
      const ax = c.p[0]
      const ay = c.p[1]
      const bx = c.p[c.p.length - 2]
      const by = c.p[c.p.length - 1]
      const len = Math.hypot(bx - ax, by - ay)
      if (len < 4) continue
      const mx = (ax + bx) / 2
      const my = (ay + by) / 2
      let lit = false
      for (let i = 0; i < lights.length && !lit; i += 2) lit = Math.hypot(lights[i] - mx, lights[i + 1] - my) < LIGHT_NEAR
      if (!lit) continue
      const ux = (bx - ax) / len
      const uy = (by - ay) / len
      // The road crossed runs across the zebra.
      const axis: 0 | 1 = Math.abs(ux) >= Math.abs(uy) ? 1 : 0
      crossings.push({ ax, ay, bx, by, axis, px: mx })
      // A light on the kerb at each end, beside the stripes, facing the
      // people waiting at the other end.
      const side = c.w / 2 + 0.5
      for (const [ex, ey, sx, sgn] of [
        [ax, ay, -1, 1],
        [bx, by, 1, -1],
      ] as const) {
        const x = ex + ux * sx * 0.9 + -uy * side * sgn
        const y = ey + uy * sx * 0.9 + ux * side * sgn
        peds.push({ x, y, z: groundAt(map, x, y), fx: -ux * sx, fy: -uy * sx, axis, px: mx })
      }
    }
  return { cars, peds, crossings }
}

// Pictograms on the pedestrian lamps: white on black, tinted per lamp.
function figureTexture(walking: boolean) {
  const c = document.createElement('canvas')
  c.width = 64
  c.height = 64
  const g = c.getContext('2d')!
  g.fillStyle = '#141414'
  g.fillRect(0, 0, 64, 64)
  g.fillStyle = '#fff'
  g.strokeStyle = '#fff'
  g.lineCap = 'round'
  g.lineWidth = 7
  g.beginPath()
  g.arc(32, 12, 6.5, 0, Math.PI * 2)
  g.fill()
  g.beginPath()
  if (walking) {
    // Mid-stride, leaning forward.
    g.moveTo(31, 22)
    g.lineTo(29, 38)
    g.moveTo(29, 38)
    g.lineTo(20, 55)
    g.moveTo(29, 38)
    g.lineTo(40, 54)
    g.moveTo(31, 24)
    g.lineTo(21, 33)
    g.moveTo(31, 24)
    g.lineTo(41, 32)
  } else {
    // Standing, arms down.
    g.moveTo(32, 22)
    g.lineTo(32, 39)
    g.moveTo(28, 39)
    g.lineTo(28, 56)
    g.moveTo(36, 39)
    g.lineTo(36, 56)
    g.moveTo(26, 24)
    g.lineTo(23, 38)
    g.moveTo(38, 24)
    g.lineTo(41, 38)
  }
  g.stroke()
  const t = new THREE.CanvasTexture(c)
  t.colorSpace = THREE.SRGBColorSpace
  return t
}

const LAMP = {
  green: new THREE.Color('#19e0b0'),
  amber: new THREE.Color('#ffb21c'),
  red: new THREE.Color('#ff3424'),
  walk: new THREE.Color('#2fe7b8'),
  stop: new THREE.Color('#ff3a2a'),
}
const OFF = new THREE.Color('#33373d')
const FIG_OFF = new THREE.Color('#3a3a3a')

const CAR_TILT = new THREE.Matrix4().makeRotationX(-0.6).scale(new THREE.Vector3(1.4, 1.4, 1.4))
const PED_TILT = new THREE.Matrix4().makeRotationX(-0.45).scale(new THREE.Vector3(1.3, 1.3, 1.3))

function instanced(geo: THREE.BufferGeometry, mat: THREE.Material, n: number, shadow = false) {
  const m = new THREE.InstancedMesh(geo, mat, Math.max(1, n))
  m.count = n
  m.castShadow = shadow
  m.frustumCulled = false
  return m
}

export function Signals({ map, tiles }: { map: GameMap; tiles: MapTile[] }) {
  const { cars, peds, crossings } = useMemo(() => layout(map, tiles), [map, tiles])
  if (import.meta.env.DEV) Object.assign(window, { signalHeads: { cars, peds, crossings } })
  useEffect(() => {
    pedSignals.length = 0
    pedSignals.push(...crossings)
    return () => void (pedSignals.length = 0)
  }, [crossings])

  const mats = useMemo(() => {
    const metal = new THREE.MeshLambertMaterial({ color: toyLift(new THREE.Color('#8e9399'), 0.18) })
    const box = new THREE.MeshLambertMaterial({ color: toyLift(new THREE.Color('#3a3d42'), 0.1) })
    const lamp = new THREE.MeshBasicMaterial({ toneMapped: false })
    const walkFig = new THREE.MeshBasicMaterial({ map: figureTexture(true), toneMapped: false })
    const stopFig = new THREE.MeshBasicMaterial({ map: figureTexture(false), toneMapped: false })
    return { metal, box, lamp, walkFig, stopFig }
  }, [])
  const geos = useMemo(
    () => ({
      pole: new THREE.CylinderGeometry(0.11, 0.13, 1, 10).translate(0, 0.5, 0),
      arm: new THREE.BoxGeometry(1, 0.1, 0.1),
      carBox: new RoundedBoxGeometry(1.35, 0.46, 0.34, 2, 0.06),
      visor: new THREE.CylinderGeometry(0.2, 0.2, 0.16, 14, 1, true, -Math.PI / 2, Math.PI).rotateX(-Math.PI / 2),
      lamp: new THREE.CircleGeometry(0.16, 18),
      pedBox: new RoundedBoxGeometry(0.5, 1.0, 0.28, 2, 0.05),
      face: new THREE.PlaneGeometry(0.4, 0.4),
    }),
    [],
  )
  useEffect(
    () => () => {
      for (const g of Object.values(geos)) g.dispose()
      for (const m of Object.values(mats)) {
        ;(m as THREE.MeshBasicMaterial).map?.dispose()
        m.dispose()
      }
    },
    [geos, mats],
  )

  const meshes = useMemo(() => {
    const nc = cars.length
    const np = peds.length
    const out = {
      poles: instanced(geos.pole, mats.metal, nc + np, true),
      arms: instanced(geos.arm, mats.metal, nc, true),
      carBox: instanced(geos.carBox, mats.box, nc, true),
      visors: instanced(geos.visor, mats.box, nc * 3),
      green: instanced(geos.lamp, mats.lamp, nc),
      amber: instanced(geos.lamp, mats.lamp, nc),
      red: instanced(geos.lamp, mats.lamp, nc),
      pedBox: instanced(geos.pedBox, mats.box, np, true),
      stop: instanced(geos.face, mats.stopFig, np),
      walk: instanced(geos.face, mats.walkFig, np),
    }
    const frame = new THREE.Matrix4()
    const m = new THREE.Matrix4()
    const local = new THREE.Matrix4()
    const R = new THREE.Vector3()
    const Y = new THREE.Vector3(0, 1, 0)
    const F = new THREE.Vector3()
    const at = (h: Head, height: number) => {
      // Lamps face F; local +X is to the right as you look at them.
      F.set(h.fx, 0, h.fy)
      R.set(h.fy, 0, -h.fx)
      frame.makeBasis(R, Y, F).setPosition(h.x, h.z + height, h.y)
      return frame
    }
    const tilted = new THREE.Matrix4()
    const put = (mesh: THREE.InstancedMesh, i: number, base: THREE.Matrix4, x: number, y: number, z: number, sx = 1, sy = 1, sz = 1) => {
      local.makeScale(sx, sy, sz).setPosition(x, y, z)
      mesh.setMatrixAt(i, m.multiplyMatrices(base, local))
    }
    cars.forEach((h, i) => {
      const H = 5.3
      const f = at(h, H)
      // The pole is on the kerb, to the drivers' left: local -X from the
      // lamps, which hang `arm` meters out over the road.
      put(out.poles, i, f, -h.arm, -H, -0.1, 1, H + 0.35, 1)
      put(out.arms, i, f, -h.arm / 2, 0.3, -0.1, h.arm, 1, 1)
      // The head itself: toy-sized up and tipped back toward the sky, so
      // the game's camera up above can read it.
      const t = tilted.multiplyMatrices(f, CAR_TILT)
      put(out.carBox, i, t, 0, 0, 0)
      ;[-0.42, 0, 0.42].forEach((lx, j) => put(out.visors, i * 3 + j, t, lx, 0.04, 0.24))
      put(out.green, i, t, -0.42, 0, 0.175)
      put(out.amber, i, t, 0, 0, 0.175)
      put(out.red, i, t, 0.42, 0, 0.175)
    })
    peds.forEach((h, i) => {
      const H = 2.75
      const f = at(h, H)
      put(out.poles, cars.length + i, f, 0.38, -H, -0.05, 0.85, H + 0.55, 0.85)
      const t = tilted.multiplyMatrices(f, PED_TILT)
      put(out.pedBox, i, t, 0, 0, 0)
      put(out.stop, i, t, 0, 0.24, 0.145)
      put(out.walk, i, t, 0, -0.24, 0.145)
    })
    for (const mesh of Object.values(out)) {
      mesh.instanceMatrix.needsUpdate = true
      if (mesh.material === mats.lamp || mesh.material === mats.walkFig || mesh.material === mats.stopFig)
        for (let i = 0; i < mesh.count; i++) mesh.setColorAt(i, OFF)
    }
    return out
  }, [cars, peds, geos, mats])
  useEffect(() => () => Object.values(meshes).forEach((m) => m.dispose()), [meshes])

  // Light the lamps, ten times a second.
  const tick = useMemo(() => ({ next: 0 }), [])
  useFrame(({ clock }) => {
    const now = clock.elapsedTime
    if (now < tick.next) return
    tick.next = now + 0.1
    const time = tokyoMinute(new Date()) * 60
    const flashOn = time % 1 < 0.5
    cars.forEach((h, i) => {
      const s = signalState(time, h.axis, h.px)
      meshes.green.setColorAt(i, s === 0 ? LAMP.green : OFF)
      meshes.amber.setColorAt(i, s === 1 ? LAMP.amber : OFF)
      meshes.red.setColorAt(i, s === 2 ? LAMP.red : OFF)
    })
    peds.forEach((h, i) => {
      const s = walkPhase(time, h.axis, h.px)
      meshes.walk.setColorAt(i, s === 0 || (s === 1 && flashOn) ? LAMP.walk : FIG_OFF)
      meshes.stop.setColorAt(i, s === 2 ? LAMP.stop : FIG_OFF)
    })
    for (const k of ['green', 'amber', 'red', 'walk', 'stop'] as const) if (meshes[k].instanceColor) meshes[k].instanceColor!.needsUpdate = true
  })

  return (
    <group>
      {Object.entries(meshes).map(([k, m]) => (
        <primitive key={k} object={m} />
      ))}
    </group>
  )
}
