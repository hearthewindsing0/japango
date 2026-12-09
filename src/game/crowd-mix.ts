// Who is out on the street, and how many, by the hour.
//
// Roppongi changes completely through a day: almost empty at dawn but for
// joggers, the last of the night's drinkers waiting for the first train and
// the hosts going home; office workers pouring out of the station at 8:30;
// a lunch rush; school kids at 8 and again after class; shoppers and
// sightseers through the afternoon, more at weekends; then after dark the
// people going out, the bar staff and touts, and on a Friday or Saturday a
// street that's busier at 1 a.m. than at noon.
//
// Each kind of person has an hour-by-hour count for a busy Roppongi
// sidewalk on a weekday and on a weekend or holiday (how many of them are
// out walking, not inside). Their sum is how full the street is; their
// shares are who you meet. The measured people-flow data (people-flow.ts)
// says how busy each place is compared with Roppongi Crossing, and whether
// it leans to offices or to homes, which tips the mix there.
//
// Nobody here is anonymous: Crowd.tsx gives each walker a kind, a look that
// fits it, and passersby.ts makes them a person of that kind.
import type { Look } from './character'
import { peopleAt, type FlowTime, type PeopleFlow } from './people-flow'

export type CrowdKind = 'office' | 'pupil' | 'young' | 'visitor' | 'nightlife' | 'nightWorker' | 'earlyBird' | 'worker' | 'resident'

export interface KindSpec {
  /** What they are, for people reading the code and the debug readout. */
  label: string
  /** Out walking at each hour 0-23 on a weekday, and on a weekend or
   *  public holiday. Units: people on a busy Roppongi sidewalk, where the
   *  busiest hours of a big night add up to about PEAK. */
  weekday: number[]
  holiday: number[]
  /** Night people: their count follows the night of the week (NIGHTS). */
  night?: number
  /** How much rain keeps them in (1 = not at all). */
  rain: number
  /** Who they are (passersby.ts). */
  age: [number, number]
  female: number
  jobs: string[]
  busy: number
  /** Walking speed, m/s. */
  speed: [number, number]
}

