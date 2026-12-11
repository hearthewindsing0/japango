// Background sound: a street bed that follows the crowd, night air, rain,
// birds (and cicadas in summer) near parks. Recordings come from Freesound
// (see scripts/fetch-sounds.mjs); any that are missing are simply silent.
// Made here: the cars going past, a rush of filtered noise for each of the
// nearest ones, panned to where it is on screen (see traffic.ts); and the
// crossings' guidance calls while the green man is lit, "piyo" across the
// north-south streets and "kakkō" across the east-west ones, called from
// one end of the zebra and answered from the other (Signals.tsx).
import { useQuery } from '@tanstack/react-query'
import { useEffect, useRef } from 'react'
import { soundCreditsQuery } from '../query/queries'
import { streetMix, type StreetTime } from './crowd-mix'
import { cellAt, type GameMap } from './map'
import { T } from './tiles'
import { view } from './input'
import { trafficSound } from './traffic'
import { pedSignals, walkPhase } from './signals'
import { tokyoMinute } from './life'

const KINDS = ['city', 'night', 'rain', 'birds', 'cicadas'] as const
type Kind = (typeof KINDS)[number]

export interface SoundCredit {
  name: string
  author: string
  url: string
  license: string
  licenseUrl: string
}

/** Credits for the recordings that exist, or {} before they're fetched. */
export function useSoundCredits() {
  return useQuery({ ...soundCreditsQuery(), select: playedCredits }).data ?? NO_CREDITS
}
const NO_CREDITS: Partial<Record<Kind, SoundCredit>> = {}
// Only the recordings still played (credits.json may list older ones).
// Outside the hook, so the result is only worked out again when the file changes.
const playedCredits = (j: { sounds?: Record<string, unknown> }) =>
  Object.fromEntries(Object.entries(j.sounds ?? {}).filter(([k]) => (KINDS as readonly string[]).includes(k))) as Partial<Record<Kind, SoundCredit>>

interface Inputs {
  map: GameMap | null
  focus: { current: { x: number; y: number } }
  /** Down in a station: the street goes quiet and muffled. */
  under: boolean
  /** Tokyo month, hour and whether it's a holiday. */
  when: StreetTime
  night: number
  rain: number
  muted: boolean
  /** In a conversation or listening in: the street fades to almost nothing. */
  duck: boolean
  credits: Partial<Record<Kind, SoundCredit>>
}

/** Share of park ground (grass, woods) around a point, 0..1. */
function greenAround(map: GameMap, x: number, y: number) {
  let n = 0
  let g = 0
  for (let dy = -18; dy <= 18; dy += 6)
    for (let dx = -18; dx <= 18; dx += 6) {
      const c = cellAt(map, x + dx, y + dy)
      n++
      if (c === T.GRASS || c === T.WOODS) g++
    }
  return g / n
}

function chirp(ac: BaseAudioContext, out: AudioNode, at: number, f0: number, f1: number, dur: number, vol: number, wave: OscillatorType = 'sine') {
  const o = ac.createOscillator()
  o.type = wave
  o.frequency.setValueAtTime(f0, at)
  o.frequency.exponentialRampToValueAtTime(f1, at + dur)
  const g = ac.createGain()
  g.gain.setValueAtTime(0, at)
  g.gain.linearRampToValueAtTime(vol, at + 0.008)
  g.gain.setValueAtTime(vol, at + dur * 0.6)
  g.gain.exponentialRampToValueAtTime(0.0005, at + dur)
  o.connect(g).connect(out)
  o.start(at)
  o.stop(at + dur + 0.02)
}

/** piyo: a bird's two-note chirp; the answer is piyo-piyo. kakkō: a
 *  cuckoo; the answer is ka-kakkō. */
export function crossingCall(ac: BaseAudioContext, out: AudioNode, at: number, piyo: boolean, answer: boolean, vol: number) {
  if (piyo) {
    const one = (t: number) => {
      chirp(ac, out, t, 3300, 2500, 0.06, vol)
      chirp(ac, out, t + 0.085, 2900, 2150, 0.09, vol)
    }
    one(at)
    if (answer) one(at + 0.22)
  } else {
    const ka = (t: number, long: boolean) => {
      chirp(ac, out, t, 1180, 1120, 0.11, vol * 0.8, 'triangle')
      chirp(ac, out, t + 0.16, 930, 880, long ? 0.34 : 0.1, vol * 0.8, 'triangle')
    }
    if (answer) {
      chirp(ac, out, at, 1180, 1120, 0.07, vol * 0.8, 'triangle')
      ka(at + 0.11, true)
    } else ka(at, true)
  }
}

