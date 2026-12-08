import { useFrame } from '@react-three/fiber'
import { useEffect, useRef, useState } from 'react'
import * as THREE from 'three'
import { cellAt, groundAt, type GameMap } from '../map'
import { T } from '../tiles'
import type { Interior } from '../interior'
import { castOf } from '../interiors/casts'
import { standable } from '../interiors/people'
import { Person } from '../interiors/RoomPeople'
import { lifeLive, streetLive } from '../life'
import type { Focus } from '../World'
import { ARCS, checkMissed, liveBeat, useStory } from './engine'
import { storyLook, storyPerson } from './people'
import type { Spot } from './types'

// The people in the stories, where their beat happens and only while it
// does (Linh outside the 7-Eleven on her break, at her Starbucks table on
// the study date). Talkable like everyone else; Approach.tsx plays the
// beat when you walk up.

interface Here {
  id: string
  x: number
  y: number
  z: number
  fx: number
  fy: number
  inside: boolean
}

const WALK = new Set<number>([T.SIDEWALK, T.FOOTWAY])

/** The sidewalk nearest a place's point, and which way faces away from it. */
function outside(map: GameMap, x: number, y: number): [number, number, number, number] | null {
  for (let r = 1; r <= 16; r += 0.5) {
    const n = Math.max(8, Math.round(r * 6))
    for (let i = 0; i < n; i++) {
      const a = (i / n) * Math.PI * 2
      const px = x + Math.cos(a) * r
      const py = y + Math.sin(a) * r
      // A little way onto the sidewalk, not on the very edge of the building.
      const qx = px + Math.cos(a) * 0.8
      const qy = py + Math.sin(a) * 0.8
      if (WALK.has(cellAt(map, px, py)) && WALK.has(cellAt(map, qx, qy))) return [qx, qy, Math.cos(a), Math.sin(a)]
    }
  }
  return null
}

/** Across the table from the café's two friends' first seat. */
function inSpot(it: Interior): [number, number, number, number] | null {
  const f = castOf(it).find((c) => c.key === 'friend-1')
  if (!f) return null
  const x = f.x + 2 * f.fx
  const y = f.y + 2 * f.fy
  return standable(it, x, y, 0.15) ? [x, y, -f.fx, -f.fy] : [f.x, f.y, f.fx, f.fy]
}

function locate(map: GameMap, interiors: Interior[], at: Spot): Omit<Here, 'id'> | null {
  if (at.inside) {
    const it = interiors.find((i) => i.id === at.inside)
    const s = it && inSpot(it)
    return s && it ? { x: s[0], y: s[1], z: it.z, fx: s[2], fy: s[3], inside: true } : null
  }
  const p = map.places?.find((q) => q.id === at.place)
  const s = p && outside(map, p.x, p.y)
  return s ? { x: s[0], y: s[1], z: groundAt(map, s[0], s[1]), fx: s[2], fy: s[3], inside: false } : null
}

const yaw = (x: number, y: number) => Math.atan2(x, y)

export function StoryPeople({ map, interiors, focus }: { map: GameMap; interiors: Interior[]; focus: React.RefObject<Focus> }) {
  const loaded = useStory((s) => s.loaded)
  const v = useStory((s) => s.arcs)
  const [here, setHere] = useState<Here[]>([])
  const hereRef = useRef(here)
  useEffect(() => {
    hereRef.current = here
  }, [here])
  // When each last talked to you: they stay a minute after, not vanish.
  const talked = useRef(new Map<string, number>())
  // Who's where, checked every few seconds (beats open and close with the
  // Tokyo clock; tiles load as you walk).
  useEffect(() => {
    if (!loaded) return
    const tick = () => {
      checkMissed()
      const out: Here[] = []
      for (const arc of ARCS) {
        const b = liveBeat(arc)
        // Someone you're talking to (or just were) stays put even if their
        // beat just ended.
        if (lifeLive.paused.has(arc.person)) talked.current.set(arc.person, Date.now())
        const stay = Date.now() - (talked.current.get(arc.person) ?? 0) < 60_000
        const spot = b && locate(map, interiors, b.at)
        const old = hereRef.current.find((h) => h.id === arc.person)
        if (stay && old) out.push(old)
        else if (spot) out.push({ id: arc.person, ...spot })
      }
      setHere((prev) => (JSON.stringify(prev) === JSON.stringify(out) ? prev : out))
    }
    tick()
    const t = window.setInterval(tick, 3000)
    return () => window.clearInterval(t)
  }, [loaded, v, map, interiors])

  useEffect(() => {
    const list = here.map((h) => ({ id: h.id, x: h.x, y: h.y, z: h.inside ? h.z : undefined, walking: false, person: () => storyPerson(h.id)! }))
    streetLive.set('story', () => list)
    return () => void streetLive.delete('story')
  }, [here])

  const refs = useRef<(THREE.Group | null)[]>([])
  useFrame(() => {
    const p = focus.current
    here.forEach((h, i) => {
      const g = refs.current[i]
      if (!g) return
      g.visible = h.inside ? !!p.under && h.z <= (p.z ?? 0) + 1.2 : true
      const talking = lifeLive.paused.has(h.id)
      const want = talking ? yaw(p.x - h.x, p.y - h.y) : yaw(h.fx, h.fy)
      const d = want - g.rotation.y
      g.rotation.y += Math.atan2(Math.sin(d), Math.cos(d)) * 0.08
    })
  })
  return (
    <>
      {here.map((h, i) => (
        <Person key={h.id} look={storyLook(h.id, !h.inside)} position={[h.x, h.z, h.y]} face={yaw(h.fx, h.fy)} refCb={(g) => void (refs.current[i] = g)} />
      ))}
    </>
  )
}