// The hour-by-hour counts. Read across: midnight first.
//                  0   1   2   3   4   5   6   7   8   9  10  11  12  13  14  15  16  17  18  19  20  21  22  23
export const KINDS: Record<CrowdKind, KindSpec> = {
  office: {
    label: 'office workers: salarymen and office staff, suits and office wear',
    weekday: [12, 4, 1, 1, 0, 0, 2, 12, 34, 24, 9, 11, 30, 24, 8, 8, 9, 12, 22, 24, 17, 14, 14, 16],
    holiday: [3, 1, 0, 0, 0, 0, 0, 1, 3, 3, 2, 3, 5, 4, 2, 2, 2, 3, 4, 4, 3, 3, 3, 3],
    night: 0.25,
    rain: 0.95,
    age: [23, 62],
    female: 0.4,
    jobs: ['office worker', 'sales rep', 'software engineer', 'accountant', 'marketing planner', 'bank clerk', 'consultant', 'lawyer', 'HR coordinator', 'trading company employee'],
    busy: 0.3,
    speed: [1.35, 1.7],
  },
  pupil: {
    label: 'school kids in uniform, to school and home after club or cram school',
    weekday: [0, 0, 0, 0, 0, 0, 0, 4, 10, 2, 0, 0, 0, 0, 1, 4, 6, 5, 3, 1, 0, 0, 0, 0],
    holiday: [0, 0, 0, 0, 0, 0, 0, 0, 1, 2, 2, 2, 2, 2, 3, 3, 3, 2, 1, 0, 0, 0, 0, 0],
    rain: 0.9,
    age: [15, 18],
    female: 0.5,
    jobs: ['high school student'],
    busy: 0.2,
    speed: [1.2, 1.6],
  },
  young: {
    label: 'students and young people hanging out, on the way to part-time jobs',
    weekday: [6, 3, 1, 0, 0, 0, 0, 1, 2, 3, 4, 6, 8, 8, 8, 9, 10, 11, 12, 12, 11, 10, 9, 8],
    holiday: [8, 4, 2, 1, 0, 0, 0, 0, 1, 3, 6, 10, 13, 14, 15, 15, 15, 15, 15, 14, 13, 12, 11, 10],
    night: 0.3,
    rain: 0.7,
    age: [18, 27],
    female: 0.55,
    jobs: ['university student', 'vocational school student', 'part-time worker', 'university student'],
    busy: 0.05,
    speed: [1.0, 1.4],
  },
  visitor: {
    label: 'shoppers, couples and sightseers from elsewhere in Japan, for the Hills, Midtown and the museums',
    weekday: [0, 0, 0, 0, 0, 0, 0, 0, 1, 4, 8, 12, 14, 14, 13, 12, 11, 10, 9, 7, 5, 3, 1, 0],
    holiday: [1, 0, 0, 0, 0, 0, 0, 0, 2, 8, 16, 24, 28, 28, 27, 26, 24, 21, 18, 14, 10, 6, 3, 1],
    rain: 0.55,
    age: [20, 72],
    female: 0.55,
    jobs: ['tourist from Osaka', 'tourist from Fukuoka', 'tourist from Sendai', 'office worker on a day off', 'homemaker', 'retiree', 'university student', 'nurse on a day off'],
    busy: 0.05,
    speed: [0.95, 1.3],
  },
  nightlife: {
    label: 'people out for the night: bars, clubs, karaoke, and the first-train crowd at dawn',
    weekday: [18, 14, 10, 7, 5, 4, 1, 0, 0, 0, 0, 0, 0, 0, 0, 0, 0, 1, 4, 8, 12, 16, 20, 22],
    holiday: [18, 14, 10, 7, 5, 4, 1, 0, 0, 0, 0, 0, 0, 0, 0, 0, 0, 1, 4, 8, 12, 16, 20, 22],
    night: 1,
    rain: 0.75,
    age: [20, 42],
    female: 0.5,
    jobs: ['office worker', 'designer', 'hairdresser', 'university student', 'sales rep', 'freelance writer', 'musician', 'nurse', 'IT engineer', 'apparel shop clerk'],
    busy: 0.03,
    speed: [0.85, 1.2],
  },
  nightWorker: {
    label: 'night workers: hosts, hostesses, bar and club staff, bouncers, touts',
    weekday: [8, 7, 6, 5, 4, 3, 1, 0, 0, 0, 0, 0, 0, 0, 0, 0, 1, 3, 6, 8, 9, 9, 9, 9],
    holiday: [8, 7, 6, 5, 4, 3, 1, 0, 0, 0, 0, 0, 0, 0, 0, 0, 1, 3, 6, 8, 9, 9, 9, 9],
    night: 0.5,
    rain: 0.9,
    age: [20, 42],
    female: 0.45,
    jobs: ['host at a host club', 'hostess at a hostess bar', 'bartender', 'club bouncer', 'bar staff', 'karaoke staff', 'girls bar staff', 'izakaya tout'],
    busy: 0.15,
    speed: [1.0, 1.35],
  },
  earlyBird: {
    label: 'early risers: joggers, morning walkers, older locals',
    weekday: [0, 0, 0, 0, 0, 2, 5, 6, 4, 2, 1, 1, 1, 1, 1, 1, 2, 3, 2, 1, 1, 0, 0, 0],
    holiday: [0, 0, 0, 0, 0, 1, 4, 7, 7, 4, 2, 1, 1, 1, 1, 1, 2, 3, 2, 1, 0, 0, 0, 0],
    rain: 0.2,
    age: [28, 80],
    female: 0.45,
    jobs: ['retiree', 'office worker', 'homemaker', 'personal trainer', 'retiree'],
    busy: 0.05,
    speed: [0.9, 2.6],
  },
  worker: {
    label: 'working the street: delivery riders, construction crews, cleaners, shift workers',
    weekday: [2, 1, 1, 1, 1, 2, 4, 7, 6, 4, 4, 5, 6, 5, 4, 4, 4, 4, 5, 6, 5, 4, 3, 2],
    holiday: [2, 1, 1, 1, 1, 1, 2, 3, 3, 3, 3, 4, 5, 4, 3, 3, 3, 3, 4, 5, 4, 3, 3, 2],
    rain: 0.85,
    age: [19, 62],
    female: 0.2,
    jobs: ['delivery driver', 'food delivery rider', 'construction worker', 'cleaner', 'konbini part-timer', 'security guard', 'courier'],
    busy: 0.35,
    speed: [1.3, 1.65],
  },
  resident: {
    label: 'locals: errands, the supermarket, picking kids up, older people out and about',
    weekday: [0, 0, 0, 0, 0, 0, 1, 2, 3, 4, 5, 6, 6, 5, 5, 5, 6, 6, 5, 3, 2, 1, 1, 0],
    holiday: [0, 0, 0, 0, 0, 0, 1, 2, 4, 6, 8, 9, 9, 8, 8, 8, 8, 7, 6, 4, 3, 2, 1, 0],
    rain: 0.6,
    age: [26, 86],
    female: 0.6,
    jobs: ['homemaker', 'retiree', 'freelance writer', 'office worker working from home', 'nurse', 'shop owner'],
    busy: 0.1,
    speed: [0.85, 1.25],
  },
}

