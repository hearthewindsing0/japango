// A lighter render budget for phones and tablets (and low-memory
// computers): their GPUs share a few GB with everything else, and iOS kills
// a tab that takes too much.
const nav = typeof navigator === 'undefined' ? null : (navigator as Navigator & { deviceMemory?: number })
const coarse = typeof matchMedia !== 'undefined' && matchMedia('(pointer: coarse)').matches
// ?quality=low or ?quality=high forces it, for testing.
const forced = typeof location === 'undefined' ? null : new URLSearchParams(location.search).get('quality')

export const LOW_POWER = forced ? forced === 'low' : coarse || (nav?.deviceMemory ?? 8) <= 4

export const QUALITY = LOW_POWER
  ? {
      /** Highest device pixel ratio drawn (phones are often 3). */
      maxDpr: 1.5,
      /** Shadow map size. */
      shadowMap: 1024,
      /** drei SoftShadows (PCSS): many shadow-map reads per pixel. */
      softShadows: false,
    }
  : { maxDpr: 2, shadowMap: 2048, softShadows: true }
