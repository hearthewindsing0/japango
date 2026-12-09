import { BODY_TYPES } from './styles'
import { useEffect, useState } from 'react'
import type { Avatar, Build, HairStyle, Height, Outfit } from '../avatar'
import type { Look } from '../character'
import type { Expression } from './expressions'

// Which people the game draws: today's toys, or the modeled people
// (Person3D). A preview switch for now, so both can be compared in the
// same street: ?people=modeled (or toy) in the URL, or Shift+P in the game.
// The choice is kept in this browser.

export type PeopleMode = 'toy' | 'modeled'
const KEY = 'japango.people'
const EVENT = 'japango:people'

function initial(): PeopleMode {
  const q = new URLSearchParams(location.search).get('people')
  if (q === 'modeled' || q === 'toy') {
    localStorage.setItem(KEY, q)
    return q
  }
  return localStorage.getItem(KEY) === 'modeled' ? 'modeled' : 'toy'
}

export const people = { mode: initial() }

export function setPeopleMode(m: PeopleMode) {
  people.mode = m
  localStorage.setItem(KEY, m)
  window.dispatchEvent(new Event(EVENT))
}

export function usePeopleMode(): PeopleMode {
  const [m, setM] = useState(people.mode)
  useEffect(() => {
    const on = () => setM(people.mode)
    window.addEventListener(EVENT, on)
    return () => window.removeEventListener(EVENT, on)
  }, [])
  return m
}

/** Modeled people are drawn only this close to the player (meters);
 *  farther out the toys stand in, which are far cheaper. */
export const MODELED_RANGE = 22

/** The face of whoever is talking with the player (set by Approach.tsx). */
export const chatFace = { id: '', expression: 'neutral' as Expression }

const hash = (s: string) => [...s].reduce((a, c) => (Math.imul(a, 31) + c.charCodeAt(0)) >>> 0, 7)

/** Dresses a modeled person from a street Look (colors, long hair,
 *  backpack, height), picking the rest from the look so they stay put. */
export function avatarFromLook(look: Look, female?: boolean, id = ''): Avatar {
  let h = hash(look.shirt + look.pants + look.hair + look.skin + id)
  const pick = <T,>(a: T[]): T => {
    h = (Math.imul(h, 1664525) + 1013904223) >>> 0
    return a[h % a.length]
  }
  const woman = female ?? look.longHair
  const hair: HairStyle = look.longHair ? pick<HairStyle>(['long', 'long', 'bob', 'ponytail', 'bun']) : woman ? pick<HairStyle>(['bob', 'short', 'bun']) : pick<HairStyle>(['short', 'short', 'side', 'side', 'buzz', 'spiky'])
  const outfit: Outfit = woman ? pick<Outfit>(['tee', 'shirt', 'jacket', 'dress', 'skirt', 'hoodie']) : pick<Outfit>(['tee', 'shirt', 'shirt', 'jacket', 'jacket', 'hoodie'])
  const height: Height = look.height < 0.95 ? 'short' : look.height > 1.04 ? 'tall' : 'average'
  const build: Build = pick<Build>(['average', 'average', 'slim', 'sturdy'])
  const body = pick(BODY_TYPES[woman ? 'woman' : 'man']).id
  return {
    v: 1,
    gender: woman ? 'woman' : 'man',
    build,
    body,
    height,
    skin: look.skin,
    eyes: 'round',
    blush: woman,
    hair,
    hairColor: look.hair,
    outfit,
    top: look.shirt,
    bottom: look.pants,
    accent: look.bag,
    glasses: pick(['none', 'none', 'none', 'round', 'square']),
    hat: look.longHair ? 'none' : pick(['none', 'none', 'none', 'none', 'cap', 'beanie']),
    backpack: look.backpack,
    name: '',
    kana: '',
  }
}