export const KIND_NAMES = Object.keys(KINDS) as CrowdKind[]

/** The busiest a street gets (a Friday or Saturday night at the Crossing,
 *  weekday lunch is about 0.85 of it). At PEAK the street is full. */
const PEAK = 76

/** How big a night it is, by the day the evening starts on (0 = Monday).
 *  Friday and Saturday nights are Roppongi's big ones, Sunday the quietest. */
export const NIGHTS = [0.8, 0.85, 1, 1.1, 1.6, 1.65, 0.6]

/** The Crossing's square on a weekday, whole-day average: the reference
 *  for "as busy as Roppongi Crossing" (about 59,000 people present). */
const CROSSING_DAY = 59_000
/** How it splits there: midday versus the small hours. Squares with more
 *  office (a deeper midday) or more homes (fuller at night) tip the mix. */
const CROSSING_OFFICE = 0.68
const CROSSING_HOMES = 0.32

export interface StreetTime extends FlowTime {
  /** Day of the week, 0 = Monday (hours.ts). */
  weekday?: number
}

export interface StreetMix {
  /** How full the street is, 0..1 (share of a full street's walkers). */
  level: number
  /** Each kind's share of a full street's walkers: level is their sum. */
  out: Record<CrowdKind, number>
}

const at = (curve: number[], hour: number) => {
  const h = ((hour % 24) + 24) % 24
  const i = Math.floor(h)
  const f = h - i
  return curve[i] * (1 - f) + curve[(i + 1) % 24] * f
}

/** How the place leans, from the people-flow data: how busy it is next to
 *  the Crossing, and how much office or home it is. */
export function placeOf(flow: PeopleFlow | undefined, x: number, y: number, month: number) {
  if (!flow?.meshes.length) return { busy: 1, office: 1, homes: 1 }
  const t = (hour: number) => peopleAt(flow, x, y, { month, holiday: false, hour })
  // Midday and the small hours come straight from the data (hourly() puts
  // them at 12 and 3), the whole day by averaging.
  const mid = t(12)
  const night = t(3)
  let all = 0
  for (let h = 0; h < 24; h++) all += t(h)
  all /= 24
  if (!mid) return { busy: 1, office: 1, homes: 1 }
  const clamp = (v: number, lo: number, hi: number) => Math.max(lo, Math.min(hi, v))
  return {
    busy: clamp(all / CROSSING_DAY, 0.08, 1.4),
    office: clamp((mid - night) / mid / CROSSING_OFFICE, 0.3, 1.6),
    homes: clamp(night / mid / CROSSING_HOMES, 0.5, 2),
  }
}

/** Who's out at (x, y) now, and how many. */
export function streetMix(flow: PeopleFlow | undefined, x: number, y: number, t: StreetTime, rain = 0): StreetMix {
  const place = placeOf(flow, x, y, t.month)
  return mixAt(place, t, rain)
}

/** streetMix for a place already worked out (placeOf). */
export function mixAt(place: { busy: number; office: number; homes: number }, t: StreetTime, rain = 0): StreetMix {
  const hour = ((t.hour % 24) + 24) % 24
  // Before 6 it's still last night: the night of the day before.
  const today = t.weekday ?? 2
  const nightOf = hour < 6 ? (today + 6) % 7 : today
  const nights = NIGHTS[nightOf]
  const nightHours = hour >= 17 || hour < 6
  const out = {} as Record<CrowdKind, number>
  let level = 0
  for (const k of KIND_NAMES) {
    const spec = KINDS[k]
    let n = at(t.holiday ? spec.holiday : spec.weekday, hour)
    if (spec.night && nightHours) n *= 1 + (nights - 1) * spec.night
    if (rain > 0) n *= spec.rain
    if (k === 'office') n *= place.office
    if (k === 'resident' || k === 'earlyBird') n *= place.homes
    n = (n / PEAK) * place.busy
    out[k] = n
    level += n
  }
  // Never more than a full street: scale everyone down together.
  if (level > 1) {
    for (const k of KIND_NAMES) out[k] /= level
    level = 1
  }
  return { level, out }
}

/** The most of a full street's walkers a kind can ever be, for sizing the
 *  pool of people each tile keeps (Crowd.tsx). */
