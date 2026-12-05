// The player's account (worker/account.ts, worker/auth.ts). Everyone plays
// as a guest first: an anonymous id in this browser, a card in a cookie.
// Signing in (Google, Apple, an email link or a passkey) saves the guest
// into an account, so the character, stamps, card and the people who
// remember you come along on any device.
//
// After any sign-in (some leave the page and come back), refresh() sees
// the session and "claims" this browser's guest: the Worker moves it into
// the account and answers with the account's player id and character,
// which this browser keeps from then on.

import { passkeyClient } from '@better-auth/passkey/client'
import { createAuthClient } from 'better-auth/client'
import { magicLinkClient } from 'better-auth/client/plugins'
import { useSyncExternalStore } from 'react'
import { loadAvatar, saveAvatar, type Avatar } from './avatar'
import { playerId, setPlayerId } from './progress'
import { clearStore } from './store'
import { flush as flushBonds } from './bonds'

export type Method = 'google' | 'apple' | 'email' | 'passkey'

export type AccountState =
  | { status: 'loading' }
  /** No API (plain `vite` dev, offline), or accounts aren't set up. */
  | { status: 'off' }
  | { status: 'guest'; methods: Method[] }
  | { status: 'signed'; methods: Method[]; email: string; name: string }

const auth = createAuthClient({
  baseURL: typeof location === 'undefined' ? 'http://localhost' : location.origin,
  basePath: '/api/auth',
  plugins: [magicLinkClient(), passkeyClient()],
})

let state: AccountState = { status: 'loading' }
const listeners = new Set<() => void>()
const set = (s: AccountState) => {
  state = s
  listeners.forEach((l) => l())
}
const subscribe = (l: () => void) => (listeners.add(l), () => void listeners.delete(l))

export const useAccount = () => useSyncExternalStore(subscribe, () => state)
export const accountState = () => state

interface Me {
  methods: Method[]
  user: { email: string; name: string } | null
  player?: string | null
  avatar?: Avatar | null
}

/** Looks up who's signed in; if someone is and this browser's guest isn't
 *  theirs yet, saves it into their account. */
export async function refresh(): Promise<AccountState> {
  let me: Me
  try {
    const res = await fetch('/api/account', { credentials: 'same-origin' })
    if (!res.ok || !res.headers.get('content-type')?.includes('json')) throw new Error('no api')
    me = (await res.json()) as Me
  } catch {
    set({ status: 'off' })
    return state
  }
  if (!me.methods.length) set({ status: 'off' })
  else if (!me.user) set({ status: 'guest', methods: me.methods })
  else {
    if (!me.player || me.player !== playerId()) await claim()
    else if (me.avatar && !loadAvatar()) applyAccountAvatar(me.avatar)
    set({
      status: 'signed',
      methods: me.methods,
      email: me.user.email,
      name: me.user.name,
    })
  }
  return state
}

function applyAccountAvatar(a: Avatar) {
  saveAvatar(a, { fromAccount: true })
  window.dispatchEvent(new Event('japango:avatar-loaded'))
}

async function claim() {
  try {
    const res = await fetch('/api/account/claim', {
      method: 'POST',
      credentials: 'same-origin',
      headers: { 'content-type': 'application/json' },
      body: JSON.stringify({ player: playerId(), avatar: loadAvatar() }),
    })
    if (!res.ok) return
    const r = (await res.json()) as { player: string; avatar: Avatar | null }
    // The account's character wins over one just made as a guest.
    if (r.avatar && JSON.stringify(r.avatar) !== JSON.stringify(loadAvatar())) applyAccountAvatar(r.avatar)
    setPlayerId(r.player)
  } catch {
    // Try again next load.
  }
}

// A changed character goes up to the account (avatar.ts sends this).
if (typeof window !== 'undefined')
  window.addEventListener('japango:avatar', (e) => {
    if (state.status !== 'signed') return
    void fetch('/api/account/avatar', {
      method: 'PUT',
      credentials: 'same-origin',
      headers: { 'content-type': 'application/json' },
      body: JSON.stringify({ avatar: (e as CustomEvent<Avatar>).detail }),
    }).catch(() => {})
  })

/** Where a sign-in that leaves the page comes back to: straight into play
 *  when there's a character here, else the title (Continue shows up once
 *  the account's character is in). */
const backTo = () => `${location.origin}/${loadAvatar() ? '?play' : ''}`

const errorOf = (e: { error?: { message?: string } | null } | undefined) => e?.error?.message ?? null

export async function signInWith(provider: 'google' | 'apple'): Promise<string | null> {
  const r = await auth.signIn.social({
    provider,
    callbackURL: backTo(),
    errorCallbackURL: backTo(),
  })
  return errorOf(r)
}

/** Emails a sign-in link. null when sent, else what went wrong. */
export async function emailLink(email: string): Promise<string | null> {
  const r = await auth.signIn.magicLink({
    email,
    callbackURL: backTo(),
    errorCallbackURL: backTo(),
  })
  return errorOf(r)
}

export async function signInPasskey(): Promise<string | null> {
  const r = await auth.signIn.passkey()
  const err = errorOf(r as { error?: { message?: string } | null })
  if (!err) await refresh()
  return err
}

/** Adds a passkey to the signed-in account (Face ID, a fingerprint, the
 *  phone's screen lock...), for quicker sign-ins later. */
export async function addPasskey(): Promise<string | null> {
  const r = await auth.passkey.addPasskey({
    name: navigator.platform || 'Passkey',
  })
  return errorOf(r as { error?: { message?: string } | null } | undefined)
}

/**
 * Signs out, and takes this account's game off this browser (it might be
 * a shared computer): character, progress, bonds (IndexedDB), AI key. The next player
 * here starts fresh as a guest.
 */
export async function signOut() {
  // Anything not yet uploaded goes up first, while still signed in.
  await flushBonds().catch(() => {})
  await auth.signOut().catch(() => {})
  await clearStore().catch(() => {})
  try {
    for (const k of Object.keys(localStorage)) if (k.startsWith('japango.')) localStorage.removeItem(k)
  } catch {
    // nothing kept
  }
  location.href = '/'
}

// ---- Asking guests to save ----

const ASKED = 'japango.saveAsked'

/** Has this guest been asked to save at this moment already? */
export function asked(when: 'arrived' | 'topup') {
  try {
    return (localStorage.getItem(ASKED) ?? '').split(',').includes(when)
  } catch {
    return true
  }
}

export function markAsked(when: 'arrived' | 'topup') {
  try {
    const now = (localStorage.getItem(ASKED) ?? '').split(',').filter(Boolean)
    if (!now.includes(when)) localStorage.setItem(ASKED, [...now, when].join(','))
  } catch {
    // ask again next time, then
  }
}

/** Should a guest be asked to save now? Only when accounts are on. */
export const shouldAsk = (when: 'arrived' | 'topup') => state.status === 'guest' && !asked(when)
