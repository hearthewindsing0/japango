import { useFrame } from '@react-three/fiber'
import { useLayoutEffect, useMemo, useRef } from 'react'
import * as THREE from 'three'
import { groundAt, type GameMap, type MapTile } from './map'

const HOVER = 2.8

/** Floating gold gems over discoveries (grey once found). */
export function Discoveries({ map, tiles, found }: { map: GameMap; tiles: MapTile[]; found: Set<string> }) {
  const items = useMemo(() => map.discoveries ?? [], [map])
  const mesh = useRef<THREE.InstancedMesh>(null)
  const geo = useMemo(() => new THREE.OctahedronGeometry(0.35, 0).scale(1, 1.5, 1), [])
  // Heights are known once the tile under each marker has loaded.
  // eslint-disable-next-line react-hooks/exhaustive-deps
  const bases = useMemo(() => items.map((d) => groundAt(map, d.x, d.y) + HOVER), [map, tiles, items])
  const m = useMemo(() => new THREE.Matrix4(), [])
  const q = useMemo(() => new THREE.Quaternion(), [])
  const up = useMemo(() => new THREE.Vector3(0, 1, 0), [])
  const p = useMemo(() => new THREE.Vector3(), [])
  const s = useMemo(() => new THREE.Vector3(1, 1, 1), [])

  useLayoutEffect(() => {
    const c = new THREE.Color()
    items.forEach((d, i) => {
      c.set(found.has(d.id) ? '#9aa7b8' : '#ffc94d')
      mesh.current?.setColorAt(i, c)
    })
    if (mesh.current?.instanceColor) mesh.current.instanceColor.needsUpdate = true
  }, [items, found])

  useFrame((state) => {
    const im = mesh.current
    if (!im) return
    const t = state.clock.elapsedTime
    items.forEach((d, i) => {
      q.setFromAxisAngle(up, t * 1.2 + i)
      p.set(d.x, bases[i] + Math.sin(t * 2 + i) * 0.15, d.y)
      m.compose(p, q, s)
      im.setMatrixAt(i, m)
    })
    im.instanceMatrix.needsUpdate = true
  })

  useLayoutEffect(() => () => geo.dispose(), [geo])
  if (!items.length) return null
  return (
    <instancedMesh ref={mesh} args={[geo, undefined, items.length]} frustumCulled={false} castShadow>
      <meshLambertMaterial emissive="#5a3d00" />
    </instancedMesh>
  )
}
