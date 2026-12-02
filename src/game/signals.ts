// The traffic lights: every light runs the same cycle, by the Tokyo clock,
// so the cars (traffic.ts), the people walking (life.ts), the lamps on the
// poles (Signals.tsx) and the crossing chimes (ambience.ts) all agree.
// Along a street the lights are staggered a little, a green wave.

/** Signal cycle, seconds: green, amber and all-red for the east-west
 *  streets, then the same for north-south. */
const GREEN = 28
const AMBER = 3
const ALL_RED = 3
const CYCLE = 2 * (GREEN + AMBER + ALL_RED)
/** The green man flashes for the last seconds of the cars' green, as in
 *  Japan, then turns red while the cars still have green. */
const WALK_FLASH = 7
const WALK_END = 2

function phaseTime(time: number, axis: 0 | 1, x: number) {
  let t = (time + x / 14) % CYCLE
  if (t < 0) t += CYCLE
  if (axis === 1) t = (t + CYCLE / 2) % CYCLE
  return t
}

/** 0: green, 1: amber, 2: red, for a light on a street along `axis` at x. */
export function signalState(time: number, axis: 0 | 1, x: number) {
  const t = phaseTime(time, axis, x)
  return t < GREEN ? 0 : t < GREEN + AMBER ? 1 : 2
}

/** The pedestrian light at a zebra across a street along `axis` at x:
 *  0 green man, 1 green man flashing (don't start crossing), 2 red man.
 *  The green man is lit while the cross streets have green. */
export function walkPhase(time: number, axis: 0 | 1, x: number): 0 | 1 | 2 {
  const t = phaseTime(time, axis === 0 ? 1 : 0, x)
  return t < GREEN - WALK_FLASH - WALK_END ? 0 : t < GREEN - WALK_END ? 1 : 2
}

/** Whether the green man is lit (steady) at a zebra across a street along
 *  `axis` at x. */
export function walkSignal(time: number, axis: 0 | 1, x: number) {
  return walkPhase(time, axis, x) === 0
}

/** A signal-controlled zebra: its two ends and the road it crosses. */
export interface PedCrossing {
  ax: number
  ay: number
  bx: number
  by: number
  axis: 0 | 1
  px: number
}

/** Signal-controlled zebras of the loaded tiles, for the crossing chimes. */
export const pedSignals: PedCrossing[] = []
