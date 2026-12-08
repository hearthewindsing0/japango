import { useEffect, useState } from 'react'

// The game screen stays out of the way: nothing is on screen while you
// walk; where you are shows as a street sign that fades; signs and
// discoveries wait to be read; overheard talk shows when you stop to
// listen; everything else lives in the pull-down menu.

/**
 * True once the player has stood still for `ms`: you stop to listen in on
 * people talking, and walking on lets them go.
 */
export function useStill(focus: { current: { x: number; y: number } }, ms = 1200, enabled = true): boolean {
  const [still, setStill] = useState(false)
  useEffect(() => {
    if (!enabled) {
      setStill(false)
      return
    }
    let last = { x: focus.current.x, y: focus.current.y }
    let since = performance.now()
    const id = window.setInterval(() => {
      const f = focus.current
      const now = performance.now()
      if (Math.hypot(f.x - last.x, f.y - last.y) > 0.15) {
        last = { x: f.x, y: f.y }
        since = now
        setStill(false)
      } else if (now - since >= ms) setStill(true)
    }, 200)
    return () => window.clearInterval(id)
  }, [focus, ms, enabled])
  return still
}
