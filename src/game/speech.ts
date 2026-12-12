// The player's voice in, the NPC's voice out, both in the browser.
//
// In: the Web Speech API (SpeechRecognition, lang ja-JP). Free and built in:
// Chrome and Edge send the audio to their maker's speech service, Safari
// recognises on the device. Firefox has none, so there the player types.
// Out: the person's ElevenLabs voice for scripted lines, voiced ahead of
// time (scripts/voice-lines-elevenlabs.mjs). Then the VOICEVOX clip
// (scripts/voice-lines.mjs), and last the browser's own Japanese voice,
// which is what a live AI reply (a line nobody has said before) gets: the
// game voices nothing at runtime, so it costs nothing per line.
import { useCallback, useEffect, useRef, useState } from 'react'
import type { LifePerson } from './life'
import { queryClient } from '../query/client'
import { elevenCastQuery } from '../query/queries'
import { clipPath, elevenClipPath, voiceFor } from './voices'

/** The bits of SpeechRecognition used here (not in TS's DOM types yet). */
interface Recognition {
  lang: string
  interimResults: boolean
  continuous: boolean
  maxAlternatives: number
  start(): void
  stop(): void
  abort(): void
  onresult: ((e: { resultIndex: number; results: ArrayLike<ArrayLike<{ transcript: string }> & { isFinal: boolean }> }) => void) | null
  onerror: ((e: { error: string }) => void) | null
  onend: (() => void) | null
}
type RecognitionCtor = new () => Recognition

const Ctor = (): RecognitionCtor | null => {
  const w = window as unknown as { SpeechRecognition?: RecognitionCtor; webkitSpeechRecognition?: RecognitionCtor }
  return w.SpeechRecognition ?? w.webkitSpeechRecognition ?? null
}

export const canListen = () => typeof window !== 'undefined' && !!Ctor()

const ERRORS: Record<string, string> = {
  'not-allowed': 'The microphone is blocked. Allow it in the address bar, then try again.',
  'service-not-allowed': 'This browser won’t do speech recognition here. Type instead.',
  'no-speech': 'Didn’t hear anything. Try again a little closer to the mic.',
  'audio-capture': 'No microphone found.',
  network: 'Speech recognition needs the internet (the browser sends the audio to its speech service).',
}

/**
 * Listen for Japanese while the player holds Space or the mic button:
 * `start()` opens the mic and keeps it open through pauses; `stop()` (let
 * go) says it at once. `heard` gets the words: the recogniser's final ones
 * if they're in, else after a moment at most (LATE_MS) what it had so far,
 * so the turn ends the moment you let go, not after a silence timeout.
 */
const LATE_MS = 350

export function useListen(heard: (text: string) => void) {
  const [listening, setListening] = useState(false)
  const [interim, setInterim] = useState('')
  const [error, setError] = useState<string | null>(null)
  const rec = useRef<Recognition | null>(null)
  const got = useRef('')
  const mid = useRef('')
  const heardRef = useRef(heard)
  heardRef.current = heard
  /** This turn's words were handed on already (once per turn). */
  const sent = useRef(true)
  const late = useRef(0)
  /** Which turn is listening: an older recogniser still winding down
   *  mustn't touch the new turn's words. */
  const run = useRef(0)
  const deliver = useCallback(() => {
    if (sent.current) return
    sent.current = true
    window.clearTimeout(late.current)
    const text = (got.current || mid.current).trim()
    if (text) heardRef.current(text)
  }, [])

  const start = useCallback(() => {
    const C = Ctor()
    if (!C || rec.current) return
    const r = new C()
    r.lang = 'ja-JP'
    r.interimResults = true
    // Through pauses, until they let go.
    r.continuous = true
    r.maxAlternatives = 1
    // Held again before the last turn's words were in: say those first.
    if (!sent.current) {
      if (!got.current || mid.current.length > got.current.length) got.current = mid.current
      deliver()
    }
    got.current = ''
    mid.current = ''
    sent.current = false
    const mine = ++run.current
    r.onresult = (e) => {
      if (mine !== run.current) return
      let fin = ''
      let now = ''
      for (let i = 0; i < e.results.length; i++) {
        const res = e.results[i]
        if (res.isFinal) fin += res[0].transcript
        else now += res[0].transcript
      }
      got.current = fin || got.current
      // Words still being worked out after the final ones.
      mid.current = now ? fin + now : ''
      if (!now) got.current = fin
      setInterim(fin + now)
    }
    r.onerror = (e) => {
      if (mine !== run.current) return
      if (e.error !== 'aborted') setError(ERRORS[e.error] ?? `Speech recognition failed (${e.error}).`)
    }
    r.onend = () => {
      if (rec.current === r) rec.current = null
      if (mine !== run.current) return
      setListening(false)
      setInterim('')
      deliver()
    }
    rec.current = r
    setError(null)
    setInterim('')
    setListening(true)
    try {
      r.start()
    } catch {
      rec.current = null
      setListening(false)
    }
  }, [deliver])

  const stop = useCallback(() => {
    const r = rec.current
    if (!r) return
    rec.current = null
    setListening(false)
    setInterim('')
    // All final already: say it now. Else give the last words a moment.
    if (!mid.current) {
      deliver()
      r.abort()
      return
    }
    r.stop()
    late.current = window.setTimeout(() => {
      // Take the words in progress as they are.
      if (!got.current || mid.current.length > got.current.length) got.current = mid.current
      deliver()
      r.abort()
    }, LATE_MS)
  }, [deliver])
  useEffect(() => () => rec.current?.abort(), [])
  return { supported: canListen(), listening, interim, error, start, stop }
}

