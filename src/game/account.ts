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
import { mutationOptions, queryOptions, useQuery } from '@tanstack/react-query'
import { createAuthClient } from 'better-auth/client'
import { magicLinkClient } from 'better-auth/client/plugins'
import { queryClient, runMutation } from '../query/client'
import { HttpError, getJson, sendJson } from '../query/http'
import { loadAvatar, saveAvatar, type Avatar } from './avatar'
import { flush as flushBonds } from './bonds'
import { playerId, setPlayerId } from './progress'
import { clearStore } from './store'
import { humanToken } from './turnstile'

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

interface Me {
  methods: Method[]
  /** Turnstile's site key when email links need the human check. */
  turnstile?: string | null
  user: { email: string; name: string } | null
  player?: string | null
  avatar?: Avatar | null
  /** Signed out, and this browser's player id belongs to an account. */
  owned?: boolean
}

// ---- Accounts used on this device ----
// Kept apart from the game data (not a japango.* key), so signing out or
// switching accounts doesn't forget them: the title then offers "Continue
// as ..." for the last one, signing in the way it was used last time.

export interface KnownAccount {
  email: string
  method: Method
  at: number
}

const KNOWN = 'nakanaka.accounts'
const PENDING = 'nakanaka.signingInWith'

export function knownAccounts(): KnownAccount[] {
  try {
    const list = JSON.parse(localStorage.getItem(KNOWN) ?? '[]') as KnownAccount[]
    return Array.isArray(list) ? list.filter((a) => a?.email).sort((a, b) => b.at - a.at) : []
  } catch {
    return []
  }
}

function remember(email: string, method: Method) {
  try {
    const list = [{ email, method, at: Date.now() }, ...knownAccounts().filter((a) => a.email !== email)].slice(0, 5)
    localStorage.setItem(KNOWN, JSON.stringify(list))
  } catch {
    // not remembered; they'll pick it again
  }
}

/** Takes an account off this device's list. */
export function forgetAccount(email: string) {
  try {
    localStorage.setItem(KNOWN, JSON.stringify(knownAccounts().filter((a) => a.email !== email)))
  } catch {
    // ignore
  }
}

/** How the sign-in now under way was started, for remember(). */
function signingInWith(m: Method) {
  try {
    sessionStorage.setItem(PENDING, m)
  } catch {
    // remembered as an email sign-in, then
  }
}

/** Who's signed in (null: no API here, so no accounts). */
export const accountQuery = () =>
  queryOptions({
    queryKey: ['account'],
    queryFn: ({ signal }) =>
      getJson<Me>(`/api/account?player=${playerId() ?? ''}`, { credentials: 'same-origin', signal }).catch((e) => (e instanceof HttpError ? null : Promise.reject(e))),
    structuralSharing: true,
    retry: 1,
  })

const LOADING: AccountState = { status: 'loading' }
const OFF: AccountState = { status: 'off' }
/** Me → state (a select: only worked out again when the answer changes). */
function toState(me: Me | null): AccountState {
  if (!me?.methods.length) return OFF
  if (!me.user) return { status: 'guest', methods: me.methods }
  return { status: 'signed', methods: me.methods, email: me.user.email, name: me.user.name }
}

export function useAccount(): AccountState {
  const q = useQuery({ ...accountQuery(), select: toState })
  return q.data ?? (q.isError ? OFF : LOADING)
}

/** The account as it is right now, for code outside React. */
export function accountState(): AccountState {
  const q = queryClient.getQueryState(accountQuery().queryKey)
  return !q || q.status === 'pending' ? LOADING : toState((q.data as Me | null | undefined) ?? null)
}

function applyAccountAvatar(a: Avatar) {
  saveAvatar(a, { fromAccount: true })
  window.dispatchEvent(new Event('japango:avatar-loaded'))
}

/** Saves this browser's guest into the signed-in account; the account's
 *  player id and character come back and this browser keeps them. */
const claim = mutationOptions({
  mutationKey: ['account', 'claim'],
  scope: { id: 'account' },
  mutationFn: () => sendJson<{ player: string; avatar: Avatar | null }>('/api/account/claim', { player: playerId(), avatar: loadAvatar() }, 'POST', { credentials: 'same-origin' }),
  retry: 1,
  onSuccess: (r) => {
    // The account's character wins over one just made as a guest.
    if (r.avatar && JSON.stringify(r.avatar) !== JSON.stringify(loadAvatar())) applyAccountAvatar(r.avatar)
    setPlayerId(r.player)
    queryClient.setQueryData(accountQuery().queryKey, (me: Me | null | undefined) => (me ? { ...me, player: r.player, avatar: r.avatar } : me))
    // The guest's card joins the account on its next look.
    void queryClient.invalidateQueries({ queryKey: ['card'] })
    // Accounts get more free AI replies.
    void queryClient.invalidateQueries({ queryKey: ['ai', 'allowance'] })
  },
})

/** Looks up who's signed in; if someone is and this browser's guest isn't
 *  theirs yet, saves it into their account. */
