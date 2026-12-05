// Loads the map's tiles around the player as they walk, nearest first, and
// lets go of tiles that are far behind. Tiles are queries (tileQuery): a
// tile let go of stays cached for a minute, and the ring just beyond reach
// is prefetched, the side the player is heading first, so walking on never
// waits for a fetch.
import { useEffect, useRef, useState } from 'react'
import { queryClient } from '../query/client'
import { tileQuery } from '../query/queries'
import { tileKey, type GameMap, type MapTile } from './map'

/** Tiles within this many meters of the player are loaded. */
const NEAR = 320
/** ...and kept until they're this much further away, so walking back and
 *  forth over an edge doesn't reload them. */
const KEEP = 200
const PARALLEL = 4
/** Tiles this much beyond reach are fetched ahead of time (not unpacked
 *  into the world until the player gets near). */
const AHEAD = 256

const loadTile = (map: GameMap, col: number, row: number) => queryClient.fetchQuery(tileQuery(map, col, row))

/** Distance from a point to a tile's square (0 inside it). */
function distToTile(map: GameMap, col: number, row: number, x: number, y: number) {
  const x0 = col * map.tile
  const y0 = row * map.tile
  const dx = Math.max(x0 - x, 0, x - (x0 + map.tile))
  const dy = Math.max(y0 - y, 0, y - (y0 + map.tile))
  return Math.hypot(dx, dy)
}

const loadRadius = (distance: number) => Math.max(NEAR, distance * 3)

/** Loads every tile within reach of a point; resolves when they're in. */
export async function loadAround(map: GameMap, x: number, y: number, distance: number) {
  const r = loadRadius(distance)
  await Promise.all(
    map.index
      .filter(([c, rw]) => !map.tiles.has(tileKey(c, rw)) && distToTile(map, c, rw, x, y) <= r)
      .map(async ([c, rw]) => map.tiles.set(tileKey(c, rw), await loadTile(map, c, rw))),
  )
}

/** Keeps the tiles around the player loaded. Returns the loaded tiles, as
 *  a new array whenever one comes or goes. */
export function useTileStream(map: GameMap | null, focus: { current: { x: number; y: number } }, distance: number) {
  const [tiles, setTiles] = useState<MapTile[]>(() => (map ? [...map.tiles.values()] : []))
  const dist = useRef(distance)
  dist.current = distance

  useEffect(() => {
    if (!map) return
    setTiles([...map.tiles.values()])
    let alive = true
    const loading = new Set<string>()
    const failed = new Map<string, number>() // key → when to try again
    const ahead = new Set<string>()
    let last = { ...focus.current }
    const tick = () => {
      const { x, y } = focus.current
      // Which way they're going (per tick), to prefetch that side first.
      const vx = x - last.x
      const vy = y - last.y
      last = { x, y }
      const r = loadRadius(dist.current)
      let changed = false
      // Let go of far tiles.
      for (const t of map.tiles.values())
        if (distToTile(map, t.col, t.row, x, y) > r + KEEP) {
          map.tiles.delete(t.key)
          changed = true
        }
      if (changed) setTiles([...map.tiles.values()])
      // Fetch missing near ones, nearest first.
      const want = map.index
        .map(([c, rw]) => ({ c, rw, key: tileKey(c, rw), d: distToTile(map, c, rw, x, y) }))
        .filter((t) => t.d <= r && !map.tiles.has(t.key) && !loading.has(t.key) && (failed.get(t.key) ?? 0) < Date.now())
        .sort((a, b) => a.d - b.d)
      for (const t of want.slice(0, Math.max(0, PARALLEL - loading.size))) {
        loading.add(t.key)
        loadTile(map, t.c, t.rw)
          .then((tile) => {
            if (!alive) return
            map.tiles.set(t.key, tile)
            setTiles([...map.tiles.values()])
          })
          .catch(() => failed.set(t.key, Date.now() + 5000))
          .finally(() => loading.delete(t.key))
      }
      // With nothing else loading, fetch the next ring ahead of time.
      if (loading.size) return
      const moving = Math.hypot(vx, vy) > 0.05
      const next = map.index
        .map(([c, rw]) => {
          const key = tileKey(c, rw)
          const d = distToTile(map, c, rw, x, y)
          // Tiles in front count as nearer.
          const cx = (c + 0.5) * map.tile - x
          const cy = (rw + 0.5) * map.tile - y
          const front = moving ? (cx * vx + cy * vy) / (Math.hypot(cx, cy) * Math.hypot(vx, vy) || 1) : 0
          return { c, rw, key, d, score: d - front * AHEAD * 0.5 }
        })
        .filter((t) => t.d > r && t.d <= r + AHEAD && !ahead.has(t.key) && !map.tiles.has(t.key))
        .sort((a, b) => a.score - b.score)
        .slice(0, 2)
      for (const t of next) {
        ahead.add(t.key)
        void queryClient.prefetchQuery(tileQuery(map, t.c, t.rw)).finally(() => {
          // Prefetched tiles expire after a minute unused; fetch again later.
          setTimeout(() => ahead.delete(t.key), 50_000)
        })
      }
    }
    tick()
    const id = setInterval(tick, 400)
    return () => {
      alive = false
      clearInterval(id)
    }
  }, [map, focus])
  return tiles
}