let jaVoice: SpeechSynthesisVoice | null | undefined
const pickVoice = () => {
  if (jaVoice) return jaVoice
  const all = speechSynthesis.getVoices().filter((v) => v.lang.replace('_', '-').startsWith('ja'))
  // Prefer the nicer network / enhanced voices where the system has them.
  jaVoice = all.find((v) => /google|natural|enhanced|premium|kyoko|o-ren/i.test(v.name)) ?? all[0] ?? null
  return jaVoice
}
if (typeof speechSynthesis !== 'undefined') speechSynthesis.addEventListener?.('voiceschanged', () => (jaVoice = undefined))

const said = new Set<SpeechSynthesisUtterance>()

/** The browser's own voice: the last resort, pitched to roughly fit. */
function systemVoice(text: string, p: LifePerson | null, onEnd?: () => void, slow = false) {
  if (typeof speechSynthesis === 'undefined') return onEnd?.()
  const u = new SpeechSynthesisUtterance(text)
  u.lang = 'ja-JP'
  const v = pickVoice()
  if (v) u.voice = v
  // One system voice for everyone, so pitch and pace tell people apart.
  const female = p?.gender?.startsWith('f')
  const age = p?.age ?? 35
  u.pitch = Math.min(2, Math.max(0.1, (female ? 1.25 : 0.75) + (age < 25 ? 0.15 : age > 60 ? -0.15 : 0)))
  u.rate = (age > 60 ? 0.9 : age < 25 ? 1.1 : 1) * (slow ? 0.72 : 1)
  const all = speechSynthesis.getVoices()
  voiceLog?.(`system voice: ${v?.name ?? 'none'} (${all.filter((x) => x.lang.startsWith('ja')).length} ja of ${all.length}) "${text.slice(0, 12)}"`)
  u.onstart = () => voiceLog?.('system voice started')
  u.onend = () => {
    voiceLog?.('system voice ended')
    onEnd?.()
  }
  u.onerror = (e) => {
    voiceLog?.(`system voice error ${e.error}`)
    onEnd?.()
  }
  // Kept until it's said: Safari can drop an utterance nothing points to.
  said.add(u)
  u.addEventListener('end', () => said.delete(u))
  u.addEventListener('error', () => said.delete(u))
  // A clip that failed holds the audio element: let it go, so the voice
  // isn't talking over (or under) a dead player.
  if (media && playing === media) {
    media.removeAttribute('src')
    media.load()
    playing = null
  }
  if (speechSynthesis.paused) speechSynthesis.resume()
  speechSynthesis.speak(u)
  if (voiceLog) setTimeout(() => voiceLog(`system voice state: speaking ${speechSynthesis.speaking} pending ${speechSynthesis.pending} paused ${speechSynthesis.paused}`), 1500)
}

const BASE = import.meta.env.BASE_URL
/** Whether the street has its ElevenLabs voices (the cast file is there). */
const elevenOn = () => queryClient.fetchQuery(elevenCastQuery()).catch(() => false)

/** A line in the ?voicelog box, from elsewhere (game-ai.ts). */
export const voiceNote = (msg: string) => voiceLog?.(msg)

let playing: HTMLAudioElement | null = null
let turn = 0

