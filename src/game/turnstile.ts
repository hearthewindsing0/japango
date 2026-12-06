// Cloudflare Turnstile, the human check in front of the game's free AI
// replies and the email sign-in links (worker/abuse.ts). Real browsers
// usually pass without seeing anything; only when Cloudflare isn't sure
// does a small "Quick check" card show the box to tick (HumanCheck.tsx).
// The script loads only when a check is needed.

import { useSyncExternalStore } from 'react'

interface Turnstile {
  render(el: HTMLElement, o: Record<string, unknown>): string
  remove(id: string): void
}
declare global {
  interface Window {
    turnstile?: Turnstile
  }
}

const SRC = 'https://challenges.cloudflare.com/turnstile/v0/api.js?render=explicit'
let script: Promise<Turnstile> | null = null

function load(): Promise<Turnstile> {
  if (window.turnstile) return Promise.resolve(window.turnstile)
  script ??= new Promise<Turnstile>((resolve, reject) => {
    const s = document.createElement('script')
    s.src = SRC
    s.async = true
    s.onload = () => (window.turnstile ? resolve(window.turnstile) : reject(new Error('no turnstile')))
    s.onerror = () => {
      script = null
      s.remove()
      reject(new Error('Couldn’t load the human check. Check your connection and try again.'))
    }
    document.head.appendChild(s)
  })
  return script
}

// ---- Which card is showing (the host holding the widget), if any ----
let showing: HTMLElement | null = null
const listeners = new Set<() => void>()
function show(on: HTMLElement | null) {
  showing = on
  listeners.forEach((l) => l())
}
export const useHumanCheck = () =>
  useSyncExternalStore(
    (l) => (listeners.add(l), () => listeners.delete(l)),
    () => showing,
    () => null,
  )

/** Where the widget goes: the newest HumanCheck card mounted (the one in
 *  an open window beats the game's), else the page. */
const hosts: HTMLElement[] = []
export function addHumanHost(el: HTMLElement) {
  hosts.push(el)
  return () => void hosts.splice(hosts.indexOf(el), 1)
}

let cancel: (() => void) | null = null
/** The player closed the card. */
export const cancelHumanCheck = () => cancel?.()

const pending = new Map<string, Promise<string>>()

/** A fresh Turnstile token for `action` (each one works once). */
export function humanToken(siteKey: string, action: string): Promise<string> {
  const p = pending.get(action)
  if (p) return p
  const run = (async () => {
    const ts = await load()
    return new Promise<string>((resolve, reject) => {
      const el = document.createElement('div')
      const into = hosts.at(-1) ?? document.body
      into.appendChild(el)
      let id = ''
      const done = () => {
        show(null)
        cancel = null
        try {
          if (id) ts.remove(id)
        } catch {
          // already gone
        }
        el.remove()
      }
      const fail = (msg: string) => () => {
        done()
        reject(new Error(msg))
      }
      cancel = fail('Check cancelled.')
      id = ts.render(el, {
        sitekey: siteKey,
        action,
        appearance: 'interaction-only',
        size: 'flexible',
        callback: (t: string) => {
          done()
          resolve(t)
        },
        'before-interactive-callback': () => show(into),
        'error-callback': fail('Couldn’t check you’re a person. Try again.'),
        'timeout-callback': fail('The check timed out. Try again.'),
        'unsupported-callback': fail('This browser can’t do the human check. Try another browser, or use your own AI.'),
      })
    })
  })().finally(() => pending.delete(action))
  pending.set(action, run)
  return run
}
