// Where people stand in a place: shared by the casts (casts.ts), the
// station staff and RoomPeople.tsx, which draws them.
import type { Look } from '../character'
import type { Interior } from '../interior'
import type { Role } from '../passersby'
import { inPoly } from '../station'

/** Someone in a place, in map meters. */
export interface Figure {
  /** Unique within the place. */
  key: string
  x: number
  y: number
  z: number
  /** Which way they face (map x, y) when nobody's talking to them. */
  fx: number
  fy: number
  look: Look
  role: Role
  female: boolean
  /** Those with the same group are out together. */
  group?: string
  /** Their job, where it isn't the role's usual one. */
  job?: string
}

/** Turn local (a, b) meters from a place's door into map meters. */
export function placeFrame(p: { x: number; y: number; ux: number; uy: number }) {
  const len = Math.hypot(p.ux, p.uy) || 1
  const ux = p.ux / len
  const uy = p.uy / len
  return (a: number, b: number): [number, number] => [p.x + a * ux - b * uy, p.y + a * uy + b * ux]
}

/** Standing room: on the floor and clear of the counters and shelves. */
export function standable(it: Interior, x: number, y: number, r = 0.3) {
  if (!it.floors.some((f) => inPoly(f.p, x, y))) return false
  return !it.blocks.some((b) => {
    const dx = x - b.x
    const dy = y - b.y
    return Math.abs(dx * b.ax + dy * b.ay) <= b.hl + r && Math.abs(-dx * b.ay + dy * b.ax) <= b.hd + r
  })
}

