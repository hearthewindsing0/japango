import { useEffect, useState } from 'react'
import { CompassStrip, type CompassMark } from '../ui'
import { view } from './input'
import type { Discovery } from './map'

/**
 * The clean screen's map: a compass strip along the top that shows while
 * you walk, with north and the stamps you haven't got yet (the nearest
 * few) sliding across it as you turn. The full map is in the menu (M).
 */
export function Compass({ focus, marks, visible }: { focus: { current: { x: number; y: number } }; marks: Discovery[]; visible: boolean }) {
  const [state, setState] = useState({ heading: 0, x: 0, y: 0 })
  useEffect(() => {
    if (!visible) return
    let raf = 0
    let last = 0
    const tick = (t: number) => {
      raf = requestAnimationFrame(tick)
      if (t - last < 66) return
      last = t
      const f = focus.current
      // Screen-up on the map is bearing -yaw (see input.ts vector()).
      const heading = -view.yaw
      setState((s) => (Math.abs(s.heading - heading) < 0.002 && Math.abs(s.x - f.x) < 0.2 && Math.abs(s.y - f.y) < 0.2 ? s : { heading, x: f.x, y: f.y }))
    }
    raf = requestAnimationFrame(tick)
    return () => cancelAnimationFrame(raf)
  }, [visible, focus])
  const near: CompassMark[] = marks
    .map((d) => ({ d, dist: Math.hypot(d.x - state.x, d.y - state.y) }))
    .sort((a, b) => a.dist - b.dist)
    .slice(0, 3)
    .map(({ d, dist }) => ({ id: d.id, bearing: Math.atan2(d.x - state.x, -(d.y - state.y)), icon: '🎴', label: d.ja, dist }))
  return <CompassStrip heading={state.heading} marks={near} visible={visible} width={Math.min(420, Math.round(innerWidth * 0.6))} />
}