export function mostOf(k: CrowdKind) {
  const spec = KINDS[k]
  const top = Math.max(...spec.weekday, ...spec.holiday) * (spec.night ? 1 + (Math.max(...NIGHTS) - 1) * spec.night : 1)
  // Squares that lean to offices or homes get more of those.
  const tip = k === 'office' ? 1.6 : k === 'resident' || k === 'earlyBird' ? 2 : 1
  return Math.min(1, (top * tip * 1.15) / PEAK)
}

/** Morning, day, evening or late: what someone out now is doing. */
export type DayPart = 'morning' | 'day' | 'evening' | 'late'
export function dayPart(hour: number): DayPart {
  const h = ((hour % 24) + 24) % 24
  return h >= 5 && h < 10 ? 'morning' : h >= 10 && h < 17 ? 'day' : h >= 17 && h < 22 ? 'evening' : 'late'
}

// ── Looks ──────────────────────────────────────────────────────────────
// What each kind wears, in the toy figures' few colors: shirt (top and
// sleeves), pants, skin, hair, bag, backpack, long hair, height.

const SKIN = ['#f2c9a0', '#eec19a', '#e8b98e', '#f6d3b3', '#d9a77c']
const SKIN_ALL = [...SKIN, '#c68e63', '#a8724c', '#7c5236']
const HAIR_DARK = ['#1a1412', '#2a211c', '#2a211c', '#3b2a20', '#141414']
const HAIR_DYED = ['#4a3426', '#6b4a32', '#8a6a4a', '#b08850', '#d9c08a']
const HAIR_GRAY = ['#b8b2a8', '#9a948c', '#d6d2cb']
const SUITS = ['#1f2329', '#2b3445', '#2f3542', '#3a3f4b', '#273c75', '#1b1f27']
const OFFICE_TOPS = ['#f1f2f6', '#e9e4d8', '#d1ccc0', '#a4b0be', '#c7a17a', '#8e7c68']
const OFFICE_BOTTOMS = ['#1b1f27', '#2b3445', '#3a3f4b', '#c2b59b', '#4b5563']
const BRIEFCASE = ['#111111', '#2f3542', '#7f5539', '#1b1f27']
const UNIFORM_TOPS = ['#1e2a4a', '#273c75', '#14161c', '#2b3445']
const UNIFORM_BOTTOMS = ['#4b5563', '#2b3445', '#1b1f27', '#3d3a52']
const CASUAL = ['#1f2329', '#57606f', '#a4b0be', '#f1f2f6', '#e9e4d8', '#1e3799', '#b33939', '#227093', '#6d214f', '#cc8e35', '#40407a', '#3d5a40', '#8e7c68', '#c7a17a', '#e58fa1', '#f8c291', '#78e08f']
const JEANS = ['#1e3a5f', '#334e68', '#1b1f27', '#2b3445', '#5c4b3b', '#c2b59b', '#6b6b6b']
const BAGS = ['#2f3542', '#111111', '#7f5539', '#f0b429', '#1e3799', '#b33939', '#57606f', '#e9e4d8']
const NIGHT_OUT = ['#111111', '#1f2329', '#f1f2f6', '#b33939', '#6d214f', '#cc8e35', '#e58fa1', '#40407a', '#c0392b', '#d4af37']
const DRESSES = ['#111111', '#f1f2f6', '#6d214f', '#1e3799', '#e58fa1', '#b33939', '#2c2c54']
const SPORT = ['#e84118', '#44bd32', '#0097e6', '#fbc531', '#f1f2f6', '#1f2329', '#e056fd']
const MUTED = ['#8e7c68', '#a4b0be', '#d1ccc0', '#57606f', '#3d5a40', '#c7a17a', '#6b6b6b', '#e9e4d8']
const WORK_TOPS = ['#227093', '#cc8e35', '#3d5a40', '#57606f', '#1e3a5f', '#f0b429']
const WORK_BOTTOMS = ['#4b5563', '#3d4a5c', '#2b3445', '#5c4b3b']
const DELIVERY = ['#44bd32', '#111111', '#e84118', '#f0b429']

