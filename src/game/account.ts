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
  user: { email: string; name: string } | null
  player?: string | null
  avatar?: Avatar | null
}

/** Who's signed in (null: no API here, so no accounts). */
export const accountQuery = () =>
  queryOptions({
    queryKey: ['account'],
    queryFn: ({ signal }) =>
      getJson<Me>('/api/account', { credentials: 'same-origin', signal }).catch((e) => (e instanceof HttpError ? null : Promise.reject(e))),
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
  },
})

/** Looks up who's signed in; if someone is and this browser's guest isn't
 *  theirs yet, saves it into their account. */
export async function refresh(): Promise<AccountState> {
  await queryClient.invalidateQueries({ queryKey: accountQuery().queryKey, refetchType: 'none' })
  const me = await queryClient.fetchQuery(accountQuery()).catch(() => null)
  if (me?.user) {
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
export const shouldAsk = (when: 'arrived' | 'topup') => accountState().status === 'guest' && !asked(when)
