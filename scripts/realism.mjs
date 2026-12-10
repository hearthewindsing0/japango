// What the dialogue writers share (the talking-spot scenes in
// fetch-conversations.mjs and the people's talks in life/write-life.mjs):
// structured calls to Claude Opus with what they cost, and the native-ear
// critic that scores every line ("would a Tokyoite of this age, in this
// relationship, actually say exactly this?") so weak lines can be sent back.
import Anthropic from '@anthropic-ai/sdk'
import { appendFile } from 'node:fs/promises'
import { REGISTER_GUIDE } from '../src/game/speech-style.ts'
import { CRITIC_RUBRIC } from '../src/game/spoken-japanese.ts'

export const MODEL = 'claude-opus-5-5'
/** Dollars per million tokens (input, output, cache write, cache read). */
const PRICE = { in: 4, out: 20, write: 5, read: 0.2 }

// One client for the whole run: with workload identity each client trades
// the identity token on its own, and GitHub's token can be traded only once.
export const client = new Anthropic()
const spent = { calls: 0, in: 0, out: 0, write: 0, read: 0 }
let fallbacks = true

/** What the calls so far cost, in one line. */
export const costLine = () =>
  `${spent.calls} calls to ${MODEL}: ${spent.in + spent.write + spent.read} tokens in (${spent.read} from cache), ${spent.out} out, about $${((spent.in * PRICE.in + spent.out * PRICE.out + spent.write * PRICE.write + spent.read * PRICE.read) / 1e6).toFixed(2)}`

/** The run's report and cost in the job summary, when run in Actions. */
export async function summary(title, lines) {
  console.log(`${lines.join('\n')}\n${costLine()}`)
  if (process.env.GITHUB_STEP_SUMMARY && spent.calls) await appendFile(process.env.GITHUB_STEP_SUMMARY, `### ${title}\n${lines.map((r) => `- ${r}`).join('\n')}\n\n${costLine()}\n`)
}

/**
 * One structured call: the reply as parsed JSON, null if declined, or
 * undefined if it couldn't be read. `system` is a string or an array of
 * blocks; the last block is cached (the long instructions repeat).
 */
export async function ask(system, prompt, schema, { effort = 'high', label = '' } = {}) {
  const blocks = (Array.isArray(system) ? system : [system]).map((text, i, all) => ({ type: 'text', text, ...(i === all.length - 1 ? { cache_control: { type: 'ephemeral' } } : {}) }))
  const params = {
    model: MODEL,
    max_tokens: 32000,
    system: blocks,
    output_config: { effort, format: { type: 'json_schema', schema } },
    messages: [{ role: 'user', content: prompt }],
  }
  let res
  try {
    // If a safety check declines the request, the API retries it on a
    // model chosen for that (server-side fallbacks).
    res = fallbacks
      ? await client.beta.messages.stream({ ...params, betas: ['server-side-fallback-2026-07-01'], fallbacks: 'default' }).finalMessage()
      : await client.messages.stream(params).finalMessage()
  } catch (e) {
    if (fallbacks && e instanceof Anthropic.BadRequestError && /fallback/i.test(e.message)) {
      console.warn('  (fallbacks not available; going on without)')
      fallbacks = false
      return ask(system, prompt, schema, { effort, label })
    }
    throw e
  }
  const u = res.usage ?? {}
  spent.calls++
  spent.in += u.input_tokens ?? 0
  spent.out += u.output_tokens ?? 0
  spent.write += u.cache_creation_input_tokens ?? 0
  spent.read += u.cache_read_input_tokens ?? 0
  if (res.stop_reason === 'refusal') {
    console.warn(`  ${label}: declined (${res.stop_details?.category ?? 'no reason'})`)
    return null
  }
  try {
    return JSON.parse(res.content.find((b) => b.type === 'text')?.text ?? '')
  } catch {
    console.warn(`  ${label}: unreadable reply (${res.stop_reason})`)
    return undefined
  }
}

