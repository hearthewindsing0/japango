import { BUILDS, GENDERS, GLASSES, HAIRS, HATS, HEIGHTS, OUTFITS, SKIN_TONES, presetFor, randomAvatar, type Avatar } from '../game/avatar'
import { EXPRESSIONS, GESTURES, type Clip, type Expression } from '../game/people3d/expressions'
import { BODY_TYPES, MODEL_STYLES } from '../game/people3d/styles'
import type { Settings } from './Characters'

// WebMCP: the playground's controls as tools, so an AI agent in the browser
// can design a character in detail. Uses document.modelContext.registerTool
// (Chrome's WebMCP; navigator.modelContext on older builds). Each tool is
// unregistered by aborting the signal passed at registration.
// https://developer.chrome.com/docs/ai/webmcp/imperative-api

export interface PlaygroundApi {
  get: () => Settings
  set: (p: Partial<Settings>) => void
  reset: () => void
  play: (clip: Clip) => void
  info: () => { clips: string[]; faceKeys: string[]; parts: string[]; bones: string[] }
  /** PNG data URL of the stage, at most `size` px wide. */
  snapshot: (size: number) => string | null
}

interface Tool {
  name: string
  description: string
  inputSchema: Record<string, unknown>
  annotations?: { readOnlyHint?: boolean }
  execute: (input: Record<string, unknown>) => Promise<unknown>
}
interface ModelContext {
  registerTool: (tool: Tool, opts?: { signal?: AbortSignal }) => unknown
}

const HEX = /^#[0-9a-fA-F]{6}$/
const values = <T extends string>(cs: { v: T }[]) => cs.map((c) => c.v)
const clamp = (v: unknown, lo: number, hi: number) => Math.min(hi, Math.max(lo, Number(v)))
const color = { type: 'string', pattern: '^#[0-9a-fA-F]{6}$', description: 'Hex color like #e5484d' }
const unit = (description: string) => ({ type: 'number', minimum: 0, maximum: 1, description })

const LOOK = {
  gender: values(GENDERS),
  hair: values(HAIRS),
  outfit: values(OUTFITS),
  glasses: values(GLASSES),
  hat: values(HATS),
  height: values(HEIGHTS),
  build: values(BUILDS),
}

/** What the agent sees of the character. */
function describe(api: PlaygroundApi) {
  const s = api.get()
  const { name: _n, kana: _k, v: _v, ...look } = s.avatar
  return {
    look,
    body: { shape: s.shape ?? 'from build/gender', head: s.head, hands: s.hands, arms: s.arms, legs: s.legs },
    face: s.face ? { custom: s.face } : { expression: s.expression },
    talking: s.talking,
    say: s.say,
    animation: { loop: s.clip, speed: s.speed, holdFrame: s.scrub },
    view: { shot: s.shot, turntable: s.spin },
  }
}

