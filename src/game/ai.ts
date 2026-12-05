// Bring your own AI: live, unscripted replies when the player talks to
// someone. Off by default; scripted lines stay free for everyone.
//
// The player connects their own account: "Sign in with OpenRouter" (OAuth
// with PKCE, which hands the page a key of theirs), or a pasted OpenRouter
// or Anthropic key. The key stays in this browser and calls go straight
// from the browser to the provider, so there is no server of ours and no
// cost to the game.
import { mutationOptions } from '@tanstack/react-query'
import { runMutation } from '../query/client'
import { sendJson } from '../query/http'
import { loadAvatar } from './avatar'
import { briefFor } from './bonds'
import { englishOf } from './english'
import { aiFetch } from './gate'
import type { LifePerson } from './life'
import { chatMessages, parseReply, persona, type Reply, type ReplyRequest, type Turn } from './npc-prompt'
import { listenerFrom, styleOf } from './speech-style'

export type { Reply, Turn } from './npc-prompt'

/** What the Worker needs to play this person (worker/npc-reply.ts). */
function replyRequest(p: LifePerson, group: LifePerson[], turns: Turn[], ctx: { place: string; time: string }): ReplyRequest {
  const { id, name, family, nameEn, age, gender, occupation, personality, mood, approach: a } = p
  return {
    person: {
      id,
      name,
      family,
      nameEn,
      age,
      gender,
      occupation,
      personality,
      mood,
      style: styleOf(p),
      approach: a && { openness: a.openness, register: a.register, topics: a.topics, knows: a.knows, avoids: a.avoids, ...englishOf(p) },
    },
    others: group
      .filter((g) => g.id !== p.id)
      .map(({ id: oid, name, family, age: oage, occupation }) => {
        const rel = p.relations?.find((r) => r.id === oid)?.is
        return { name, family, age: oage, occupation, is: rel ? listenerFrom(rel, age, oage) : undefined }
      }),
    turns,
    place: ctx.place,
    time: ctx.time,
    player: loadAvatar()?.kana || undefined,
    bond: briefFor(p),
  }
}

/** Claude on the game's own key, through the invite gate (worker/gate.ts). */
async function gameReply(req: ReplyRequest): Promise<Reply> {
  const res = await aiFetch('reply', { method: 'POST', headers: { 'content-type': 'application/json' }, body: JSON.stringify(req) })
  const body = (await res.json().catch(() => ({}))) as Partial<Reply> & { error?: string }
  if (!res.ok || !body.ja) throw new Error(body.error ?? `AI request failed (${res.status})`)
  return body as Reply
}

export interface AiSettings {
  provider: 'openrouter' | 'anthropic'
  key: string
  model: string
  /** How they connected, for the settings window. */
  via: 'signin' | 'key'
}

const KEY = 'japango.ai'
const VERIFIER = 'japango.ai.verifier'
/** Defaults: small, quick and cheap is right for one-line replies. */
export const DEFAULT_MODEL = { openrouter: 'anthropic/claude-haiku-5.5', anthropic: 'claude-haiku-5-5' }

export function loadAi(): AiSettings | null {
  try {
    const s = JSON.parse(localStorage.getItem(KEY) ?? 'null') as AiSettings | null
    return s?.key ? s : null
  } catch {
    return null
  }
}

export function saveAi(s: AiSettings | null) {
  try {
    if (s) localStorage.setItem(KEY, JSON.stringify(s))
    else localStorage.removeItem(KEY)
  } catch {
    // Private window: works until the page closes.
  }
  window.dispatchEvent(new Event('japango:ai'))
}

/** A pasted key: which provider it's for, from its prefix. */
export function aiFromKey(key: string): AiSettings | null {
  const k = key.trim()
  if (k.startsWith('sk-ant-')) return { provider: 'anthropic', key: k, model: DEFAULT_MODEL.anthropic, via: 'key' }
  if (k.startsWith('sk-or-')) return { provider: 'openrouter', key: k, model: DEFAULT_MODEL.openrouter, via: 'key' }
  return null
}