/** ?voicelog: what each line tried and what happened, on screen (for
 *  phones, which have no console to read). */
const voiceLog =
  typeof location !== 'undefined' && new URLSearchParams(location.search).has('voicelog')
    ? (() => {
        const box = document.createElement('pre')
        box.style.cssText = 'position:fixed;left:4px;top:4px;z-index:99999;max-width:96vw;max-height:40vh;overflow:auto;margin:0;padding:4px 6px;font:11px/1.3 monospace;color:#fff;background:rgba(0,0,0,.75);pointer-events:none;white-space:pre-wrap'
        const lines: string[] = []
        return (msg: string) => {
          if (!box.isConnected) document.body.appendChild(box)
          lines.push(`${new Date().toISOString().slice(14, 21)} ${msg}`)
          box.textContent = lines.slice(-18).join('\n')
        }
      })()
    : null

/** One audio element for every line. iPhones only let a page play sound
 *  that a tap started: a fresh \`new Audio()\` after waiting seconds for a
 *  reply is refused (and the browser voice stays silent too). An element
 *  that played once inside a tap may play again later, so this one is
 *  unlocked on the first tap (unlockVoice) and reused. */
const media = typeof Audio !== 'undefined' ? new Audio() : null
const SILENT = 'data:audio/wav;base64,UklGRrQBAABXQVZFZm10IBAAAAABAAEAQB8AAEAfAAABAAgAZGF0YZABAACAgICAgICAgICAgICAgICAgICAgICAgICAgICAgICAgICAgICAgICAgICAgICAgICAgICAgICAgICAgICAgICAgICAgICAgICAgICAgICAgICAgICAgICAgICAgICAgICAgICAgICAgICAgICAgICAgICAgICAgICAgICAgICAgICAgICAgICAgICAgICAgICAgICAgICAgICAgICAgICAgICAgICAgICAgICAgICAgICAgICAgICAgICAgICAgICAgICAgICAgICAgICAgICAgICAgICAgICAgICAgICAgICAgICAgICAgICAgICAgICAgICAgICAgICAgICAgICAgICAgICAgICAgICAgICAgICAgICAgICAgICAgICAgICAgICAgICAgICAgICAgICAgICAgICAgICAgICAgICAgICAgICAgICAgICAgICAgICAgICAgICAgICAgICAgICAgICAgICAgICAgICAgICAgICAgICAgICAgICAgICAgICAgICAgICAgICAgICAgICA'
let unlocked = false

/** Clips play through Web Audio, the way the city sounds do: on iPhones an
 *  <audio> element told to play seconds after the tap is refused or stays
 *  silent, but an AudioContext started inside a tap keeps playing. */
let ctx: AudioContext | null = null
let source: AudioBufferSourceNode | null = null
const clips = new Map<string, Promise<AudioBuffer | null>>()

/** A clip, decoded; null when there isn't one (a missing clip comes back as
 *  the site's page, not audio). */
function clip(url: string) {
  let got = clips.get(url)
  if (!got) {
    got = fetch(url)
      .then(async (r) => {
        const type = r.headers.get('content-type') ?? ''
        if (!r.ok || !/audio|mpeg|octet/.test(type)) {
          voiceLog?.(`no clip (${r.status} ${type.split(';')[0]}) ${url.slice(-30)}`)
          return null
        }
        return ctx!.decodeAudioData(await r.arrayBuffer())
      })
      .catch((e: unknown) => {
        voiceLog?.(`clip failed ${e instanceof Error ? e.name : e} ${url.slice(-30)}`)
        return null
      })
    clips.set(url, got)
    if (clips.size > 60) clips.delete(clips.keys().next().value!)
  }
  return got
}

/** On the first tap or key: unlock sound for lines that come later. */
export function unlockVoice() {
  if (unlocked) return
  unlocked = true
  voiceLog?.('unlock on tap')
  if (!ctx && typeof AudioContext !== 'undefined') {
    ctx = new AudioContext()
    // A silent blip inside the tap, so iOS lets this context play later.
    const b = ctx.createBufferSource()
    b.buffer = ctx.createBuffer(1, 1, 22050)
    b.connect(ctx.destination)
    b.start()
  }
  if (media && !playing) {
    media.src = SILENT
    media.play().catch(() => (unlocked = false))
  }
  // The browser voice too: a silent, empty line said inside the tap.
  if (typeof speechSynthesis !== 'undefined' && !speechSynthesis.speaking) {
    // A real (if silent) word: iOS skips an empty one, and then doesn't
    // count the tap as having unlocked the voice.
    const u = new SpeechSynthesisUtterance('あ')
    u.lang = 'ja-JP'
    u.onstart = () => voiceLog?.('voice unlock started')
    u.onend = () => voiceLog?.('voice unlock ended')
    u.volume = 0
    speechSynthesis.speak(u)
  }
}
if (typeof window !== 'undefined')
  for (const ev of ['pointerdown', 'touchend', 'keydown']) window.addEventListener(ev, unlockVoice, { capture: true, passive: true })

