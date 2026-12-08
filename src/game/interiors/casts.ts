// Who is in each place you can walk into: the staff at their posts and a
// few customers, laid out on the same plans as the rooms (so they stand
// behind the counter, in the queue, by the shelves). Everyone is someone
// you can talk to (RoomPeople.tsx). Looks are seeded, so it's the same
// people each visit.
import { randomLook, type Look } from '../character'
import type { Interior } from '../interior'
import { hashId } from '../passersby'
import { donkiPlan } from './donki'
import { axes } from './nact'
import { placeFrame, standable, type Figure } from './people'
import { starbucksPlan } from './starbucks'
import type { Role } from '../passersby'

function seeded(seed: number) {
  let s = seed >>> 0 || 1
  return () => ((s = (Math.imul(s, 1664525) + 1013904223) >>> 0) / 4294967296)
}

/** A customer's own clothes. */
function guestLook(id: string, female: boolean): Look {
  const look = randomLook(seeded(hashId(id)))
  look.longHair = female
  look.height = female ? 0.93 + (hashId(id) % 6) / 100 : 1 + (hashId(id) % 6) / 100
  return look
}

/** Staff in uniform: shirt (or apron) and dark trousers. */
function uniform(id: string, shirt: string, female: boolean, bag = shirt): Look {
  const look = guestLook(id, female)
  return { ...look, shirt, pants: '#1b1f27', bag, backpack: false }
}

type Spot = { key: string; at: [number, number]; to: [number, number]; role: Role; female: boolean; group?: string; look?: (id: string, female: boolean) => Look }

/** Turn local spots into figures, dropping any that wouldn't fit (rooms
 *  are fitted to each building, so a spot can land in a wall). */
function place(it: Interior, spots: Spot[], toMap: (a: number, b: number) => [number, number]): Figure[] {
  const out: Figure[] = []
  for (const s of spots) {
    const [x, y] = toMap(...s.at)
    const [tx, ty] = toMap(...s.to)
    if (!standable(it, x, y, 0.15)) continue
    const id = `${it.id}:${s.key}`
    out.push({ key: s.key, x, y, z: it.z, fx: tx - x, fy: ty - y, look: (s.look ?? guestLook)(id, s.female), role: s.role, female: s.female, group: s.group })
  }
  return out
}

const apron = (shirt: string) => (id: string, female: boolean) => uniform(id, shirt, female)

/** Starbucks: baristas at the register and the espresso bar, a short queue,
 *  someone waiting at pick-up, and two friends by a table. */
function starbucks(it: Interior): Figure[] {
  const plan = starbucksPlan(it.place)
  const counter = plan.boxes.find((b) => b.kind === 'counter')!
  const pastry = plan.boxes.find((b) => b.kind === 'case')!
  const table = plan.boxes.find((b) => b.kind === 'table')
  const cb = counter.b
  const pick = counter.a + Math.sign(counter.a - pastry.a) * (counter.ha - 0.4)
  const green = apron('#00704a')
  const spots: Spot[] = [
    { key: 'barista-register', at: [counter.a, cb + 0.75], to: [counter.a, 0], role: 'barista', female: true, look: green },
    { key: 'barista-bar', at: [pastry.a, cb + 0.8], to: [pastry.a, plan.room.b1], role: 'barista', female: false, look: green },
    { key: 'queue-1', at: [counter.a, cb - 1.0], to: [counter.a, cb], role: 'cafeGuest', female: false },
    { key: 'queue-2', at: [counter.a + 0.15, cb - 1.85], to: [counter.a, cb], role: 'cafeGuest', female: true },
    { key: 'pickup', at: [pick, cb - 0.95], to: [pick, cb], role: 'cafeGuest', female: true },
  ]
  if (table) {
    const side = table.a > 0 ? -1 : 1
    spots.push({ key: 'friend-1', at: [table.a + side * 0.85, table.b], to: [table.a, table.b], role: 'cafeGuest', female: true, group: 'friends' })
    spots.push({ key: 'friend-2', at: [table.a + side * 0.85, table.b + 0.95], to: [table.a, table.b], role: 'cafeGuest', female: true, group: 'friends' })
  }
  return place(it, spots, placeFrame(it.place))
}

/** Don Quijote: two clerks at the registers, one stocking shelves, a
 *  couple at the snack wagon, someone in the checkout line and someone
 *  browsing an aisle. */