/** Someone of a kind: whether a woman, and what they wear. */
export function lookOf(kind: CrowdKind, rand: () => number): { look: Look; female: boolean; speed: number } {
  const pick = <T>(a: T[]) => a[Math.floor(rand() * a.length)]
  const spec = KINDS[kind]
  const female = rand() < spec.female
  const look: Look = {
    shirt: pick(CASUAL),
    pants: pick(JEANS),
    skin: pick(SKIN),
    hair: pick(HAIR_DARK),
    bag: pick(BAGS),
    backpack: rand() < 0.25,
    longHair: female ? rand() < 0.7 : rand() < 0.06,
    height: (female ? 0.9 : 0.96) + rand() * 0.1,
  }
  switch (kind) {
    case 'office':
      if (rand() < 0.7) {
        // A suit: jacket and trousers (or skirt) the same dark color.
        look.shirt = pick(SUITS)
        look.pants = rand() < 0.8 ? look.shirt : pick(SUITS)
      } else {
        look.shirt = pick(OFFICE_TOPS)
        look.pants = pick(OFFICE_BOTTOMS)
      }
      look.bag = pick(BRIEFCASE)
      look.backpack = rand() < 0.22
      if (rand() < 0.15) look.hair = pick(HAIR_GRAY)
      break
    case 'pupil':
      look.shirt = pick(UNIFORM_TOPS)
      look.pants = pick(UNIFORM_BOTTOMS)
      look.bag = rand() < 0.5 ? '#111111' : '#1e2a4a'
      look.backpack = rand() < 0.55
      look.height = (female ? 0.88 : 0.92) + rand() * 0.09
      break
    case 'young':
      if (rand() < 0.35) look.hair = pick(HAIR_DYED)
      look.backpack = rand() < 0.4
      break
    case 'visitor':
      look.skin = pick(rand() < 0.85 ? SKIN : SKIN_ALL)
      look.backpack = rand() < 0.4
      if (rand() < 0.2) look.hair = pick(HAIR_GRAY)
      break
    case 'nightlife':
      look.shirt = pick(NIGHT_OUT)
      look.pants = female && rand() < 0.5 ? look.shirt : pick(['#111111', '#1b1f27', '#1e3a5f', '#2b3445'])
      look.skin = pick(rand() < 0.75 ? SKIN : SKIN_ALL)
      if (rand() < 0.4) look.hair = pick(HAIR_DYED)
      look.backpack = rand() < 0.05
      look.bag = pick(['#111111', '#d4af37', '#b33939', '#f1f2f6'])
      look.height += female ? 0.03 : 0 // heels
      break
    case 'nightWorker':
      if (female) {
        // A hostess's dress, or bar staff black.
        look.shirt = rand() < 0.6 ? pick(DRESSES) : '#111111'
        look.pants = look.shirt
        look.longHair = rand() < 0.9
        look.height += 0.03
      } else {
        // A host's black suit, or a staff uniform: black.
        look.shirt = rand() < 0.7 ? pick(['#111111', '#1f2329', '#14161c']) : pick(['#f1f2f6', '#6d214f'])
        look.pants = '#111111'
      }
      look.hair = rand() < 0.65 ? pick(HAIR_DYED) : pick(HAIR_DARK)
      look.backpack = false
      look.bag = '#111111'
      break
    case 'earlyBird':
      if (rand() < 0.5) {
        // Out for a run.
        look.shirt = pick(SPORT)
        look.pants = rand() < 0.7 ? '#111111' : '#2b3445'
        look.backpack = false
      } else {
        look.shirt = pick(MUTED)
        look.pants = pick(['#4b5563', '#5c4b3b', '#c2b59b', '#2b3445'])
        look.hair = pick(HAIR_GRAY)
        look.backpack = false
      }
      break
    case 'worker':
      look.shirt = pick(WORK_TOPS)
      look.pants = pick(WORK_BOTTOMS)
      look.backpack = rand() < 0.45
      look.bag = look.backpack ? pick(DELIVERY) : '#2f3542'
      break
    case 'resident':
      look.shirt = pick(rand() < 0.6 ? MUTED : CASUAL)
      look.pants = pick(JEANS)
      look.backpack = rand() < 0.1
      if (rand() < 0.35) look.hair = pick(HAIR_GRAY)
      break
  }
  const [s0, s1] = spec.speed
  // Joggers run; everyone else walks at their kind's pace.
  const running = kind === 'earlyBird' && SPORT.includes(look.shirt)
  const speed = running ? 2.3 + rand() * 0.6 : s0 + rand() * Math.min(s1 - s0, 0.5)
  return { look, female, speed }
}

/** An age for someone of a kind, leaning young inside the range. */
export function ageOf(kind: CrowdKind, rand: () => number) {
  const [a, b] = KINDS[kind].age
  return Math.round(a + rand() * rand() * (b - a))
}
