import { useEffect, useState } from 'react'
import { stick, turnView } from './input'

const R = 56 // how far the knob travels, in CSS px

/**
 * Touch controls for the clean screen, with nothing drawn until you touch:
 * put a thumb down anywhere on the left half and a stick appears under it
 * (push to the rim to run); swipe left or right on the right half to turn
 * the view a quarter. Taps on buttons, bubbles and windows pass through.
 */
export function Thumbstick({ enabled }: { enabled: boolean }) {
  const [knob, setKnob] = useState<{ ox: number; oy: number; x: number; y: number } | null>(null)
  useEffect(() => {
    if (!enabled) return
    let id: number | null = null
    let origin = { x: 0, y: 0 }
    let swipe: { id: number; x: number; y: number; t: number } | null = null
    const ui = (t: EventTarget | null) => t instanceof Element && !!t.closest('button, a, input, textarea, select, [role=dialog], [data-ui]')
    // Fingers on the screen: a second one means a pinch or twist (App.tsx),
    // so the stick lets go and no swipe counts.
    const fingers = new Set<number>()
    const down = (e: PointerEvent) => {
      if (e.pointerType === 'mouse') return
      fingers.add(e.pointerId)
      if (fingers.size > 1) {
        swipe = null
        if (id !== null) {
          id = null
          stick.on = false
          stick.x = stick.y = 0
          stick.run = false
          setKnob(null)
        }
        return
      }
      if (ui(e.target)) return
      if (e.clientX < innerWidth / 2 && id === null) {
        id = e.pointerId
        origin = { x: e.clientX, y: e.clientY }
        stick.on = true
        stick.x = stick.y = 0
        setKnob({ ox: origin.x, oy: origin.y, x: 0, y: 0 })
      } else if (e.clientX >= innerWidth / 2) swipe = { id: e.pointerId, x: e.clientX, y: e.clientY, t: performance.now() }
    }
    const move = (e: PointerEvent) => {
      if (e.pointerId !== id) return
      let dx = e.clientX - origin.x
      let dy = e.clientY - origin.y
      const d = Math.hypot(dx, dy)
      // Past the rim, the stick follows your thumb (it never runs out).
      if (d > R * 1.4) {
        origin = { x: e.clientX - (dx / d) * R * 1.4, y: e.clientY - (dy / d) * R * 1.4 }
        dx = e.clientX - origin.x
        dy = e.clientY - origin.y
      }
      const k = Math.min(1, d / R)
      const n = d > 8 ? k / Math.max(d, 1e-6) : 0
      stick.x = dx * n
      stick.y = dy * n
      stick.run = d > R * 1.15
      setKnob({ ox: origin.x, oy: origin.y, x: (dx / Math.max(d, 1)) * Math.min(d, R), y: (dy / Math.max(d, 1)) * Math.min(d, R) })
    }
    const up = (e: PointerEvent) => {
      fingers.delete(e.pointerId)
      if (e.pointerId === id) {
        id = null
        stick.on = false
        stick.x = stick.y = 0
        stick.run = false
        setKnob(null)
      }
      if (swipe && e.pointerId === swipe.id) {
        const dx = e.clientX - swipe.x
        const dy = e.clientY - swipe.y
        if (Math.abs(dx) > 50 && Math.abs(dx) > Math.abs(dy) * 1.5 && performance.now() - swipe.t < 700) turnView(dx > 0 ? -1 : 1)
        swipe = null
      }
    }
    window.addEventListener('pointerdown', down)
    window.addEventListener('pointermove', move)
    window.addEventListener('pointerup', up)
    window.addEventListener('pointercancel', up)
    return () => {
      window.removeEventListener('pointerdown', down)
      window.removeEventListener('pointermove', move)
      window.removeEventListener('pointerup', up)
      window.removeEventListener('pointercancel', up)
      stick.on = false
      stick.x = stick.y = 0
    }
  }, [enabled])
  if (!knob) return null
  return (
    <div className="pointer-events-none fixed z-10" style={{ left: knob.ox, top: knob.oy }} aria-hidden>
      <div className="absolute -translate-x-1/2 -translate-y-1/2 rounded-full border-2 border-white/45 bg-black/15" style={{ width: R * 2, height: R * 2 }} />
      <div className="absolute size-14 -translate-x-1/2 -translate-y-1/2 rounded-full bg-white/75 shadow-[0_2px_8px_rgb(0_0_0/0.35)]" style={{ left: knob.x, top: knob.y }} />
    </div>
  )
}