function donki(it: Interior): Figure[] {
  const plan = donkiPlan(it.place)
  const reg = plan.boxes.find((b) => b.kind === 'counter')!
  const shelves = plan.boxes.filter((b) => b.kind === 'shelf' && Math.abs(b.a) < 6).sort((a, b) => Math.abs(a.a) - Math.abs(b.a))
  const wagon = plan.boxes.find((b) => b.kind === 'wagon')
  const blue = (id: string, female: boolean) => uniform(id, '#1e3799', female, '#ffd400')
  const behind = reg.b + 0.65
  const spots: Spot[] = [
    { key: 'clerk-register-1', at: [reg.a - reg.ha / 2, behind], to: [reg.a - reg.ha / 2, 0], role: 'clerk', female: true, look: blue },
    { key: 'clerk-register-2', at: [reg.a + reg.ha / 2, behind], to: [reg.a + reg.ha / 2, 0], role: 'clerk', female: false, look: blue },
    { key: 'checkout', at: [reg.a - reg.ha / 2, reg.b - 1.0], to: [reg.a - reg.ha / 2, reg.b], role: 'shopper', female: false },
  ]
  const s = shelves[0]
  if (s) {
    const side = s.a > 0 ? -1 : 1
    spots.push({ key: 'clerk-stocking', at: [s.a + side * 0.95, s.b - s.hb / 2], to: [s.a, s.b - s.hb / 2], role: 'clerk', female: false, look: blue })
    spots.push({ key: 'browsing', at: [s.a - side * 0.95, s.b + s.hb / 3], to: [s.a, s.b + s.hb / 3], role: 'shopper', female: true })
  }
  if (wagon) {
    spots.push({ key: 'couple-1', at: [wagon.a - 0.35, wagon.b + 0.85], to: [wagon.a, wagon.b], role: 'shopper', female: true, group: 'couple' })
    spots.push({ key: 'couple-2', at: [wagon.a + 0.4, wagon.b + 0.9], to: [wagon.a, wagon.b], role: 'shopper', female: false, group: 'couple' })
  }
  return place(it, spots, placeFrame(it.place))
}

/** The National Art Center: staff at the ticket and information counters,
 *  a guard by the door, and visitors under the cones and at the café. */
function nact(it: Interior): Figure[] {
  const p = it.place
  const { u, v } = axes(p)
  // Local here: (du along the glass, dv in from it) from a named spot.
  const spot = (k: string) => p.spots?.[k]
  const at = (k: string) => {
    const s = spot(k)
    return s ? (du: number, dv: number): [number, number] => [s[0] + u[0] * du + v[0] * dv, s[1] + u[1] * du + v[1] * dv] : null
  }
  const grey = (id: string, female: boolean) => uniform(id, '#2f3542', female, '#e9e4d8')
  const navy = (id: string, female: boolean) => uniform(id, '#273c75', female, '#273c75')
  const out: Figure[] = []
  const add = (k: string, list: Spot[]) => {
    const f = at(k)
    if (f) out.push(...place(it, list, f))
  }
  add('ticket', [
    { key: 'ticket-1', at: [-0.9, 0.9], to: [-0.9, -3], role: 'museumStaff', female: true, look: grey },
    { key: 'ticket-2', at: [0.9, 0.9], to: [0.9, -3], role: 'museumStaff', female: false, look: grey },
    { key: 'ticket-queue', at: [-0.9, -1.2], to: [-0.9, 0], role: 'visitor', female: false },
  ])
  add('info', [{ key: 'info', at: [0, 1.0], to: [0, -3], role: 'museumStaff', female: true, look: grey }])
  add('door', [{ key: 'guard', at: [2.6, 1.6], to: [0, 1.6], role: 'guard', female: false, look: navy }])
  add('coneBig', [
    { key: 'photo-1', at: [3.2, 1.6], to: [0, 0], role: 'visitor', female: true, group: 'pair' },
    { key: 'photo-2', at: [3.8, 0.8], to: [0, 0], role: 'visitor', female: false, group: 'pair' },
  ])
  add('cafe', [{ key: 'cafe', at: [1.0, 1.2], to: [0, 1.2], role: 'visitor', female: true }])
  add('lockers', [{ key: 'lockers', at: [0.5, -1.1], to: [0.5, 0], role: 'visitor', female: false }])
  return out
}

/** The people in a place, by its id. */
export function castOf(it: Interior): Figure[] {
  if (it.id === 'starbucks') return starbucks(it)
  if (it.id === 'donki') return donki(it)
  if (it.id === 'nact') return nact(it)
  return []
}