export function useAmbience(inputs: Inputs) {
  // Latest inputs for the update loop, without restarting it.
  const live = useRef(inputs)
  live.current = inputs
  const { map, credits } = inputs

  useEffect(() => {
    const have = KINDS.filter((k) => credits[k])
    if (!map) return
    const m = map
    let ctx: AudioContext | null = null
    let master: GainNode | null = null
    const gains: Partial<Record<Kind, GainNode>> = {}
    const players: Partial<Record<Kind, HTMLAudioElement>> = {}
    let timer = 0
    let carTimer = 0
    const voices: { g: GainNode; lp: BiquadFilterNode; pan: StereoPannerNode }[] = []
    let closed = false

    // Browsers only allow sound after the player does something.
    const start = () => {
      window.removeEventListener('pointerdown', start)
      window.removeEventListener('keydown', start)
      if (ctx || closed) return
      ctx = new AudioContext()
      master = ctx.createGain()
      master.gain.value = 0
      master.connect(ctx.destination)
      timer = window.setInterval(update, 250)
      startCars(ctx, master)
      // The loops stream from <audio> elements rather than being decoded
      // whole: decoded, the five recordings are ~180 MB of raw samples,
      // which is a lot of a phone's memory. play() runs here, inside the tap
      // or key press, so mobile browsers allow it.
      for (const k of have) {
        const el = new Audio(`${import.meta.env.BASE_URL}sounds/${k}.mp3`)
        el.loop = true
        el.preload = 'auto'
        // Start each loop somewhere different so they don't line up.
        el.addEventListener('loadedmetadata', () => (el.currentTime = Math.random() * (el.duration || 0)), { once: true })
        const g = ctx.createGain()
        g.gain.value = 0
        ctx.createMediaElementSource(el).connect(g).connect(master)
        // A sound that won't load just stays silent.
        el.play().catch(() => {})
        gains[k] = g
        players[k] = el
      }
    }

    // Passing cars: brown noise through a low-pass filter that opens up
    // with speed, louder the closer the car.
    const startCars = (ac: AudioContext, out: AudioNode) => {
      const noise = ac.createBuffer(1, ac.sampleRate * 3, ac.sampleRate)
      const data = noise.getChannelData(0)
      let last = 0
      for (let i = 0; i < data.length; i++) {
        last = (last + 0.02 * (Math.random() * 2 - 1)) / 1.02
        data[i] = last * 3.5
      }
      for (let i = 0; i < 4; i++) {
        const src = ac.createBufferSource()
        src.buffer = noise
        src.loop = true
        src.playbackRate.value = 0.8 + i * 0.12
        const lp = ac.createBiquadFilter()
        lp.type = 'lowpass'
        lp.frequency.value = 400
        const g = ac.createGain()
        g.gain.value = 0
        const pan = ac.createStereoPanner()
        src.connect(lp).connect(g).connect(pan).connect(out)
        src.start(0, Math.random() * noise.duration)
        voices.push({ g, lp, pan })
      }
      carTimer = window.setInterval(() => {
        updateCars()
        updateChimes()
      }, 100)
    }

    // The crossing calls, scheduled ahead on the audio clock, from
    // alternate ends of the nearest lit zebra.
    let nextCall = 0
    let callSide = 0
    const chimePan = { node: null as StereoPannerNode | null, gain: null as GainNode | null }
    const updateChimes = () => {
      if (!ctx || !master) return
      const { focus, under } = live.current
      const { x, y } = focus.current
      const t = ctx.currentTime
      if (!chimePan.node) {
        chimePan.node = ctx.createStereoPanner()
        chimePan.gain = ctx.createGain()
        chimePan.gain.connect(chimePan.node).connect(master)
      }
      // The nearest zebra with lights, within earshot.
      let best = null as (typeof pedSignals)[number] | null
      let bestD = 40
      for (const c of pedSignals) {
        const d = Math.hypot((c.ax + c.bx) / 2 - x, (c.ay + c.by) / 2 - y)
        if (d < bestD) {
          bestD = d
          best = c
        }
      }
      if (!best || under) return
      const phase = walkPhase(tokyoMinute(new Date()) * 60, best.axis, best.px)
      if (phase !== 0) {
        nextCall = 0
        return
      }
      if (!nextCall || nextCall < t) nextCall = t + 0.05
      if (nextCall > t + 0.3) return
      // Call from one end, answer from the other.
      const ex = callSide ? best.bx : best.ax
      const ey = callSide ? best.by : best.ay
      const dist = Math.hypot(ex - x, ey - y)
      const rx = Math.cos(view.yaw)
      const ry = -Math.sin(view.yaw)
      const side = ((ex - x) * rx + (ey - y) * ry) / Math.max(4, dist)
      chimePan.node.pan.setValueAtTime(Math.max(-0.8, Math.min(0.8, side)), nextCall)
      chimePan.gain!.gain.setValueAtTime(0.32 / (1 + (dist / 10) ** 2), nextCall)
      // axis is the road the zebra crosses: kakkō across east-west roads
      // (walking north-south), piyo across north-south ones.
      crossingCall(ctx, chimePan.gain!, nextCall, best.axis === 1, callSide === 1, 0.5)
      callSide = 1 - callSide
      nextCall += best.axis === 1 ? 0.75 : 1
    }

    const updateCars = () => {
      if (!ctx) return
      const { focus, under } = live.current
      const { x, y } = focus.current
      const t = ctx.currentTime
      // Screen right, from the camera's turn.
      const rx = Math.cos(view.yaw)
      const ry = -Math.sin(view.yaw)
      voices.forEach((vo, i) => {
        const c = trafficSound.near[i]
        let gain = 0
        if (c && !under) {
          const heavy = c.kind === 'bus' || c.kind === 'truck' ? 1.7 : c.kind === 'kei' ? 0.7 : 1
          gain = 0.55 * heavy * Math.min(1, c.v / 12) ** 0.7 / (1 + (c.dist / 7) ** 2)
          vo.lp.frequency.setTargetAtTime(250 + c.v * 55 + (heavy > 1 ? -60 : 0), t, 0.1)
          const side = ((c.x - x) * rx + (c.y - y) * ry) / Math.max(4, c.dist)
          vo.pan.pan.setTargetAtTime(Math.max(-0.85, Math.min(0.85, side)), t, 0.1)
        }
        vo.g.gain.setTargetAtTime(gain, t, 0.12)
      })
    }

    const update = () => {
      if (!ctx || !master) return
      const { focus, when, night, rain, muted, under, duck } = live.current
      const { month } = when
      const { x, y } = focus.current
      const day = 1 - night
      // As full as the street you see (crowd-mix.ts, as Crowd.tsx).
      const crowd = streetMix(m.peopleFlow, x, y, when, rain).level
      const green = greenAround(m, x, y)
      const wet = Math.min(1, rain)
      const hasNight = !!gains.night
      const target: Record<Kind, number> = {
        // The street bed carries the night too when there's no night recording.
        // The recorded street follows the crowd and the traffic around you.
        city: (0.1 + 0.3 * crowd + 0.25 * trafficSound.busy) * (1 - 0.6 * green) * (hasNight ? 1 - 0.7 * night : 1) * (1 - 0.4 * wet),
        night: (0.2 + 0.35 * crowd) * night * (1 - 0.5 * green) * (1 - 0.4 * wet),
        rain: wet * 0.7,
        birds: Math.min(1, green * 2) * 0.55 * day * (1 - 0.7 * wet) * (month >= 11 || month <= 2 ? 0.6 : 1),
        cicadas: month >= 7 && month <= 9 ? Math.min(1, green * 2 + 0.15) * 0.5 * day * (1 - wet) : 0,
      }
      if (under) {
        // Underground: a distant hum of the street, no weather or birds.
        target.city *= 0.25
        target.night *= 0.25
        target.rain = 0
        target.birds = 0
        target.cicadas = 0
      }
      const t = ctx.currentTime
      for (const k of KINDS) {
        gains[k]?.gain.setTargetAtTime(target[k], t, 0.6)
        // Loops that are silent (and have faded out) stop streaming.
        const el = players[k]
        if (!el) continue
        const quiet = muted || document.hidden || (target[k] < 0.005 && (gains[k]?.gain.value ?? 0) < 0.005)
        if (quiet && !el.paused) el.pause()
        else if (!quiet && el.paused) el.play().catch(() => {})
      }
      master.gain.setTargetAtTime(muted || document.hidden ? 0 : duck ? 0.05 : 0.8, t, muted ? 0.05 : duck ? 0.5 : 0.8)
    }

    // Stop using the speakers (and the CPU) while the tab is hidden.
    const onVisible = () => {
      if (!ctx) return
      if (document.hidden) {
        ctx.suspend()
        for (const el of Object.values(players)) el.pause()
      } else ctx.resume()
    }

    window.addEventListener('pointerdown', start)
    window.addEventListener('keydown', start)
    document.addEventListener('visibilitychange', onVisible)
    return () => {
      closed = true
      window.removeEventListener('pointerdown', start)
      window.removeEventListener('keydown', start)
      document.removeEventListener('visibilitychange', onVisible)
      clearInterval(timer)
      clearInterval(carTimer)
      for (const el of Object.values(players)) {
        el.pause()
        el.removeAttribute('src')
        el.load()
      }
      ctx?.close()
    }
  }, [map, credits])
}
