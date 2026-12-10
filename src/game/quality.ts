// A lighter render budget for phones and tablets (and low-memory
// computers): their GPUs share a few GB with everything else, and iOS kills
// a tab that takes too much.
const nav = typeof navigator === 'undefined' ? null : (navigator as Navigator & { deviceMemory?: number })
const coarse = typeof matchMedia !== 'undefined' && matchMedia('(pointer: coarse)').matches
// ?quality=low or ?quality=high forces it, for testing.
const forced = typeof location === 'undefined' ? null : new URLSearchParams(location.search).get('quality')

export const LOW_POWER = forced ? forced === 'low' : coarse || (nav?.deviceMemory ?? 8) <= 4

// ?crowd=1.5 overrides the crowd density, for testing.
const crowdParam = typeof location === 'undefined' ? null : Number(new URLSearchParams(location.search).get('crowd')) || null

export const QUALITY = LOW_POWER
  ? {
      /** Highest device pixel ratio drawn (phones are often 3). */
      maxDpr: 1.5,
      /** Shadow map size. */
      shadowMap: 1024,
      /** drei SoftShadows (PCSS): many shadow-map reads per pixel. */
      softShadows: false,
      /** How many passers-by a full street holds, times the phone count
       *  (Crowd.tsx: one walker per 25 m of busy sidewalk). */
      crowd: crowdParam ?? 1,
    }
  : // Desktops draw a properly busy street: one walker per 10 m at peak.
    { maxDpr: 2, shadowMap: 2048, softShadows: true, crowd: crowdParam ?? 2.5 }