export async function refresh(): Promise<AccountState> {
  await queryClient.invalidateQueries({ queryKey: accountQuery().queryKey, refetchType: 'none' })
  const me = await queryClient.fetchQuery(accountQuery()).catch(() => null)
  if (me && !me.user && me.owned) {
    // Signed out (or the session ran out) while this browser still holds
    // an account's game: clear it and start from the title, which offers
    // to continue as that account or play as someone new.
    await leave()
    return accountState()
  }
  if (me?.user) {
    let pending: Method | null = null
    try {
      pending = sessionStorage.getItem(PENDING) as Method | null
      sessionStorage.removeItem(PENDING)
    } catch {
      // ignore
    }
    remember(me.user.email, pending ?? knownAccounts().find((a) => a.email === me.user!.email)?.method ?? 'email')
    if (!me.player || me.player !== playerId()) await runMutation(claim, undefined).catch(() => {})
    else if (me.avatar && !loadAvatar()) applyAccountAvatar(me.avatar)
  }
  return accountState()
}

const saveAvatarRemote = mutationOptions({
  mutationKey: ['account', 'avatar'],
  scope: { id: 'account' },
  mutationFn: (avatar: Avatar) => sendJson<unknown>('/api/account/avatar', { avatar }, 'PUT', { credentials: 'same-origin' }),
  retry: 2,
})

// A changed character goes up to the account (avatar.ts sends this).
if (typeof window !== 'undefined')
  window.addEventListener('japango:avatar', (e) => {
    if (accountState().status === 'signed') void runMutation(saveAvatarRemote, (e as CustomEvent<Avatar>).detail).catch(() => {})
  })

/** Where a sign-in that leaves the page comes back to: straight into play
 *  when there's a character here, else the title (Continue shows up once
 *  the account's character is in). */
const backTo = () => `${location.origin}/${loadAvatar() ? '?play' : ''}`

const errorOf = (e: { error?: { message?: string } | null } | undefined) => e?.error?.message ?? null

export async function signInWith(provider: 'google' | 'apple'): Promise<string | null> {
  signingInWith(provider)
  const r = await auth.signIn.social({
    provider,
    callbackURL: backTo(),
    errorCallbackURL: backTo(),
  })
  return errorOf(r)
}

/** Emails a sign-in link. null when sent, else what went wrong. */
export async function emailLink(email: string): Promise<string | null> {
  signingInWith('email')
  // The human check first, when the server wants one (worker/auth.ts).
  const key = queryClient.getQueryData<Me | null>(accountQuery().queryKey)?.turnstile
  let token: string | undefined
  if (key) {
    try {
      token = await humanToken(key, 'sign-in')
    } catch (e) {
      return e instanceof Error ? e.message : 'Couldn’t check you’re a person.'
    }
  }
  const r = await auth.signIn.magicLink({
    email,
    callbackURL: backTo(),
    errorCallbackURL: backTo(),
    ...(token && { fetchOptions: { headers: { 'x-captcha-response': token } } }),
  })
  return errorOf(r)
}

export async function signInPasskey(): Promise<string | null> {
  signingInWith('passkey')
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
 * Signs in again as an account used on this device before, the way it
 * was used last time. An email sign-in sends the link: the answer then
 * says so ('sent'); else null, or what went wrong.
 */
export async function resumeAccount(a: KnownAccount): Promise<string | null> {
  if (a.method === 'google' || a.method === 'apple') return signInWith(a.method)
  if (a.method === 'passkey') return signInPasskey()
  return (await emailLink(a.email)) ?? 'sent'
}

/**
 * Switching accounts: signs out, and takes this account's game off this
 * browser (it might be a shared computer): character, progress, bonds
 * (IndexedDB), AI key. The title then offers the accounts used here, or a
 * new character.
 */
export async function signOut() {
  // Anything not yet uploaded goes up first, while still signed in.
  await flushBonds().catch(() => {})
  await auth.signOut().catch(() => {})
  await leave()
}

/** Clears this browser's game (not its list of accounts), back to the title. */
async function leave() {
  await clearStore().catch(() => {})
  queryClient.clear()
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
export function asked(when: 'arrived') {
  try {
    return (localStorage.getItem(ASKED) ?? '').split(',').includes(when)
  } catch {
    return true
  }
}

export function markAsked(when: 'arrived') {
  try {
    const now = (localStorage.getItem(ASKED) ?? '').split(',').filter(Boolean)
    if (!now.includes(when)) localStorage.setItem(ASKED, [...now, when].join(','))
  } catch {
    // ask again next time, then
  }
}

const NEVER = 'japango.saveNever'

/** The guest ticked "Don't ask me again": no more save prompts by
 *  themselves (the Save button, and charging the card, still ask). */
export function neverAsk() {
  try {
    return localStorage.getItem(NEVER) === '1'
  } catch {
    return false
  }
}

export function setNeverAsk(never: boolean) {
  try {
    if (never) localStorage.setItem(NEVER, '1')
    else localStorage.removeItem(NEVER)
  } catch {
    // asks again next visit
  }
}

/** Should a guest be asked to save now? Only when accounts are on. */
export const shouldAsk = (when: 'arrived') => accountState().status === 'guest' && !asked(when) && !neverAsk()

/** After a conversation: every time, until they save or say never. */
export const shouldAskAfterTalk = () => accountState().status === 'guest' && !neverAsk()