export function tools(api: PlaygroundApi): Tool[] {
  return [
    {
      name: 'get_character',
      description: 'Read the character on the stage: look, body, face, animation and view. Also lists every allowed value (hair styles, outfits, skin swatches, face keys, clips), so call this first.',
      inputSchema: { type: 'object', properties: {} },
      annotations: { readOnlyHint: true },
      execute: async () => {
        const i = api.info()
        return {
          character: describe(api),
          options: {
            ...LOOK,
            skinSwatches: SKIN_TONES.map((t) => ({ color: t.c, name: t.en })),
            expressions: Object.keys(EXPRESSIONS),
            faceKeys: i.faceKeys,
            loopClips: i.clips.filter((c) => !GESTURES.some((g) => g.clip === c)),
            gestures: GESTURES.map((g) => g.clip),
            parts: i.parts,
          },
        }
      },
    },
    {
      name: 'set_look',
      description: 'Change how the character looks: gender, body type, hair, outfit, glasses, hat, height, build, colors (any hex color; skin usually one of the skin swatches) and backpack. Only the fields given change. Changing gender resets hair/outfit/colors to that gender\'s defaults unless you pass them too.',
      inputSchema: {
        type: 'object',
        properties: {
          gender: { type: 'string', enum: LOOK.gender },
          hair: { type: 'string', enum: LOOK.hair },
          outfit: { type: 'string', enum: LOOK.outfit },
          glasses: { type: 'string', enum: LOOK.glasses },
          hat: { type: 'string', enum: LOOK.hat },
          height: { type: 'string', enum: LOOK.height },
          build: { type: 'string', enum: LOOK.build },
          body: { type: 'string', enum: ['classic', ...new Set([...BODY_TYPES.woman, ...BODY_TYPES.man].map((b) => b.id))], description: "Body type for the character's gender (women: " + BODY_TYPES.woman.map((b) => b.id).join(', ') + '; men: ' + BODY_TYPES.man.map((b) => b.id).join(', ') + '); classic = the old body shaped by build' },
          skin: color,
          hairColor: color,
          top: color,
          bottom: color,
          accent: { ...color, description: 'Cap, beanie, backpack and stripe color' },
          backpack: { type: 'boolean' },
          random: { type: 'boolean', description: 'Start from a random look, then apply the other fields' },
        },
      },
      execute: async (input) => {
        let a: Avatar = api.get().avatar
        if (input.random) a = randomAvatar(a)
        if (typeof input.gender === 'string' && LOOK.gender.includes(input.gender as Avatar['gender'])) a = presetFor(input.gender as Avatar['gender'], { ...a, gender: input.gender as Avatar['gender'] })
        const bad: string[] = []
        for (const k of ['hair', 'outfit', 'glasses', 'hat', 'height', 'build'] as const) {
          const v = input[k]
          if (v === undefined) continue
          if ((LOOK[k] as string[]).includes(v as string)) a = { ...a, [k]: v }
          else bad.push(`${k}=${String(v)}`)
        }
        if (typeof input.body === 'string') {
          if (input.body === 'classic') a = { ...a, body: undefined }
          else if (BODY_TYPES[a.gender].some((b) => b.id === input.body)) a = { ...a, body: input.body }
          else bad.push(`body=${input.body} (not a ${a.gender}'s body type)`)
        }
        for (const k of ['skin', 'hairColor', 'top', 'bottom', 'accent'] as const) {
          const v = input[k]
          if (v === undefined) continue
          if (typeof v === 'string' && HEX.test(v)) a = { ...a, [k]: v.toLowerCase() }
          else bad.push(`${k}=${String(v)}`)
        }
        if (typeof input.backpack === 'boolean') a = { ...a, backpack: input.backpack }
        api.set({ avatar: a, ...(input.build || input.gender || input.random ? { shape: null } : {}) })
        return { ok: bad.length === 0, ignored: bad, character: describe(api) }
      },
    },
    {
      name: 'set_body',
      description: 'Shape the body. feminine/sturdy/slim blend body shapes (0..1 each, mixable). head, hands, arms (thickness), legs (thickness) are size multipliers, 1 = normal.',
      inputSchema: {
        type: 'object',
        properties: {
          feminine: unit('0 = masculine frame, 1 = feminine frame'),
          sturdy: unit('Broader, heavier'),
          slim: unit('Thinner'),
          head: { type: 'number', minimum: 0.7, maximum: 1.5 },
          hands: { type: 'number', minimum: 0.6, maximum: 1.6 },
          arms: { type: 'number', minimum: 0.6, maximum: 1.6 },
          legs: { type: 'number', minimum: 0.6, maximum: 1.6 },
          resetShape: { type: 'boolean', description: 'Go back to the shape implied by gender and build' },
        },
      },
      execute: async (input) => {
        const s = api.get()
        const base = s.shape ?? { feminine: s.avatar.gender === 'woman' ? 1 : 0, sturdy: s.avatar.build === 'sturdy' ? 1 : 0, slim: s.avatar.build === 'slim' ? 1 : 0 }
        const shape = { ...base }
        for (const k of ['feminine', 'sturdy', 'slim'] as const) if (input[k] !== undefined) shape[k] = clamp(input[k], 0, 1)
        const p: Partial<Settings> = { shape: input.resetShape ? null : shape }
        if (input.head !== undefined) p.head = clamp(input.head, 0.7, 1.5)
        for (const k of ['hands', 'arms', 'legs'] as const) if (input[k] !== undefined) p[k] = clamp(input[k], 0.6, 1.6)
        api.set(p)
        return { ok: true, character: describe(api) }
      },
    },
    {
      name: 'set_face',
      description: 'Set the facial expression. Either pick a preset `expression`, or give `keys`: face shape-key weights 0..1 (names from get_character options.faceKeys, e.g. smile, laugh, wide, browUp, browWorried, blush, sweat, mouthO, lookLeft). With `mix: true`, keys are added on top of the current face instead of replacing it. Also controls talking (lip-sync to a kana line).',
      inputSchema: {
        type: 'object',
        properties: {
          expression: { type: 'string', enum: Object.keys(EXPRESSIONS) },
          keys: { type: 'object', additionalProperties: { type: 'number', minimum: 0, maximum: 1 } },
          mix: { type: 'boolean' },
          talking: { type: 'boolean' },
          say: { type: 'string', description: 'Japanese line (kana works best) the lips follow while talking' },
        },
      },
      execute: async (input) => {
        const s = api.get()
        const p: Partial<Settings> = {}
        let expression = s.expression
        if (typeof input.expression === 'string' && input.expression in EXPRESSIONS) {
          expression = input.expression as Expression
          p.expression = expression
          p.face = null
        }
        const ignored: string[] = []
        if (input.keys && typeof input.keys === 'object') {
          const known = new Set(api.info().faceKeys)
          const start: Record<string, number> = input.mix ? { ...(s.face ?? EXPRESSIONS[expression]) } : {}
          for (const [k, v] of Object.entries(input.keys as Record<string, unknown>)) {
            if (known.size && !known.has(k)) ignored.push(k)
            else start[k] = clamp(v, 0, 1)
          }
          p.face = start
        }
        if (typeof input.talking === 'boolean') p.talking = input.talking
        if (typeof input.say === 'string') p.say = input.say.slice(0, 200)
        api.set(p)
        return { ok: ignored.length === 0, ignoredKeys: ignored, character: describe(api) }
      },
    },
    {
      name: 'animate',
      description: 'Animation: `loop` sets the looping body clip (Idle, Walk, Talk, Think...), `gesture` plays a one-shot (Nod, Bow, Wave, Laugh, Scratch, Shrug...), `speed` scales playback (0..2), `holdFrame` freezes the loop at 0..1 through it (null to play again).',
      inputSchema: {
        type: 'object',
        properties: {
          loop: { type: 'string' },
          gesture: { type: 'string' },
          speed: { type: 'number', minimum: 0, maximum: 2 },
          holdFrame: { type: ['number', 'null'], minimum: 0, maximum: 1 },
        },
      },
      execute: async (input) => {
        const clips = api.info().clips
        const p: Partial<Settings> = {}
        const ignored: string[] = []
        if (typeof input.loop === 'string') {
          if (!clips.length || clips.includes(input.loop)) p.clip = input.loop
          else ignored.push(`loop=${input.loop}`)
        }
        if (input.speed !== undefined) p.speed = clamp(input.speed, 0, 2)
        if (input.holdFrame !== undefined) p.scrub = input.holdFrame === null ? null : clamp(input.holdFrame, 0, 1)
        api.set(p)
        if (typeof input.gesture === 'string') {
          if (!clips.length || clips.includes(input.gesture)) api.play(input.gesture as Clip)
          else ignored.push(`gesture=${input.gesture}`)
        }
        return { ok: ignored.length === 0, ignored, availableClips: clips }
      },
    },
    {
      name: 'set_view',
      description: 'Camera and stage: shot full|face|torso|styles, model style (blocky toy to realistic), turntable spins the character.',
      inputSchema: {
        type: 'object',
        properties: {
          shot: { type: 'string', enum: ['full', 'face', 'torso', 'styles', 'bodies', 'looks'], description: 'styles = all 10 model styles side by side; bodies = the 10 candidate body types; looks = every material look' },
          modelStyle: { type: 'string', enum: MODEL_STYLES.map((m) => m.id), description: 'Kind of model, from blocky toy to realistic: ' + MODEL_STYLES.map((m) => `${m.id} (${m.note})`).join('; ') },
          turntable: { type: 'boolean' },
        },
      },
      execute: async (input) => {
        const p: Partial<Settings> = {}
        if (input.shot === 'full' || input.shot === 'face' || input.shot === 'torso' || input.shot === 'styles' || input.shot === 'bodies' || input.shot === 'looks') p.shot = input.shot
        if (typeof input.modelStyle === 'string' && MODEL_STYLES.some((m) => m.id === input.modelStyle)) p.modelStyle = input.modelStyle
        if (typeof input.turntable === 'boolean') p.spin = input.turntable
        api.set(p)
        return { ok: true, view: describe(api).view }
      },
    },
    {
      name: 'snapshot',
      description: 'Picture of the stage right now, as a PNG data URL, so you can check your design. Set the view first for a close-up.',
      inputSchema: { type: 'object', properties: { width: { type: 'number', minimum: 128, maximum: 1024, description: 'Default 512' } } },
      annotations: { readOnlyHint: true },
      execute: async (input) => {
        const image = api.snapshot(input.width ? clamp(input.width, 128, 1024) : 512)
        return image ? { image } : { error: 'Stage not ready yet' }
      },
    },
    {
      name: 'export_character',
      description: 'The whole design as JSON, to save or share. Pass it back to import_character to restore it.',
      inputSchema: { type: 'object', properties: {} },
      annotations: { readOnlyHint: true },
      execute: async () => api.get(),
    },
    {
      name: 'import_character',
      description: 'Restore a design from export_character JSON (or reset: true for the default character).',
      inputSchema: { type: 'object', properties: { character: { type: 'object' }, reset: { type: 'boolean' } } },
      execute: async (input) => {
        if (input.reset) api.reset()
        else if (input.character && typeof input.character === 'object') {
          const c = input.character as Partial<Settings>
          api.set({ ...c, avatar: { ...api.get().avatar, ...(c.avatar ?? {}) } })
        }
        return { ok: true, character: describe(api) }
      },
    },
  ]
}

/** Registers the tools while the playground is open. */
export function registerTools(api: PlaygroundApi): () => void {
  const doc = document as Document & { modelContext?: ModelContext }
  const nav = navigator as Navigator & { modelContext?: ModelContext }
  const mc = doc.modelContext ?? nav.modelContext
  if (!mc?.registerTool) return () => {}
  const ctl = new AbortController()
  for (const t of tools(api)) {
    try {
      void Promise.resolve(mc.registerTool(t, { signal: ctl.signal })).catch(() => {})
    } catch {
      /* a tool with this name is already registered */
    }
  }
  return () => ctl.abort()
}
