// What sort of building a map footprint is, guessed from its size and
// height, so ordinary blocks get the look of the Tokyo buildings they stand
// for: glass office towers, banded office blocks, apartment blocks
// (マンション) with balconies, narrow tenant buildings (雑居ビル) hung with
// signs, and low shops and houses. Shared by the wall shader (window style,
// geometry.ts) and the facade details (facades.ts), so both agree.

type Flat = number[]

export type BuildingKind = 'low' | 'tower' | 'office' | 'mansion' | 'zakkyo' | 'plain'

/** Window style per kind, as the wall shader reads it (aStyle). */
export const STYLE: Record<BuildingKind, number> = { plain: 0, low: 0, office: 1, mansion: 2, tower: 3, zakkyo: 4 }

/** A stable number per building: the same wherever the building is drawn
 *  (buildings that cross a tile edge are drawn by both tiles). */
export function buildingHash(p: Flat) {
  let h = Math.imul(Math.round(p[0] * 10), 73856093) ^ Math.imul(Math.round(p[1] * 10), 19349663)
  h = Math.imul(h ^ (h >>> 15), 2246822519)
  h = Math.imul(h ^ (h >>> 13), 3266489917)
  return (h ^ (h >>> 16)) >>> 0
}

export function footprintArea(p: Flat) {
  let s = 0
  const n = p.length >> 1
  for (let i = 0; i < n; i++) {
    const j = (i + 1) % n
    s += p[2 * i] * p[2 * j + 1] - p[2 * j] * p[2 * i + 1]
  }
  return Math.abs(s / 2)
}

export function buildingKind(b: { p: Flat; h: number }): BuildingKind {
  const area = footprintArea(b.p)
  const r = buildingHash(b.p) % 100
  if (b.h < 5) return 'low'
  if (area > 2500 || (b.h >= 14 && area > 900)) return 'tower'
  if (area > 750) return r < 30 ? 'mansion' : 'office'
  // Tenant buildings are the narrow, tall ones; small low ones are mostly
  // houses and little shops; the middling ones mostly flats.
  if (area < 320 && b.h >= 8) return r < 65 ? 'zakkyo' : r < 88 ? 'mansion' : 'plain'
  if (area < 320) return r < 55 ? 'plain' : r < 80 ? 'mansion' : 'zakkyo'
  return r < 55 ? 'mansion' : r < 80 ? 'plain' : 'zakkyo'
}

/** A seeded random number generator (0..1). */
export function seeded(seed: number) {
  let s = seed >>> 0 || 1
  return () => {
    s = (Math.imul(s, 1664525) + 1013904223) >>> 0
    return s / 4294967296
  }
}
