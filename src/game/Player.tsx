import { useFrame, useThree } from '@react-three/fiber'
import { Suspense, useEffect, useRef } from 'react'
import { AvatarFigure, emptyRig, type AvatarRig } from './AvatarFigure'
import { people, setPeopleMode } from './people3d/mode'
import { Person3D } from './people3d/Person3D'
import type { Avatar } from './avatar'
import * as THREE from 'three'
import { autopilot, chatView, input, platformView, view } from './input'
import { circleBlocked, groundAt, isBlocked, type GameMap } from './map'
import { chatCut, seeThroughCone } from './seeThrough'
import type { Underground } from './station'
import type { Focus } from './World'
import { useChat } from '../state/chat'
import { streetLive } from './life'

const WALK_SPEED = 4.5 // m/s
const RUN_SPEED = 9
const RADIUS = 0.3
const CAMERA_PITCH = (54 * Math.PI) / 180
/** On a platform: a low camera, at about eye height over the player's
 *  shoulder, looking a little down. */
const PLATFORM_PITCH = (14 * Math.PI) / 180
const PLATFORM_EYE = 2.1
/** The usual long lens from above (it flattens the city into a diorama),
 *  and a wider one on the platform. */
const FOV = 24
const PLATFORM_FOV = 62
/** Talking to someone: the camera comes down behind your shoulder, about
 *  where your own eyes would be, a step back (meters). */
const CHAT_BACK = 2.5
const CHAT_HEIGHT = 2.05
/** Their face: a toy person's eyes are about this high. */
const CHAT_FACE = 1.5
/** The narrowest the chat lens gets (vertical, degrees), and the widest. */
const CHAT_FOV = 38
const CHAT_FOV_MAX = 72
/** How much of the view, side to side, a lone person and your shoulder take. */
const CHAT_HALF_WIDTH = (26 * Math.PI) / 180
/** How much further back the long lens sits than the old 38° one, to frame the same view. */
export const LENS = Math.tan((38 / 2) * (Math.PI / 180)) / Math.tan((FOV / 2) * (Math.PI / 180))

interface Props {
  /** How the player looks (made in the character creator). */
  avatar: Avatar
  map: GameMap
  /** The map's stations, for walking down into them. */
  ug: Underground | null
  focus: React.RefObject<Focus>
  /** Camera distance from the player, in meters. */
  distance: number
  /** Called when the player has moved at least a meter since the last call. */
  onMove: (x: number, y: number, under: boolean) => void
}

const damp = (a: number, b: number, k: number, dt: number) => a + (b - a) * (1 - Math.exp(-k * dt))

/** Free movement with sliding collisions, a small 3D walker, and a camera
 *  that follows from behind and above. */
