// Keyboard + on-screen d-pad input, read as a movement vector.
export type Dir = 'up' | 'down' | 'left' | 'right'

const KEYS: Record<string, Dir> = {
  ArrowUp: 'up',
  KeyW: 'up',
  ArrowDown: 'down',
  KeyS: 'down',
  ArrowLeft: 'left',
  KeyA: 'left',
  ArrowRight: 'right',
  KeyD: 'right',
}

const held = new Set<Dir>()

/** Which way the camera looks. yaw turns smoothly toward target (radians;
 *  0 = looking along the map's "up"). Q/E turn a quarter, R resets, and a
 *  right-drag on the view turns freely. */
export const view = { yaw: 0, target: 0 }
/** On a station platform the camera comes down to eye level: `amount`
 *  eases from 0 (the usual view from above) to 1 (on the platform). */
export const platformView = { on: false, amount: 0 }
/** Talking to someone: the camera comes down behind your shoulder (5 or 7
 *  o'clock) and frames their face. `amount` eases from 0 (the usual view)
 *  to 1; Player.tsx drives it, Approach.tsx turns it on and off. */
export const chatView = {
  on: false,
  amount: 0,
  /** Where the people you're talking to stand (map x, y), as they stopped. */
  people: [] as { x: number; y: number }[],
  /** Which of them is talking, to lean the framing toward them. */
  speaker: 0,
  /** 1: over your right shoulder (5 o'clock); -1: the left (7 o'clock). */
  side: 1,
  /** The shoulder in use: `side`, unless a wall is in the way there. */
  used: 1,
  /** The chat boxes' top, as a share of the screen height from the top:
   *  faces are framed in the space above. */
  uiTop: 1,
  /** The chat boxes' left and right edges, as shares of the screen width. */
  uiLeft: 0,
  uiRight: 1,
}
/** Fired on window with the shoulder in use (detail: 1 or -1) when it changes. */
export const CHAT_SIDE_EVENT = 'japango:chatside'
export const turnView = (quarters: number) => {
  view.target = Math.round(view.target / (Math.PI / 2) + quarters) * (Math.PI / 2)
}

let running = false

const press = (d: Dir) => held.add(d)
const release = (d: Dir) => held.delete(d)

if (typeof window !== 'undefined') {
  window.addEventListener('keydown', (e) => {
    if (e.target instanceof HTMLInputElement || e.target instanceof HTMLTextAreaElement) return
    if (e.code === 'ShiftLeft' || e.code === 'ShiftRight') running = true
    const d = KEYS[e.code]
    if (d) {
      e.preventDefault()
      press(d)
    }
    if (!e.repeat && e.code === 'KeyQ') turnView(-1)
    if (!e.repeat && e.code === 'KeyE') turnView(1)
    // In a chat: C swaps which shoulder the camera looks over.
    if (!e.repeat && e.code === 'KeyC' && chatView.on) chatView.side = -chatView.side
    if (!e.repeat && e.code === 'KeyR') view.target = Math.round(view.yaw / (Math.PI * 2)) * Math.PI * 2
  })
  window.addEventListener('keyup', (e) => {
    if (e.code === 'ShiftLeft' || e.code === 'ShiftRight') running = false
    const d = KEYS[e.code]
    if (d) release(d)
  })
  window.addEventListener('blur', () => {
    held.clear()
    running = false
  })
}

/** The floating thumbstick on touch screens (Thumbstick.tsx): x right, y
 *  down, length up to 1; pushed all the way out, you run. */
export const stick = { on: false, x: 0, y: 0, run: false }

/** While on: the player stands still (talking to someone, picking a reply). */
export const inputLock = { on: false }

export const input = {
  /** Unit vector in map terms (x right, y down on the unturned map), after
   *  turning screen directions by the camera's yaw. Zero when idle. */
  vector(): [number, number] {
    if (inputLock.on) return [0, 0]
    let x = (held.has('right') ? 1 : 0) - (held.has('left') ? 1 : 0)
    let y = (held.has('down') ? 1 : 0) - (held.has('up') ? 1 : 0)
    let len = Math.hypot(x, y)
    // The thumbstick, when held: its direction, and walking speed by how far
    // it's pushed (len stays 1 so the vector keeps the stick's length).
    if (!len && stick.on && Math.hypot(stick.x, stick.y) > 0.01) [x, y, len] = [stick.x, stick.y, 1]
    if (!len) return [0, 0]
    const c = Math.cos(view.yaw)
    const s = Math.sin(view.yaw)
    return [(x * c + y * s) / len, (-x * s + y * c) / len]
  },
  running: () => running || (stick.on && stick.run),
  press,
  release,
}

/** The player walks on their own along `path` (map x, y points), as in the
 *  arrival scene; `done` is called at the end. `heading` is which way the
 *  player faces when they first appear. */
export const autopilot: { path: [number, number][]; done?: () => void; heading?: number } = { path: [] }