const b64url = (bytes: ArrayBuffer | Uint8Array) =>
  btoa(String.fromCharCode(...new Uint8Array(bytes)))
    .replace(/\+/g, '-')
    .replace(/\//g, '_')
    .replace(/=+$/, '')

/** Off to OpenRouter's sign-in page; it comes back here with ?code=. */
export async function signInOpenRouter() {
  const verifier = b64url(crypto.getRandomValues(new Uint8Array(32)))
  const challenge = b64url(await crypto.subtle.digest('SHA-256', new TextEncoder().encode(verifier)))
  sessionStorage.setItem(VERIFIER, verifier)
  const back = `${location.origin}${location.pathname}`
  location.href = `https://openrouter.ai/auth?callback_url=${encodeURIComponent(back)}&code_challenge=${challenge}&code_challenge_method=S256`
}

/** Trades the sign-in code for the player's OpenRouter key (once: a code
 *  can't be used twice, so no retries). */
const exchangeCode = mutationOptions({
  mutationKey: ['ai', 'openrouter-key'],
  retry: 0,
  mutationFn: ({ code, verifier }: { code: string; verifier: string }) =>
    sendJson<{ key?: string }>('https://openrouter.ai/api/v1/auth/keys', { code, code_verifier: verifier, code_challenge_method: 'S256' }),
})

/** On load: finish an OpenRouter sign-in if we've just come back from one. */
export async function finishSignIn(): Promise<'connected' | 'failed' | null> {
  const q = new URLSearchParams(location.search)
  const code = q.get('code')
  const verifier = sessionStorage.getItem(VERIFIER)
  if (!code || !verifier) return null
  sessionStorage.removeItem(VERIFIER)
  q.delete('code')
  history.replaceState(null, '', `${location.pathname}${q.size ? `?${q}` : ''}${location.hash}`)
  try {
    const { key } = await runMutation(exchangeCode, { code, verifier })
    if (!key) return 'failed'
    saveAi({ provider: 'openrouter', key, model: DEFAULT_MODEL.openrouter, via: 'signin' })
    return 'connected'
  } catch {
    return 'failed'
  }
}

/** Ask the player's AI (or the game's, with an invite pass) what this
 *  person says next. */
export async function npcReply(
  /** The player's own AI, or null for the game's (invited players). */
  ai: AiSettings | null,
  p: LifePerson,
  group: LifePerson[],
  turns: Turn[],
  ctx: { place: string; time: string },
): Promise<Reply> {
  const req = replyRequest(p, group, turns, ctx)
  if (!ai) return gameReply(req)
  const system = persona(req)
  const messages = chatMessages(turns)
  let res: Response
  if (ai.provider === 'anthropic') {
    res = await fetch('https://api.anthropic.com/v1/messages', {
      method: 'POST',
      headers: {
        'Content-Type': 'application/json',
        'x-api-key': ai.key,
        'anthropic-version': '2023-06-01',
        'anthropic-dangerous-direct-browser-access': 'true',
      },
      body: JSON.stringify({ model: ai.model, max_tokens: 400, system, messages }),
    })
  } else {
    res = await fetch('https://openrouter.ai/api/v1/chat/completions', {
      method: 'POST',
      headers: {
        'Content-Type': 'application/json',
        Authorization: `Bearer ${ai.key}`,
        'X-Title': 'Naka Naka',
        'HTTP-Referer': location.origin,
      },
      body: JSON.stringify({ model: ai.model, max_tokens: 400, messages: [{ role: 'system', content: system }, ...messages] }),
    })
  }
  const body = (await res.json().catch(() => ({}))) as {
    error?: { message?: string } | string
    content?: { type: string; text?: string }[]
    choices?: { message?: { content?: string } }[]
  }
  if (!res.ok) {
    const msg = typeof body.error === 'string' ? body.error : body.error?.message
    throw new Error(res.status === 401 ? 'Your AI key was refused. Reconnect it in AI settings.' : (msg ?? `AI request failed (${res.status})`))
  }
  const text = ai.provider === 'anthropic' ? (body.content?.find((c) => c.type === 'text')?.text ?? '') : (body.choices?.[0]?.message?.content ?? '')
  return parseReply(text)
}

// OpenRouter's model list: openRouterModelsQuery (src/query/queries.ts).

/** A reply from the person being talked to, as a mutation (Approach.tsx):
 *  never retried (the player can just say it again) and tried at once even
 *  offline, so a dead connection shows as an error, not a long wait. */
export const npcReplyMutation = mutationOptions({
  mutationKey: ['ai', 'reply'],
  networkMode: 'always',
  retry: 0,
  mutationFn: (v: { ai: AiSettings | null; person: LifePerson; group: LifePerson[]; turns: Turn[]; ctx: { place: string; time: string } }) =>
    npcReply(v.ai, v.person, v.group, v.turns, v.ctx),
})