export function Player({ avatar, map, ug, focus, distance, onMove }: Props) {
  const root = useRef<THREE.Group>(null)
  const rig = useRef<AvatarRig>(emptyRig())
  // Toy figures or the modeled people for the crowd (preview): Shift+P
  // switches. The player is always modeled.
  useEffect(() => {
    const onKey = (e: KeyboardEvent) => {
      if (e.code === 'KeyP' && e.shiftKey && !e.repeat && !(e.target instanceof HTMLInputElement || e.target instanceof HTMLTextAreaElement)) setPeopleMode(people.mode === 'modeled' ? 'toy' : 'modeled')
    }
    window.addEventListener('keydown', onKey)
    return () => window.removeEventListener('keydown', onKey)
  }, [])
  const s = useRef({ heading: autopilot.heading ?? 0, phase: 0, speed: 0, ground: 0, lastX: focus.current.x, lastY: focus.current.y, lastUnder: false, stuck: 0 })
  const camera = useThree((st) => st.camera)
  const placed = useRef(false)
  const onPlatform = useRef<string | null>(null)
  const look = useRef(new THREE.Vector3()).current
  const lookAt = useRef(new THREE.Vector3()).current
  /** The chat shot's aim and lens, eased. */
  const held = useRef({ on: false, look: new THREE.Vector3(), fov: FOV, yaw: 0, across: 1 })

  /** The over-the-shoulder shot while talking: where the camera sits
   *  (as a turn, distance and height from the player), which way it
   *  looks, and how wide. */
  const chatShot = (px: number, py: number, ground: number, gx: number, gy: number, aspect: number) => {
    const people = chatView.people
    const sp = people[chatView.speaker] ?? people[0]
    // Aim between the group's middle and whoever is talking.
    const ax = gx + (sp.x - gx) * 0.35
    const ay = gy + (sp.y - gy) * 0.35
    const a = Math.atan2(ax - px, ay - py)
    const fx = Math.sin(a)
    const fy = Math.cos(a)
    // Your right, as you face them (screen right, seen from behind).
    const rx = -Math.cos(a)
    const ry = Math.sin(a)
    // Far enough to the side that your head doesn't hide theirs: toy heads
    // are big, so the closer they stand, the further out it goes.
    const reach = Math.hypot(ax - px, ay - py)
    let lat = 0.9
    const apart = Math.atan(0.4 / CHAT_BACK) + Math.atan(0.4 / (CHAT_BACK + reach)) + 0.03
    while (lat < 1.6 && Math.atan(lat / CHAT_BACK) - Math.atan(lat / (CHAT_BACK + reach)) < apart) lat += 0.1
    // Over the shoulder you picked if there's room, else the other one;
    // closer in if a wall is right behind you.
    // Below the street (in a bar): over the floor, clear of the furniture
    // and of everyone else's heads.
    const under = focus.current.under && ug ? ug : null
    // On a crowded platform there may be no spot clear of everyone: then
    // only the walls and furniture count.
    const others = under ? [...streetLive.values()].flatMap((l) => l()).filter((w) => w.z !== undefined && Math.abs(w.z - ground) < 1.5) : []
    let crowd = true
    const free = (x: number, y: number) =>
      under ? !!under.standCircle(x, y, ground, 0.35) && (!crowd || others.every((w) => Math.hypot(w.x - x, w.y - y) > 0.6)) : !circleBlocked(map, x, y, 0.25)
    // If nowhere's clear, still off to one side, so your head doesn't
    // hide theirs.
    let cx = px - fx * 1.6 + rx * chatView.side * lat
    let cy = py - fy * 1.6 + ry * chatView.side * lat
    let used = chatView.side
    // Back off less before trying the other shoulder.
    find: for (const strict of under && others.length ? [true, false] : [true]) {
      crowd = strict
      for (let b = CHAT_BACK; b >= 1.2; b -= 0.25) {
        for (const side of [chatView.side, -chatView.side]) {
          const x = px - fx * b + rx * side * lat
          const y = py - fy * b + ry * side * lat
          if (free(x, y) && free((x + px) / 2, (y + py) / 2)) {
            cx = x
            cy = y
            used = side
            break find
          }
        }
      }
    }
    if (used !== chatView.used) {
      chatView.used = used
      useChat.setState({ side: used < 0 ? -1 : 1 })
    }
    const camY = ground + CHAT_HEIGHT
    // The room the chat boxes leave: beside them when they're docked to a
    // side (wide screens), above them otherwise (phones).
    const u = { top: chatView.uiTop, left: chatView.uiLeft, right: chatView.uiRight }
    const docked = u.left >= 0.5 || u.right <= 0.5
    const x0 = docked && u.left >= 0.5 ? 0 : docked ? u.right : 0
    const x1 = docked && u.left >= 0.5 ? u.left : 1
    const y1 = docked ? 1 : Math.max(0.3, u.top)
    // Fit them in, side to side, with room for a body either side, and the
    // near edge of your own back so the shot reads as over your shoulder.
    const center = Math.atan2(gx - cx, gy - cy)
    let lo = Infinity
    let hi = -Infinity
    const fit = (x: number, y: number, body: number) => {
      const d = Math.max(0.5, Math.hypot(x - cx, y - cy))
      const t0 = Math.atan2(x - cx, y - cy) - center
      const t = Math.atan2(Math.sin(t0), Math.cos(t0))
      const m = Math.atan(body / d)
      lo = Math.min(lo, t - m)
      hi = Math.max(hi, t + m)
    }
    for (const p of people) fit(p.x, p.y, 0.5)
    fit(px, py, 0)
    // How wide the whole picture must be for that to fill the free room.
    const share = Math.max(0.3, x1 - x0)
    const need = Math.max(CHAT_HALF_WIDTH, (hi - lo) / 2 + 0.05)
    const halfW = Math.atan(Math.tan(need) / share)
    const fov = Math.min(CHAT_FOV_MAX, Math.max(CHAT_FOV, (2 * Math.atan(Math.tan(halfW) / Math.max(0.3, aspect)) * 180) / Math.PI))
    const realHalfW = Math.atan(Math.tan((fov * Math.PI) / 360) * aspect)
    // Turn so the middle of all that sits in the middle of the free room
    // (a bigger yaw is further left on screen).
    const ndcX = x0 + x1 - 1
    const lookYaw = center + (lo + hi) / 2 + Math.atan(ndcX * Math.tan(realHalfW))
    // Up and down: their face a little above the middle of the free room.
    const faceY = (under ? ground : groundAt(map, ax, ay)) + CHAT_FACE
    const el = Math.atan2(faceY - camY, Math.hypot(ax - cx, ay - cy))
    const frac = Math.min(0.42, Math.max(0.2, y1 * 0.45))
    const lift = Math.atan((1 - 2 * frac) * Math.tan((fov * Math.PI) / 360))
    const pitch = el - lift
    const lookV = new THREE.Vector3(Math.sin(lookYaw) * Math.cos(pitch), Math.sin(pitch), Math.cos(lookYaw) * Math.cos(pitch))
    chatCut.uAim.value.set(ax, faceY, ay)
    return {
      yaw: Math.atan2(cx - px, cy - py),
      across: Math.max(0.1, Math.hypot(cx - px, cy - py)),
      up: CHAT_HEIGHT,
      look: lookV,
      fov,
    }
  }

  /** One step: on the street, or underground once you've gone down an
   *  exit's stairs. */
  const tryMove = (nx: number, ny: number) => {
    const f = focus.current
    if (ug) ug.street = (x, y) => (isBlocked(map, x, y) ? null : groundAt(map, x, y))
    if (f.under && ug) {
      const at = ug.standCircle(nx, ny, f.z ?? 0, RADIUS)
      if (!at) return
      // Through a ticket gate: tap the IC card, if there's a reader.
      const gate = ug.onGate && ug.gateCrossing(f.x, f.y, nx, ny, at.z)
      if (gate && !ug.onGate!(gate.station, gate.inward)) return
      f.x = nx
      f.y = ny
      f.z = at.z
      if (at.street) f.under = false
      return
    }
    if (circleBlocked(map, nx, ny, RADIUS)) return
    const g = groundAt(map, nx, ny)
    if (ug) {
      const z = ug.exitStairsAt(nx, ny, g)
      if (z != null && ug.standCircle(nx, ny, z, RADIUS)) {
        f.x = nx
        f.y = ny
        f.z = z
        f.under = true
        return
      }
      if (ug.overStairwell(nx, ny, g)) return
    }
    f.x = nx
    f.y = ny
    f.z = g
  }

  useFrame((_, dtRaw) => {
    const dt = Math.min(dtRaw, 0.05)
    const st = s.current
    const f = focus.current
    let [ix, iy] = input.vector()
    // Walking on its own (the arrival scene): toward the next point.
    const auto = autopilot.path[0]
    if (auto) {
      const dx = auto[0] - f.x
      const dy = auto[1] - f.y
      const d = Math.hypot(dx, dy)
      st.stuck += dt
      if (d < 0.35 || st.stuck > 4) {
        autopilot.path.shift()
        st.stuck = 0
        if (!autopilot.path.length) autopilot.done?.()
        ix = iy = 0
      } else {
        ix = dx / d
        iy = dy / d
      }
    }
    const target = ix || iy ? (input.running() && !auto ? RUN_SPEED : auto ? WALK_SPEED * 0.75 : WALK_SPEED) : 0
    st.speed = damp(st.speed, target, 14, dt)

    if (ix || iy) {
      // Turn smoothly toward the input direction.
      const want = Math.atan2(ix, iy)
      let diff = want - st.heading
      diff = Math.atan2(Math.sin(diff), Math.cos(diff))
      st.heading += diff * (1 - Math.exp(-18 * dt))
      const step = st.speed * dt
      // Move each axis on its own so the player slides along walls.
      tryMove(f.x + ix * step, f.y)
      tryMove(f.x, f.y + iy * step)
    }

    // Talking to someone: turn to face them (the middle of their group).
    const people = chatView.people
    const chatOn = chatView.on && people.length > 0
    chatView.amount = placed.current ? damp(chatView.amount, chatOn ? 1 : 0, 3.2, dt) : chatOn ? 1 : 0
    if (chatView.amount < 0.002 && !chatOn) chatView.amount = 0
    let gx = 0
    let gy = 0
    for (const p of people) {
      gx += p.x / Math.max(1, people.length)
      gy += p.y / Math.max(1, people.length)
    }
    if (chatOn && Math.hypot(gx - f.x, gy - f.y) > 0.2) {
      let diff = Math.atan2(gx - f.x, gy - f.y) - st.heading
      diff = Math.atan2(Math.sin(diff), Math.cos(diff))
      st.heading += diff * (1 - Math.exp(-6 * dt))
    }

    // Walk cycle.
    const moving = st.speed > 0.3
    st.phase += dt * st.speed * 2.4
    const swing = moving ? Math.sin(st.phase) * Math.min(1, st.speed / WALK_SPEED) * 0.7 : 0
    const r = rig.current
    if (r.legL) r.legL.rotation.x = swing
    if (r.legR) r.legR.rotation.x = -swing
    if (r.armL) r.armL.rotation.x = -swing * 0.8
    if (r.armR) r.armR.rotation.x = swing * 0.8
    if (r.body) r.body.position.y = moving ? Math.abs(Math.cos(st.phase)) * 0.05 : 0

    // Follow the ground smoothly up and down slopes.
    const gh = f.under ? (f.z ?? 0) : groundAt(map, f.x, f.y)
    st.ground = placed.current ? damp(st.ground, gh, 20, dt) : gh
    if (root.current) {
      root.current.position.set(f.x, st.ground, f.y)
      root.current.rotation.y = st.heading
    }

    // On a station platform, the camera comes down to eye level and, when
    // you step onto the platform, turns to look along it.
    const plat = f.under && ug ? ug.platformAt(f.x, f.y, f.z ?? 0) : null
    const key = plat ? `${plat.station.id}:${plat.frame.i}` : null
    if (key !== onPlatform.current) {
      onPlatform.current = key
      if (plat) {
        // Of the two ways along the track, the one nearer where you look.
        const a = Math.atan2(-plat.frame.ux, -plat.frame.uy)
        const turns = [a, a + Math.PI].map((t) => view.yaw + Math.atan2(Math.sin(t - view.yaw), Math.cos(t - view.yaw)))
        view.target = Math.abs(turns[0] - view.yaw) < Math.abs(turns[1] - view.yaw) ? turns[0] : turns[1]
      }
    }
    platformView.on = !!plat
    platformView.amount = placed.current ? damp(platformView.amount, plat ? 1 : 0, 4, dt) : plat ? 1 : 0
    const k = platformView.amount
    const cam = camera as THREE.PerspectiveCamera
    const c = chatView.amount
    // Eased both ways, so it sets off and settles gently.
    const e = c * c * (3 - 2 * c)
    const raw = e > 0 ? chatShot(f.x, f.y, st.ground, gx, gy, cam.aspect) : null
    // Eased, so a change of shoulder or the chat boxes moving across glide
    // rather than cut.
    const sm = held.current
    if (!raw) sm.on = false
    else if (!sm.on) {
      sm.on = true
      sm.look.copy(raw.look)
      sm.fov = raw.fov
      sm.yaw = raw.yaw
      sm.across = raw.across
    } else {
      sm.look.lerp(raw.look, 1 - Math.exp(-5 * dt)).normalize()
      sm.fov = damp(sm.fov, raw.fov, 5, dt)
      // Round behind you (an arc), not through your head.
      sm.yaw += Math.atan2(Math.sin(raw.yaw - sm.yaw), Math.cos(raw.yaw - sm.yaw)) * (1 - Math.exp(-4 * dt))
      sm.across = damp(sm.across, raw.across, 4, dt)
    }
    const shot = raw && { ...raw, look: sm.look, fov: sm.fov, yaw: sm.yaw, across: sm.across }
    const fov = (FOV + (PLATFORM_FOV - FOV) * k) * (1 - e) + (shot?.fov ?? FOV) * e
    const near = 0.5 - 0.3 * Math.max(k, e)
    if (Math.abs(cam.fov - fov) > 0.05 || Math.abs(cam.near - near) > 0.01) {
      cam.fov = fov
      cam.near = near
      cam.updateProjectionMatrix()
    }
    // The see-through hole shrinks: this close, a big one would eat the
    // walls beside you.
    seeThroughCone.value = 1 - 0.85 * e
    chatCut.uCut.value = e
    chatCut.uCam.value.copy(camera.position)

    // Camera: behind and above the player, turned by the view's yaw.
    view.yaw = placed.current ? damp(view.yaw, view.target, 7, dt) : view.target
    let low = Math.min(9, Math.max(4.5, distance * 0.3))
    // Don't back through the wall: stay over the platform.
    if (plat && ug) {
      for (let d = 1.5; d <= low; d += 0.5) {
        if (!ug.inHall(f.x + Math.sin(view.yaw) * d, f.y + Math.cos(view.yaw) * d, f.z ?? 0)) {
          low = Math.max(1.5, d - 0.6)
          break
        }
      }
    }
    const pitch = CAMERA_PITCH + (PLATFORM_PITCH - CAMERA_PITCH) * k
    // The long lens sits further back to frame the same "distance".
    const dist = distance * LENS + (low - distance * LENS) * k
    const back = Math.cos(pitch) * dist
    // Close in, a little higher, to see over the player's head.
    const rise = Math.sin(pitch) * dist * (1 - k) + (PLATFORM_EYE + Math.max(0, 4 - low) * 0.2) * k
    // Look at the player's chest from above; on a platform, ahead along it
    // at about head height, so the boards and signs are in view.
    const lookY = 0.8 * (1 - k) + 1.5 * k
    const ahead = back + 8 * k
    look.set(-Math.sin(view.yaw) * ahead, lookY - rise, -Math.cos(view.yaw) * ahead)
    let yaw = view.yaw
    let across = back
    let up = rise
    if (shot) {
      // From the view above down to the shoulder: swing round the player
      // (the shorter way), closing in on a log scale so the long drop
      // from overhead doesn't rush the last few meters.
      const turn = Math.atan2(Math.sin(shot.yaw - yaw), Math.cos(shot.yaw - yaw))
      yaw += turn * e
      across = Math.exp(Math.log(Math.max(0.1, back)) * (1 - e) + Math.log(shot.across) * e)
      up = Math.exp(Math.log(Math.max(0.1, rise)) * (1 - e) + Math.log(shot.up) * e)
      look.normalize().multiplyScalar(1 - e).addScaledVector(shot.look, e)
    }
    const cx = f.x + Math.sin(yaw) * across
    const cy = st.ground + up
    const cz = f.y + Math.cos(yaw) * across
    if (!placed.current) {
      camera.position.set(cx, cy, cz)
      placed.current = true
    } else {
      // Quicker while talking, so the shot holds steady on them.
      const rate = 8 + 10 * e
      camera.position.x = damp(camera.position.x, cx, rate, dt)
      camera.position.y = damp(camera.position.y, cy, rate, dt)
      camera.position.z = damp(camera.position.z, cz, rate, dt)
    }
    lookAt.copy(camera.position).add(look)
    camera.lookAt(lookAt)

    if (Math.hypot(f.x - st.lastX, f.y - st.lastY) > 1 || st.lastUnder !== !!f.under) {
      st.lastX = f.x
      st.lastY = f.y
      st.lastUnder = !!f.under
      onMove(f.x, f.y, !!f.under)
    }
  })

  return (
    <group ref={root}>
      {/* soft blob shadow so the player reads even in building shade */}
      <mesh rotation-x={-Math.PI / 2} position={[0, 0.1, 0]}>
        <circleGeometry args={[0.42, 24]} />
        <meshBasicMaterial color="#000" transparent opacity={0.22} depthWrite={false} />
      </mesh>
      {/* Always the modeled person made in the creator, whatever the
          crowd is drawn as; the toy only while the model loads. */}
      <Suspense fallback={<AvatarFigure avatar={avatar} rig={rig} />}>
        <Person3D avatar={avatar} drive={() => ({ speed: s.current.speed })} />
      </Suspense>
    </group>
  )
}
