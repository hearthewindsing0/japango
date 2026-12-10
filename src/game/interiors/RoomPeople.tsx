import { useFrame } from '@react-three/fiber'
import { useEffect, useRef } from 'react'
import * as THREE from 'three'
import type { Look } from '../character'
import { Person as StreetPerson, type PersonState } from '../Talkers'
import { lifeLive, streetLive, type LifePerson } from '../life'
import { hashId, roomPerson } from '../passersby'
import type { Figure } from './people'
import type { Focus } from '../World'

// The people standing about in a place you can walk into (and the station
// staff): drawn like everyone else, and each someone you can walk up to and
// talk to (Approach.tsx), like the people on the street.

/** One person standing still, drawn like everyone else: modeled up close,
 *  the simple chibi build farther off (Talkers.tsx Person). `id` is who
 *  they are (lifeLive), so they talk and make faces in a chat. */
export function Person({ look, position, face, refCb, id, female }: { look: Look; position: [number, number, number]; face: number; refCb?: (g: THREE.Group | null) => void; id?: string; female?: boolean }) {
  const state = (): PersonState => {
    if (!id || !lifeLive.paused.has(id)) return null
    const sp = lifeLive.speaking
    return sp?.outing === 'player' && sp.person === id ? 'speak' : 'listen'
  }
  return (
    <group position={position} rotation-y={face} ref={refCb}>
      <StreetPerson look={look} phase={0} rain={false} state={state} id={id} female={female ?? look.longHair} />
    </group>
  )
}

const yaw = (x: number, y: number) => Math.atan2(x, y)

/** Draws `figures` and makes them talkable, under the streetLive key `src`.
 *  Whoever you're talking to turns to you, then back. */
export function RoomPeople({ src, figures, focus }: { src: string; figures: Figure[]; focus: React.RefObject<Focus> }) {
  useEffect(() => {
    const list = figures.map((f) => {
      const id = `${src}:${f.key}`
      let person: LifePerson | null = null
      return { id, x: f.x, y: f.y, z: f.z, walking: false, group: f.group && `${src}:${f.group}`, person: () => (person ??= roomPerson(id, hashId(id), f.look, f.role, f.female, undefined, f.job)) }
    })
    streetLive.set(src, () => list)
    return () => {
      streetLive.delete(src)
    }
  }, [src, figures])
  const refs = useRef<(THREE.Group | null)[]>([])
  useFrame(() => {
    const p = focus.current
    figures.forEach((f, i) => {
      const g = refs.current[i]
      if (!g) return
      // Hidden on floors above you, like the station floors.
      g.visible = f.z <= (p.z ?? 0) + 1.2
      const talking = lifeLive.paused.has(`${src}:${f.key}`)
      const want = talking ? yaw(p.x - f.x, p.y - f.y) : yaw(f.fx, f.fy)
      const d = want - g.rotation.y
      g.rotation.y += Math.atan2(Math.sin(d), Math.cos(d)) * 0.08
    })
  })
  return (
    <>
      {figures.map((f, i) => (
        <Person key={f.key} id={`${src}:${f.key}`} female={f.female} look={f.look} position={[f.x, f.z, f.y]} face={yaw(f.fx, f.fy)} refCb={(g) => void (refs.current[i] = g)} />
      ))}
    </>
  )
}
