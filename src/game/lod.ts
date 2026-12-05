// How far from the player the small stuff is drawn: facade parts (AC units,
// balconies, roof tanks) and the crowd. Past this the fog has mostly eaten
// them anyway, and drawing them all is what ran phones out of memory and
// triangles (100k+ facade parts and ~1,400 people over the loaded tiles).
//
// World keeps `near` up to date; anything that culls by it repacks its
// instances when `version` changes (the player moved a few meters or the
// camera zoomed), not every frame.
import { LENS } from './Player'

export const near = {
  x: 0,
  y: 0,
  /** Radius, in meters, of what gets drawn. */
  r: 140,
  /** Bumped whenever x, y or r moved enough to repack. */
  version: 0,
}

/** Fog starts at distance * LENS * 2.2 (App.tsx); detail goes a bit past it. */
const REACH = 2.6
/** Smallest radius, so zooming right in still shows the block around you. */
const MIN_R = 90
/** Largest: zoomed right out, an AC unit or a person 200 m off is a pixel or
 *  two, and drawing the whole map's worth (160k parts) is too much. */
const MAX_R = 200
/** Repack after walking this far. */
const STEP = 8

export function updateNear(x: number, y: number, distance: number) {
  const r = Math.min(MAX_R, Math.max(MIN_R, distance * LENS * REACH))
  if (Math.hypot(x - near.x, y - near.y) < STEP && Math.abs(r - near.r) < 4) return
  near.x = x
  near.y = y
  near.r = r
  near.version++
}

/** Whether a point is in reach, with an extra margin. */
export const inReach = (x: number, y: number, margin = 0) => (x - near.x) ** 2 + (y - near.y) ** 2 < (near.r + margin) ** 2