/** How a line is said: `huh` lines (huh.ts) are voiced by the server when
 *  first asked for, `slow` ones slowly; `sig` is the server's signature on
 *  an easier line it wrote (Reply.easySig). */
export interface SayHow {
  huh?: boolean
  slow?: boolean
  sig?: string
  /** The player's own line (what they picked or typed), in their voice. */
  me?: boolean
}

/**
 * Say a line out loud in the person's voice: their ElevenLabs clip (made
 * ahead of time), else their VOICEVOX clip, else the browser's own voice.
 */
export async function speak(text: string, p: LifePerson | null, onEnd?: () => void, how: SayHow = {}) {
  voiceLog?.(`speak "${text.slice(0, 12)}" ${p ? voiceFor(p) : 'no voice'}`)
  hush()
  const mine = ++turn
  const voice = p ? voiceFor(p) : null
  const viaContext = async (url: string) => {
    if (!ctx) return null
    if (ctx.state !== 'running') await ctx.resume().catch(() => {})
    const buf = await clip(url)
    if (!buf) return false
    if (mine !== turn) return true
    const src = ctx.createBufferSource()
    src.buffer = buf
    src.connect(ctx.destination)
    src.onended = () => {
      if (source === src) source = null
      onEnd?.()
    }
    source = src
    src.start()
    voiceLog?.(`clip playing (web audio, ${ctx.state}) ${url.slice(-30)}`)
    return true
  }
  const play = async (url: string) => (await viaContext(url)) ?? viaElement(url)
  const viaElement = (url: string) =>
    new Promise<boolean>((resolve) => {
      if (mine !== turn) return resolve(true)
      const a = media ?? new Audio()
      playing = a
      a.onended = () => onEnd?.()
      a.onerror = () => {
        voiceLog?.(`clip error ${a.error?.code ?? '?'} ${url.slice(-40)}`)
        resolve(false)
      }
      a.src = url
      a.play().then(
        () => {
          voiceLog?.(`clip playing ${url.slice(-40)}`)
          resolve(true)
        },
        (e: unknown) => {
          voiceLog?.(`clip refused ${e instanceof Error ? e.name : e} ${url.slice(-40)}`)
          resolve(false)
        },
      )
    })
  if (voice && how.huh && (await elevenOn())) {
    const q = new URLSearchParams({ v: voice, t: text, ...(how.slow && { slow: '1' }), ...(how.sig && { sig: how.sig }), ...(how.me && { me: '1' }) })
    if (await play(`${BASE}api/voice/say?${q}`)) return
    // No slow clip: the browser's voice, slowly, rather than the usual pace.
    if (how.slow) {
      if (mine === turn) systemVoice(text, p, onEnd, true)
      return
    }
  }
  if (voice) {
    if (await elevenOn()) {
      if (await play(`${BASE}${elevenClipPath(voice, text)}`)) return
    }
    if (mine === turn && (await play(`${BASE}${clipPath(voice, text)}`))) return
  }
  if (mine === turn) systemVoice(text, p, onEnd, how.slow)
}
voiceLog?.(`voice log on · speechSynthesis ${typeof speechSynthesis !== 'undefined' ? 'yes' : 'no'}`)

/** Whether a line is being said right now (for moving lips). */
export const isSpeaking = () => !!source || (!!playing && !playing.paused && !playing.ended) || (typeof speechSynthesis !== 'undefined' && speechSynthesis.speaking)

export const hush = () => {
  turn++
  if (source) {
    source.onended = null
    try {
      source.stop()
    } catch {
      /* already done */
    }
    source = null
  }
  playing?.pause()
  playing = null
  // Only when something is being said: on iPhones a cancel() right before
  // the next speak() can leave the voice stuck, silent.
  if (typeof speechSynthesis !== 'undefined' && (speechSynthesis.speaking || speechSynthesis.pending)) speechSynthesis.cancel()
}
