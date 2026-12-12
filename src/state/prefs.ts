import { create } from 'zustand'
import { persist } from 'zustand/middleware'
import { flag, hint, keptIn, type Field } from './local'

// The player's settings and one-time hints, kept in this browser.
// Components read them with usePrefs(s => s.muted); the setters below work
// anywhere, React or not.

export type Reading = 'off' | 'kana' | 'romaji'
const READINGS: Reading[] = ['off', 'kana', 'romaji']

export const HUD_SIZES = [1, 1.25, 1.5, 2, 3, 4]

interface Prefs {
  /** The controls list is open (H). */
  help: boolean
  /** English under what people say. */
  english: boolean
  /** How Japanese is read: plain, with ふりがな over kanji, or with a
   *  romaji line under it (F cycles). */
  reading: Reading
  /** Background sound off. */
  muted: boolean
  /** The word card tip, until the first word card. */
  wordHint: boolean
  /** The talking tip, until the first conversation. */
  talkHint: boolean
  /** HUD size the player picked with A−/A+ (null: fit the screen). */
  hudSize: number | null
}

const hudSize: Field<number | null> = {
  key: 'japango.hudSize',
  read: (r) => (HUD_SIZES.includes(Number(r)) ? Number(r) : undefined),
  write: (v) => (v == null ? null : String(v)),
}

export const usePrefs = create<Prefs>()(
  persist(
    () => ({ help: false, english: false, reading: 'off' as Reading, muted: false, wordHint: true, talkHint: true, hudSize: null }),
    keptIn<Prefs>({
      help: flag('japango.help'),
      english: flag('japango.english'),
      reading: { key: 'nakanaka.reading', read: (r) => (READINGS.includes(r as Reading) ? (r as Reading) : undefined), write: (v) => v },
      muted: flag('japango.muted'),
      wordHint: hint('japango.wordHint'),
      talkHint: hint('japango.talkHint'),
      hudSize,
    }),
  ),
)

type Next<V> = V | ((now: V) => V)
const setter =
  <K extends keyof Prefs>(k: K) =>
  (v: Next<Prefs[K]>) =>
    usePrefs.setState((s) => ({ [k]: typeof v === 'function' ? (v as (now: Prefs[K]) => Prefs[K])(s[k]) : v }) as Pick<Prefs, K>)

export const setHelp = setter('help')
export const setEnglish = setter('english')
export const setMuted = setter('muted')
/** Off → ふりがな → romaji → off. */
export const nextReading = () => usePrefs.setState((s) => ({ reading: READINGS[(READINGS.indexOf(s.reading) + 1) % READINGS.length] }))
export const setHudSize = setter('hudSize')
export const wordHintSeen = () => usePrefs.getState().wordHint && usePrefs.setState({ wordHint: false })
export const talkHintSeen = () => usePrefs.getState().talkHint && usePrefs.setState({ talkHint: false })
