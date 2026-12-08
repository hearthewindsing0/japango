// What things cost in the game, and the charge packs that turn real money
// into game yen on the カエルカード (KAERU card), the game's tap-to-pay IC
// card. Shared by the game and the Worker: the Worker prices every payment
// from this list itself, so a player can't send their own prices.
//
// Prices are real Tokyo prices (a ride costs what it costs at Roppongi), so
// reading them is practice too. Only the charge packs are made up.

import { ANTNBEE } from './interiors/antnbee'

/** Yen a new card starts with, so everyone can try it before paying. */
export const STARTER_YEN = 1000

/** Real money in, game yen out. `cents`: US cents through Stripe. Stripe
 *  keeps about 30¢ + 2.9% of each, so packs under $2 don't pay. */
export const PACKS = [
  { id: 's', yen: 3000, cents: 199 },
  { id: 'm', yen: 10000, cents: 499 },
  { id: 'l', yen: 30000, cents: 999, tag: 'Best value' },
] as const
export type PackId = (typeof PACKS)[number]['id']
export const packOf = (id: string) => PACKS.find((p) => p.id === id)

/** The most a card can hold, like a real Suica or PASMO (¥20,000), plus
 *  room for the biggest pack. */
export const MAX_BALANCE = 50000

/** Shortest subway ride with an IC card, adults: ¥178 on Tokyo Metro and
 *  Toei (paper tickets are ¥180). Charged when you tap in. */
export const FARE_YEN = 178

/** One live AI reply on the game's key, once the day's free ones are used
 *  up (worker/npc-reply.ts). A reply costs the game about $0.0005. */
export const AI_REPLY_YEN = 10

/** A prepaid Japanese phone at the phone shop, on a shop campaign price
 *  (real shops shout キャンペーン prices too). Kept under the starter balance
 *  so nobody has to pay real money to get a number and meet people. */
export const PHONE_YEN = 500

/** One thing to pay for, by id:
 *    fare:H04           a subway ride from that station number
 *    ai:reply           one live AI reply (AI_REPLY_YEN)
 *    antnbee:<size>     a beer at Ant 'n Bee, by glass size
 *    phone:prepaid      a prepaid Japanese phone (PHONE_YEN)
 *  Null for anything else. */
export function priceOf(item: string): { yen: number; ja: string; en: string } | null {
  if (item === 'phone:prepaid') return { yen: PHONE_YEN, ja: 'プリペイド携帯', en: 'Prepaid phone' }
  if (item === 'ai:reply') return { yen: AI_REPLY_YEN, ja: '会話', en: 'Conversation reply' }
  const fare = /^fare:([A-Z]{1,2}\d{2})$/.exec(item)
  if (fare) return { yen: FARE_YEN, ja: `乗車 ${fare[1]}`, en: `Subway ride from ${fare[1]}` }
  const beer = /^antnbee:([a-z])$/.exec(item)
  if (beer) {
    const size = ANTNBEE.sizes.find((s) => s.id === beer[1])
    if (size) return { yen: size.yen, ja: 'アントンビー', en: `Ant 'n Bee: ${size.en.split(',')[0]} beer` }
  }
  return null
}

/** "¥1,234" */
export const yen = (n: number) => `¥${n.toLocaleString('en-US')}`
/** "$4.99" */
export const dollars = (cents: number) => `$${(cents / 100).toFixed(2)}`
