import { useEffect, useState } from 'react'

// The clean screen, the default HUD: it stays out of the
// way. Nothing is on screen while you walk; where you are shows as a banner
// that fades; signs and discoveries wait to be read; overheard talk shows
// when you stop to listen; everything else lives in one phone menu.
// ?ui=classic (or the link in the menu) brings back the old screen with the
// hotbar and minimap; ?ui=clean returns. The choice is remembered in this
// browser.

const KEY = 'nakanaka.ui'

function initial(): boolean {
  try {
    const q = new URLSearchParams(location.search).get('ui')
    if (q === 'clean' || q === 'classic') localStorage.setItem(KEY, q)
    return localStorage.getItem(KEY) !== 'classic'
  } catch {
    return true
  }
}

/** Which screen to show, and a switch for the menu. */
export function useCleanUi(): [boolean, (on: boolean) => void] {
  const [on, setOn] = useState(initial)
  return [
    on,
    (next) => {
      setOn(next)
      try {
        localStorage.setItem(KEY, next ? 'clean' : 'classic')
      } catch {
        // Only for this visit; fine.
      }
    },
  ]
}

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
