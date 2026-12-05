// POST /api/ai/reply: what a person on the street says back to the player,
// written by Claude on the game's own key (ANTHROPIC_API_KEY, a Worker
// secret). Only for invited players, through the gate and its daily caps
// (worker/gate.ts); players who bring their own AI call it from the browser
// instead (src/game/ai.ts). The prompt is built here from the person's
// details (src/game/npc-prompt.ts), never taken whole from the browser, and
// everything is size-capped so a pass can't be used as a general chatbot.
import { chatMessages, parseReply, persona, type NpcProfile, type ReplyRequest, type Turn } from '../src/game/npc-prompt'
import { cleanStyle, LISTENERS, type Listener } from '../src/game/speech-style'

/** Small, quick and cheap is right for one or two spoken sentences. */
export const MODEL = 'claude-haiku-5-5'

const json = (body: unknown, status = 200) =>
  new Response(JSON.stringify(body), { status, headers: { 'content-type': 'application/json', 'cache-control': 'no-store' } })

const str = (v: unknown, max: number) => (typeof v === 'string' ? v.slice(0, max).trim() : '')
const num = (v: unknown, lo: number, hi: number) => (typeof v === 'number' && isFinite(v) ? Math.min(hi, Math.max(lo, Math.round(v))) : lo)
const pick = <T extends string>(v: unknown, ok: readonly T[]): T | undefined => (ok.includes(v as T) ? (v as T) : undefined)
const list = (v: unknown, n: number, max: number) => (Array.isArray(v) ? v.slice(0, n).map((x) => str(x, max)).filter(Boolean) : [])

/** The request with every field checked and cut to size, or null. */
export function cleanRequest(body: unknown): ReplyRequest | null {
  const b = body as Partial<ReplyRequest> | null
  const p = b?.person as Partial<NpcProfile> | undefined
  if (!p || typeof p !== 'object') return null
  const a = p.approach
  const person: NpcProfile = {
    id: str(p.id, 64),
    name: str(p.name, 20),
    family: str(p.family, 20),
    nameEn: str(p.nameEn, 40),
    age: num(p.age, 10, 100),
    gender: str(p.gender, 12),
    occupation: str(p.occupation, 60),
    personality: str(p.personality, 300),
    mood: str(p.mood, 120),
    style: cleanStyle(p.style),
    approach:
      a && typeof a === 'object'
        ? {
            openness: str(a.openness, 20),
            register: str(a.register, 20),
            topics: list(a.topics, 8, 60),
            knows: list(a.knows, 8, 60),
            avoids: str(a.avoids, 200),
            english: pick(a.english, ['none', 'little', 'conversational', 'fluent'] as const),
            foreigners: pick(a.foreigners, ['welcoming', 'neutral', 'reserved', 'refuses'] as const),
          }
        : undefined,
  }
  if (!person.name) return null
  const others = (Array.isArray(b?.others) ? b.others.slice(0, 4) : []).map((o) => ({
    name: str(o?.name, 20),
    family: str(o?.family, 20),
    age: num(o?.age, 10, 100),
    occupation: str(o?.occupation, 60),
    is: LISTENERS.includes(o?.is as Listener) ? o.is : undefined,
  }))
  const turns: Turn[] = (Array.isArray(b?.turns) ? b.turns.slice(-16) : [])
    .map((t) => ({ who: t?.who === 'npc' ? ('npc' as const) : ('player' as const), ja: str(t?.ja, 300) }))
    .filter((t) => t.ja)
  if (!turns.some((t) => t.who === 'player')) return null
  const bd = b?.bond
  const bond =
    bd && typeof bd === 'object'
      ? {
          level: num(bd.level, 0, 4) as 0 | 1 | 2 | 3 | 4,
          met: num(bd.met, 0, 100000),
          ago: str(bd.ago, 30),
          warmth: num(bd.warmth, -5, 10),
          memories: list(bd.memories, 12, 160),
          heard: list(bd.heard, 6, 200),
        }
      : undefined
  return { person, others, turns, place: str(b?.place, 40) || 'Roppongi', time: str(b?.time, 60), player: str(b?.player, 30) || undefined, bond }
}

export async function npcReply(req: Request, key: string | undefined) {
  if (req.method !== 'POST') return json({ error: 'method not allowed' }, 405)
  if (!key) return json({ error: 'no AI on this server yet' }, 503)
  const r = cleanRequest(await req.json().catch(() => null))
  if (!r) return json({ error: 'bad request' }, 400)
  const res = await fetch('https://api.anthropic.com/v1/messages', {
    method: 'POST',
    headers: { 'content-type': 'application/json', 'x-api-key': key, 'anthropic-version': '2023-06-01' },
    body: JSON.stringify({ model: MODEL, max_tokens: 400, system: persona(r), messages: chatMessages(r.turns) }),
  })
  if (!res.ok) {
    console.error('Anthropic', res.status, (await res.text()).slice(0, 300))
    return json({ error: 'the AI is unavailable right now' }, 502)
  }
  const body = (await res.json()) as { content?: { type: string; text?: string }[] }
  try {
    return json(parseReply(body.content?.find((c) => c.type === 'text')?.text ?? ''))
  } catch {
    return json({ error: 'the AI gave an odd answer; try again' }, 502)
  }
}
