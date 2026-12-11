// The game's own AI (worker/npc-reply.ts): FREE_GUEST free live replies,
// FREE_ACCOUNT more with an account, then ¥10 a reply from the KAERU card,
// for players who haven't brought their own AI (ai.ts). How many are left is a query, ['ai', 'allowance'];
// each reply's answer brings the new count with it.

import { voiceNote } from './speech'
import { mutationOptions, queryOptions, useQuery } from '@tanstack/react-query'
import { queryClient } from '../query/client'
import { HttpError, getJson, sendJson } from '../query/http'
import { replyRequest, type Reply, type ReplyCtx, type Turn } from './ai'
import type { AiAllowance } from './free-ai'
import type { LifePerson } from './life'
import { playerId } from '../state/player'
import { humanToken } from './turnstile'

export const allowanceQuery = () =>
  queryOptions({
    queryKey: ['ai', 'allowance'],
    queryFn: ({ signal }) =>
      getJson<AiAllowance>(`/api/ai/reply?player=${playerId() ?? ''}`, { credentials: 'same-origin', signal })
        // No API here (local dev) or it's down: no game AI.
        .catch((e) => (e instanceof HttpError ? null : Promise.reject(e))),
    // It changes when signing in or out (and the daily pause lifts at
    // midnight in Tokyo).
    staleTime: 5 * 60_000,
    refetchOnWindowFocus: true,
    retry: 1,
  })

/** The game's AI, if this server has one: free replies left, etc. */
export function useAllowance(): AiAllowance | null {
  return useQuery(allowanceQuery()).data ?? null
}

/** Why the game's AI didn't answer. */
export type Out = 'free-used' | 'low' | 'sign-in'

export class GameAiError extends Error {
  readonly out: Out | null
  constructor(message: string, out: Out | null) {
    super(message)
    this.out = out
  }
}

/** What this person says next, from the game's AI. */
export async function gameReply(p: LifePerson, group: LifePerson[], turns: Turn[], ctx: ReplyCtx, pay: boolean): Promise<Reply> {
  const body = { ...replyRequest(p, group, turns, ctx), player: playerId(), ...(pay && { pay: 'card' }) }
  const send = (turnstile?: string) =>
    sendJson<{ reply: Reply; voiced?: string; paid: number; allowance: AiAllowance }>('/api/ai/reply', { ...body, ...(turnstile && { turnstile }) }, 'POST', {
      credentials: 'same-origin',
    })
  /** A Turnstile token, when free replies need the human check. */
  const check = async (a: AiAllowance | null | undefined) => {
    if (!a?.turnstile || a.human || a.left <= 0) return undefined
    try {
      return await humanToken(a.turnstile, 'ai-reply')
    } catch (e) {
      throw new GameAiError(e instanceof Error ? e.message : 'Couldn’t check you’re a person.', null)
    }
  }
  try {
    let got
    try {
      got = await send(await check(queryClient.getQueryData<AiAllowance | null>(allowanceQuery().queryKey)))
    } catch (e) {
      // The pass ran out (or the network changed): check, then once more.
      const a = e instanceof HttpError && e.status === 403 ? (e.body as { error?: string; allowance?: AiAllowance } | undefined) : undefined
      if (a?.error !== 'human' || !a.allowance) throw e
      got = await send(await check({ ...a.allowance, human: false }))
    }
    queryClient.setQueryData(allowanceQuery().queryKey, got.allowance)
    voiceNote(`server voice: ${got.voiced ?? 'n/a'}`)
    // The card's balance changed.
    if (got.paid) void queryClient.invalidateQueries({ queryKey: ['card'] })
    return got.reply
  } catch (e) {
    if (e instanceof GameAiError) throw e
    if (!(e instanceof HttpError)) throw new GameAiError('No connection. Try again.', null)
    const body = (e.body ?? {}) as { error?: string; allowance?: AiAllowance; signIn?: boolean }
    if (body.allowance) queryClient.setQueryData(allowanceQuery().queryKey, body.allowance)
    if (e.status === 402) throw new GameAiError('', body.error === 'low' ? 'low' : 'free-used')
    if (e.status === 401 && body.signIn) throw new GameAiError('', 'sign-in')
    throw new GameAiError(body.error ?? `They didn’t answer (${e.status}). Try again.`, null)
  }
}

export const gameReplyMutation = mutationOptions({
  mutationKey: ['ai', 'game-reply'],
  networkMode: 'always',
  retry: 0,
  mutationFn: (v: { person: LifePerson; group: LifePerson[]; turns: Turn[]; ctx: ReplyCtx; pay: boolean }) =>
    gameReply(v.person, v.group, v.turns, v.ctx, v.pay),
})