// ---- The native-ear critic ----

const CRITIC = `You are a native Japanese speaker from Tokyo with a sharp ear for how people really talk, reviewing dialogue written for a game that must sound exactly like real life. Be strict: a line that is merely correct is not good enough.

${CRITIC_RUBRIC}

${REGISTER_GUIDE}`

const SCORE = { type: 'integer', enum: [1, 2, 3, 4, 5] }
const CRITIQUE_SCHEMA = {
  type: 'object',
  additionalProperties: false,
  required: ['lines', 'natural', 'distinct', 'register', 'story', 'summary'],
  properties: {
    lines: {
      type: 'array',
      description: 'One entry per line, in order',
      items: {
        type: 'object',
        additionalProperties: false,
        required: ['line', 'score', 'problem', 'better'],
        properties: {
          line: { type: 'integer', description: 'Index of the line, from 0' },
          score: SCORE,
          problem: { type: 'string', description: 'What is off, in one short English sentence, or "" for 4 and 5' },
          better: { type: 'string', description: 'A better Japanese line, or "" for 4 and 5' },
        },
      },
    },
    natural: SCORE,
    distinct: SCORE,
    register: SCORE,
    story: SCORE,
    summary: { type: 'string', description: 'One or two English sentences: the scene overall, and what would make it more real' },
  },
}

/** The critic's scores for a scene: `brief` is who is talking and where,
 *  `transcript` the numbered lines. */
export const critique = (brief, transcript, label) => ask(CRITIC, `${brief}\n\nThe scene as written:\n${transcript}`, CRITIQUE_SCHEMA, { label: `${label} critic` })

export const weakest = (q) => Math.min(...q.lines.map((l) => l.score))
export const passes = (q) => !!q && weakest(q) >= 4 && Math.min(q.natural, q.distinct, q.register, q.story) >= 4

/** The critic's notes on the weak lines, for a rewrite prompt. */
export function notesFor(q) {
  const notes = q.lines
    .filter((l) => l.score < 4)
    .map((l) => `- Line ${l.line} (${l.score}/5): ${l.problem}${l.better ? ` Suggested: ${l.better}` : ''}`)
    .join('\n')
  return `A native Tokyo speaker reviewed it: natural ${q.natural}/5, distinct voices ${q.distinct}/5, register ${q.register}/5, story ${q.story}/5. ${q.summary}
Lines that a native would notice were written:
${notes || '(none flagged, but see the overall scores)'}`
}

/** The critic's last word, kept with a scene for spot checks. */
export const qaOf = (q, rounds) =>
  q?.lines?.length
    ? {
        model: MODEL,
        rounds,
        natural: q.natural,
        distinct: q.distinct,
        register: q.register,
        story: q.story,
        summary: q.summary,
        lines: q.lines.map((l) => l.score),
        notes: q.lines.filter((l) => l.score < 4).map((l) => ({ line: l.line, score: l.score, problem: l.problem })),
      }
    : undefined

/**
 * Draft, then critic and rewrite until every line passes or `rounds`
 * rewrites are spent. `draft()` and `rewrite(c, notes)` return a checked
 * scene or null; `transcript(c)` numbers its lines for the critic.
 */
export async function refine({ draft, rewrite, brief, transcript, rounds = 2, label }) {
  const first = await draft()
  if (!first) return null
  let c = first
  let q = null
  let n = 0
  for (;;) {
    q = await critique(brief, transcript(c), label)
    if (!q?.lines?.length) break
    console.log(`  ${label} round ${n}: weakest line ${weakest(q)}/5, natural ${q.natural}, distinct ${q.distinct}, register ${q.register}, story ${q.story}`)
    if (passes(q) || n >= rounds) break
    const r = await rewrite(c, notesFor(q))
    if (!r) {
      console.warn(`  ${label}: rewrite unusable, keeping the last version`)
      break
    }
    c = r
    n++
  }
  return { c, q, rounds: n, draft: first }
}
