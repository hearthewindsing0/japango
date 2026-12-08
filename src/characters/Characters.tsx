import { ContactShadows, Html, OrbitControls } from '@react-three/drei'
import { Canvas, useFrame } from '@react-three/fiber'
import { Suspense, useEffect, useRef, useState } from 'react'
import * as THREE from 'three'
import { BUILDS, DEFAULT_AVATAR, GENDERS, GLASSES, HAIRS, HATS, HEIGHTS, HEIGHT_SCALE, OUTFITS, SKIN_TONES, presetFor, randomAvatar, type Avatar, type Choice } from '../game/avatar'
import { EXPRESSIONS, EXPRESSION_NAMES, GESTURES, GESTURE_FOR, type Clip, type Expression } from '../game/people3d/expressions'
import { AVATAR_SCALE, AvatarFigure } from '../game/AvatarFigure'
import { Person3D } from '../game/people3d/Person3D'
import { BODY_TYPES, MATERIAL_LOOKS, MODEL_STYLES, lookOf, type ModelStyle } from '../game/people3d/styles'
import { Button, UiRoot } from '../ui'
import { registerTools } from './webmcp'

// /characters/: the character playground. Plays with the modeled people
// (public/characters/man.glb and woman.glb, built in Blender by
// scripts/characters/build_base.py --gender) live:
//  - look, body shape, bone sizes, every face key, clips, speed, scrub;
//  - drop any .glb on the page to try it (works on the deployed site too);
//  - in `bun run dev`, saving man.glb / woman.glb (e.g. Ctrl+S in Blender with
//    scripts/characters/blender_autoexport.py) reloads the model here.
// Settings stay in localStorage. URL: ?ui=0 hides the panel,
// ?shot=face|torso|styles|bodies|looks, ?style=<MODEL_STYLES id>, ?material=<MATERIAL_LOOKS id>, ?expr=<name>, ?seed=<n>, ?pose=Clip&t=0.5.

const params = new URLSearchParams(location.search)
const KEY = 'nakanaka.playground'

function seeded(seed: number) {
  let s = seed >>> 0 || 1
  return () => ((s = (s * 1664525 + 1013904223) >>> 0) / 2 ** 32)
}

export interface Settings {
  avatar: Avatar
  shape: { feminine: number; sturdy: number; slim: number } | null
  head: number
  hands: number
  arms: number
  legs: number
  expression: Expression
  face: Record<string, number> | null
  talking: boolean
  say: string
  clip: string
  speed: number
  scrub: number | null
  shot: 'full' | 'face' | 'torso' | 'styles' | 'bodies' | 'looks'
  /** MATERIAL_LOOKS id: how skin, hair and clothes are shaded ('style' = the style's own). */
  material: string
  /** MODEL_STYLES id: which kind of model, from blocky toy to realistic. */
  modelStyle: string
  spin: boolean
}

const DEFAULTS: Settings = {
  avatar: DEFAULT_AVATAR,
  shape: null,
  head: 1,
  hands: 1,
  arms: 1,
  legs: 1,
  expression: 'neutral',
  face: null,
  talking: false,
  say: 'こんにちは、ろっぽんぎへようこそ',
  clip: 'Idle',
  speed: 1,
  scrub: null,
  shot: 'full',
  modelStyle: 'chibi-anime',
  material: 'style',
  spin: false,
}

function initial(): Settings {
  let s: Settings = DEFAULTS
  try {
    const kept = JSON.parse(localStorage.getItem(KEY) ?? 'null')
    if (kept && typeof kept === 'object') s = { ...DEFAULTS, ...kept, avatar: { ...DEFAULT_AVATAR, ...kept.avatar } }
  } catch {
    /* fresh start */
  }
  // URL params win (screenshots, links).
  const seed = params.get('seed')
  if (seed) s = { ...s, avatar: randomAvatar(DEFAULT_AVATAR, seeded(Number(seed))) }
  const expr = params.get('expr') as Expression | null
  if (expr && expr in EXPRESSIONS) s = { ...s, expression: expr, face: null }
  const shot = params.get('shot')
  if (shot === 'face' || shot === 'torso' || shot === 'styles' || shot === 'bodies' || shot === 'looks') s = { ...s, shot }
  const mat = params.get('material')
  if (mat && MATERIAL_LOOKS.some((l) => l.id === mat)) s = { ...s, material: mat }
  const ms = params.get('style')
  if (ms && MODEL_STYLES.some((m) => m.id === ms)) s = { ...s, modelStyle: ms }
  if (params.get('talk') === '1') s = { ...s, talking: true }
  if (params.get('walk') === '1') s = { ...s, clip: 'Walk' }
  return s
}

function Spin({ on, children }: { on: boolean; children: React.ReactNode }) {
  const g = useRef<THREE.Group>(null)
  useFrame((_, dt) => {
    if (on && g.current) g.current.rotation.y += dt * 0.6
  })
  useEffect(() => {
    if (!on && g.current) g.current.rotation.y = (Number(params.get('turn') ?? 0) * Math.PI) / 180
  }, [on])
  return <group ref={g}>{children}</group>
}

type Info = { clips: string[]; faceKeys: string[]; parts: string[]; bones: string[] }

/** Where the face is, per model style (for the face camera). */
export function faceY(m: ModelStyle, a: Avatar) {
  const hs = HEIGHT_SCALE[a.height]
  const woman = a.gender === 'woman'
  const y: Record<string, number> = { toy: 1.45, chibi: 1.66, 'chibi-anime': 1.66, anime: 1.63, 'anime-cel': 1.63, 'anime-tall': 1.58 }
  if (m.id.startsWith('real') || m.id === 'film' || m.id === 'semi') return (woman ? 1.58 : 1.71) * hs + (m.id === 'film' ? 0.02 : 0)
  return (y[m.id] ?? 1.63) * hs
}

export const styleOf = (id: string) => MODEL_STYLES.find((m) => m.id === id) ?? MODEL_STYLES[3]

/** One person in a model style: the toy figure or a Person3D. */
function StyledPerson({ m, s, url, ...rest }: { m: ModelStyle; s: Settings; url: string | null } & Partial<Omit<React.ComponentProps<typeof Person3D>, 'url'>>) {
  if (!url) return (
    <group scale={AVATAR_SCALE * 0.8}>
      <AvatarFigure avatar={s.avatar} />
    </group>
  )
  const bones = { ...(rest.bones ?? {}) } as Record<string, number | [number, number, number]>
  for (const [k, v] of Object.entries(m.bones ?? {})) bones[k] = (typeof bones[k] === 'number' ? (bones[k] as number) : 1) * v
  // 'style' = the style's own drawing; any other pick overrides it.
  const look = lookOf(s.material)
  const drawn = !look ? { shading: m.shading, outline: m.outline, anime: lookOf(m.anime) } : look.id === 'matte' ? { shading: 'lambert' as const, outline: 0 } : { shading: 'anime' as const, outline: look.line, anime: look }
  return <Person3D url={url} avatar={s.avatar} expression={s.expression} face={s.face ?? undefined} talking={s.talking} say={s.say} {...rest} bones={bones} {...drawn} />
}

/** Back row stands higher, front row lower and closer. */
const spot = (i: number): [number, number, number] => [((i % 5) - 2) * 0.62, -Math.floor(i / 5) * 0.75, Math.floor(i / 5) * 0.5]

/** Every model style side by side, like a class photo, to pick a direction. */
function Lineup({ s, target }: { s: Settings; target: [number, number, number] }) {
  // Labels mount after the first frame: an Html made in the very first
  // render can miss the canvas's container and never show.
  const [labels, setLabels] = useState(false)
  useEffect(() => setLabels(true), [])
  return (
    <>
      <hemisphereLight args={['#fff6e8', '#c9b49a', 1.6]} />
      <directionalLight position={[2.5, 6, 5]} intensity={2.3} color="#ffe6c4" />
      <directionalLight position={[-4, 3, -2]} intensity={0.7} color="#dfe8ff" />
      {MODEL_STYLES.map((m, i) => {
        const url = m.file ? m.file(s.avatar.gender) : null
        return (
          <group key={m.id} position={spot(i)}>
            <Suspense fallback={null}>
              <StyledPerson m={m} s={s} url={url} castShadow={false} />
            </Suspense>
          </group>
        )
      })}
      {/* The first Html in this scene never shows up (seen in headless
          Chromium); an empty one takes that spot. */}
      {labels && <Html />}
      {labels &&
        MODEL_STYLES.map((m, i) => (
          <Html key={'l' + m.id} position={[spot(i)[0], spot(i)[1] + 1.95, spot(i)[2]]} center style={{ pointerEvents: 'none', whiteSpace: 'nowrap', fontSize: 13, color: '#3a3330', background: '#fffaf0cc', padding: '1px 6px', borderRadius: 6 }}>
            <b>{i + 1}</b> {m.en}
          </Html>
        ))}
      <OrbitControls makeDefault target={target} />
    </>
  )
}

/** One row, so no body hides another. */
const row = (i: number): [number, number, number] => [(i - 4.5) * 0.52, 0, 0]

/** The 10 candidate body types (chibi anime heads), side by side. */
function BodyLineup({ s, target }: { s: Settings; target: [number, number, number] }) {
  const [labels, setLabels] = useState(false)
  useEffect(() => setLabels(true), [])
  const g = s.avatar.gender
  const url = g === 'woman' ? '/characters/chibi-woman.glb' : '/characters/chibi-man.glb'
  const types = BODY_TYPES[g]
  return (
    <>
      <hemisphereLight args={['#fff6e8', '#c9b49a', 1.6]} />
      <directionalLight position={[2.5, 6, 5]} intensity={2.3} color="#ffe6c4" />
      <directionalLight position={[-4, 3, -2]} intensity={0.7} color="#dfe8ff" />
      {types.map((t, i) => {
        const k = t.legs
        // Longer legs push the feet down; lift the person to stand on the floor.
        const lift = 0.875 * 1.1 * (k - 1)
        const [x, y, z] = row(i)
        return (
          <group key={t.en} position={[x, y + lift, z]}>
            <Suspense fallback={null}>
              <Person3D url={url} avatar={s.avatar} parts={['HeadMesh', 'Face', 'Hair_' + s.avatar.hair, 'Body_b' + i, 'Shoes']} bones={{ LeftUpLeg: [1, k, 1], RightUpLeg: [1, k, 1], LeftLeg: [1, k, 1], RightLeg: [1, k, 1] }} expression={s.expression} castShadow={false} />
            </Suspense>
          </group>
        )
      })}
      {labels && <Html />}
      {labels &&
        types.map((t, i) => (
          <Html key={'l' + t.en} position={[row(i)[0], 2.0, 0]} center style={{ pointerEvents: 'none', whiteSpace: 'nowrap', fontSize: 13, color: '#3a3330', background: '#fffaf0cc', padding: '1px 6px', borderRadius: 6 }}>
            <b>{i + 1}</b> {t.en}
          </Html>
        ))}
      <OrbitControls makeDefault target={target} />
    </>
  )
}

/** Body types picked for comparing materials: Hourglass and Athletic V. */
const LOOK_BODY = { woman: 2, man: 1 } as const
const lookSpot = (i: number): [number, number, number] => [(i - (MATERIAL_LOOKS.length - 1) / 2) * 0.62, 0, 0]

/** One chibi anime person in every material look, side by side. */
function LooksLineup({ s, target }: { s: Settings; target: [number, number, number] }) {
  const [labels, setLabels] = useState(false)
  useEffect(() => setLabels(true), [])
  const g = s.avatar.gender
  const url = g === 'woman' ? '/characters/chibi-woman.glb' : '/characters/chibi-man.glb'
  const b = LOOK_BODY[g]
  const k = BODY_TYPES[g][b].legs
  const lift = 0.875 * 1.1 * (k - 1)
  return (
    <>
      <hemisphereLight args={['#fff6e8', '#c9b49a', 1.6]} />
      <directionalLight position={[2.5, 6, 5]} intensity={2.3} color="#ffe6c4" />
      <directionalLight position={[-4, 3, -2]} intensity={0.7} color="#dfe8ff" />
      {MATERIAL_LOOKS.map((l, i) => (
        <group key={l.id} position={[lookSpot(i)[0], lift, 0]}>
          <Suspense fallback={null}>
            <Person3D url={url} avatar={s.avatar} parts={['HeadMesh', 'Face', 'Hair_' + s.avatar.hair, 'Body_b' + b, 'Shoes']} bones={{ LeftUpLeg: [1, k, 1], RightUpLeg: [1, k, 1], LeftLeg: [1, k, 1], RightLeg: [1, k, 1] }} expression={s.expression} castShadow={false} {...(l.id === 'matte' ? { shading: 'lambert' as const } : { shading: 'anime' as const, outline: l.line, anime: l })} />
          </Suspense>
        </group>
      ))}
      {labels && <Html />}
      {labels &&
        MATERIAL_LOOKS.map((l, i) => (
          <Html key={'l' + l.id} position={[lookSpot(i)[0], 2.0, 0]} center style={{ pointerEvents: 'none', whiteSpace: 'nowrap', fontSize: 13, color: '#3a3330', background: '#fffaf0cc', padding: '1px 6px', borderRadius: 6 }}>
            <b>{String.fromCharCode(65 + i)}</b> {l.en}
          </Html>
        ))}
      <OrbitControls makeDefault target={target} />
    </>
  )
}

function Stage({ s, url, gesture, gestureKey, onInfo }: { s: Settings; url: string | null; gesture: Clip | null; gestureKey: number; onInfo: (i: Info) => void }) {
  const gap = 0
  const m = styleOf(s.modelStyle)
  const hs = HEIGHT_SCALE[s.avatar.height]
  const pose = params.get('pose')
  const freeze = pose ? { clip: pose as Clip, t: Number(params.get('t') ?? 0.5) } : s.scrub !== null ? { clip: s.clip as Clip, t: s.scrub } : undefined
  const walking = s.clip === 'Walk'
  const arm = (k: number): [number, number, number] => [k, 1, k]
  const bones: Record<string, number | [number, number, number]> = {
    'Head': s.head,
    'LeftHand': s.hands,
    'RightHand': s.hands,
    'LeftArm': arm(s.arms),
    'RightArm': arm(s.arms),
    'LeftForeArm': arm(s.arms),
    'RightForeArm': arm(s.arms),
    'LeftUpLeg': arm(s.legs),
    'RightUpLeg': arm(s.legs),
    'LeftLeg': arm(s.legs),
    'RightLeg': arm(s.legs),
  }
  const target: [number, number, number] = s.shot === 'face' ? [gap, faceY(m, s.avatar), 0] : s.shot === 'torso' ? [gap, 1.15, 0] : s.shot === 'styles' ? [0, 1.15 * hs, 0.25] : [0, 1.0, 0]
  if (s.shot === 'styles') return <Lineup s={s} target={target} />
  if (s.shot === 'bodies') return <BodyLineup s={s} target={[0, 1.0, 0]} />
  if (s.shot === 'looks') return <LooksLineup s={s} target={[0, 1.0, 0]} />
  return (
    <>
      <hemisphereLight args={['#fff6e8', '#c9b49a', 1.6]} />
      <directionalLight position={[2.5, 6, 5]} intensity={2.3} color="#ffe6c4" castShadow shadow-mapSize={[2048, 2048]} shadow-bias={-0.0004}>
        <orthographicCamera attach="shadow-camera" args={[-3, 3, 3, -3, 0.5, 20]} />
      </directionalLight>
      <directionalLight position={[-4, 3, -2]} intensity={0.7} color="#dfe8ff" />
      <group position={[gap, 0, 0]}>
        <Spin on={s.spin}>
          <Suspense fallback={null}>
            <StyledPerson
              key={url + (freeze ? ':f' : '')}
              m={m}
              s={s}
              url={url}
              freeze={freeze}
              shape={s.shape ?? undefined}
              bones={bones}
              timeScale={s.speed}
              talking={s.talking}
              say={s.say}
              speed={walking ? 1.3 : 0}
              stance={walking ? 'Idle' : (s.clip as Clip)}
              gesture={gesture}
              gestureKey={gestureKey}
              onInfo={onInfo}
            />
          </Suspense>
        </Spin>
      </group>
      <mesh rotation-x={-Math.PI / 2} receiveShadow>
        <circleGeometry args={[4, 48]} />
        <meshLambertMaterial color="#e8dcc6" />
      </mesh>
      <ContactShadows position={[0, 0.002, 0]} opacity={0.35} scale={6} blur={2.4} far={2} />
      <OrbitControls makeDefault target={target} />
    </>
  )
}

export function Characters() {
  const [s, setS] = useState<Settings>(initial)
  const set = (p: Partial<Settings>) => setS((o) => ({ ...o, ...p }))
  const setAvatar = (p: Partial<Avatar>) => setS((o) => ({ ...o, avatar: { ...o.avatar, ...p } }))
  useEffect(() => localStorage.setItem(KEY, JSON.stringify(s)), [s])

  // Model source: man.glb / woman.glb (reloaded when it changes in dev) or a dropped file.
  const [version, setVersion] = useState(0)
  const [dropped, setDropped] = useState<{ url: string; name: string } | null>(null)
  const [reloadedAt, setReloadedAt] = useState<string | null>(null)
  useEffect(() => {
    const hot = import.meta.hot
    if (!hot) return
    const on = (d: { file: string }) => {
      if (!/\.glb$/.test(d.file)) return
      setVersion((v) => v + 1)
      setReloadedAt(new Date().toLocaleTimeString())
    }
    hot.on('characters:changed', on)
    return () => hot.off?.('characters:changed', on)
  }, [])
  const style = styleOf(s.modelStyle)
  const file = style.file ? style.file(s.avatar.gender) : null
  const url = dropped?.url ?? (file ? (version ? `${file}?v=${version}` : file) : null)
  const load = (f: File | undefined) => {
    if (!f || !/\.(glb|gltf)$/i.test(f.name)) return
    if (dropped) URL.revokeObjectURL(dropped.url)
    // useGLTF picks the loader by extension, so keep it on the blob URL.
    setDropped({ url: URL.createObjectURL(f) + '#' + f.name, name: f.name })
  }
  const [dragging, setDragging] = useState(false)

  const [info, setInfo] = useState<Info>({ clips: [], faceKeys: [], parts: [], bones: [] })
  const [gesture, setGesture] = useState<Clip | null>(null)
  const [gestureKey, setGestureKey] = useState(0)
  const play = (c: Clip) => {
    set({ scrub: null })
    setGesture(c)
    setGestureKey((k) => k + 1)
  }
  const [copied, setCopied] = useState(false)

  // WebMCP tools for agents (src/characters/webmcp.ts) read and write
  // through refs so they always see the latest state.
  const live = useRef({ s, info })
  live.current = { s, info }
  useEffect(
    () =>
      registerTools({
        get: () => live.current.s,
        set: (p) => setS((o) => ({ ...o, ...p })),
        reset: () => setS(DEFAULTS),
        play,
        info: () => live.current.info,
        snapshot: (size) => {
          const c = document.querySelector('canvas')
          if (!c) return null
          const k = Math.min(1, size / c.width)
          const out = document.createElement('canvas')
          out.width = Math.round(c.width * k)
          out.height = Math.round(c.height * k)
          out.getContext('2d')?.drawImage(c, 0, 0, out.width, out.height)
          return out.toDataURL('image/png')
        },
      }),
    // eslint-disable-next-line react-hooks/exhaustive-deps
    [],
  )

  const showUi = params.get('ui') !== '0'
  const panel = showUi && window.innerWidth > 900 ? 400 : 0
  const hs = HEIGHT_SCALE[s.avatar.height]
  const gx = 0
  const cam =
    s.shot === 'torso'
      ? { position: [gx + 1.2, 1.3, 2.2] as [number, number, number], fov: 30 }
      : s.shot === 'face'
        ? { position: [gx, faceY(style, s.avatar) + 0.02, style.id === 'toy' ? 2.4 : 1.2] as [number, number, number], fov: 30 }
        : s.shot === 'bodies'
          ? { position: [0, 1.15, 7.6] as [number, number, number], fov: 21 }
          : s.shot === 'looks'
          ? { position: [0, 1.1, 6.2] as [number, number, number], fov: 22 }
          : s.shot === 'styles'
          ? { position: [0, 1.3 * hs, 6.2] as [number, number, number], fov: 30 }
        : { position: [0, 1.45, 5.6] as [number, number, number], fov: 32 }
  const gestureClips = new Set(GESTURES.map((g) => g.clip as string))
  const loops = info.clips.filter((c) => !gestureClips.has(c))
  const faceNow: Record<string, number> = s.face ?? { ...EXPRESSIONS[s.expression] }
  const shape = s.shape ?? { feminine: s.avatar.gender === 'woman' ? 1 : 0, sturdy: s.avatar.build === 'sturdy' ? 1 : 0, slim: s.avatar.build === 'slim' ? 1 : 0 }

  return (
    <div
      style={{ position: 'fixed', inset: 0, fontFamily: "'M PLUS 1 Variable', system-ui, sans-serif" }}
      onDragOver={(e) => {
        e.preventDefault()
        setDragging(true)
      }}
      onDragLeave={() => setDragging(false)}
      onDrop={(e) => {
        e.preventDefault()
        setDragging(false)
        load(e.dataTransfer.files[0])
      }}
    >
      <div style={{ position: 'absolute', top: 0, bottom: 0, right: 0, left: panel }}>
        <Canvas key={s.shot + s.avatar.gender + style.id} shadows dpr={[1, 2]} camera={cam} gl={{ antialias: true, preserveDrawingBuffer: true, toneMapping: THREE.ACESFilmicToneMapping }}>
          <color attach="background" args={['#efe6d6']} />
          <Stage s={s} url={url} gesture={gesture} gestureKey={gestureKey} onInfo={setInfo} />
        </Canvas>
      </div>
      {dragging && (
        <div style={{ position: 'absolute', inset: 12, border: '3px dashed #6b5b45', borderRadius: 16, display: 'grid', placeItems: 'center', fontSize: 24, fontWeight: 800, color: '#4a3d2c', background: 'rgba(239,230,214,0.6)', pointerEvents: 'none' }}>
          Drop a .glb to try it
        </div>
      )}
      {showUi && (
        <UiRoot style={{ position: 'absolute', inset: 0, pointerEvents: 'none' }}>
          <div style={{ pointerEvents: 'auto', position: 'absolute', left: 12, top: 12, bottom: 12, width: 'min(376px, calc(100vw - 24px))', overflowY: 'auto', padding: 16, borderRadius: 14, background: 'rgba(22, 20, 28, 0.9)', color: '#f4f1e8', display: 'flex', flexDirection: 'column', gap: 16 }}>
            <div>
              <div style={{ fontSize: 20, fontWeight: 800 }}>Character playground</div>
              <div style={{ fontSize: 14, opacity: 0.8, lineHeight: 1.5 }}>Change anything below and it updates live. Drag to orbit, scroll to zoom.</div>
              {('modelContext' in document || 'modelContext' in navigator) && <div style={{ fontSize: 13, opacity: 0.7, marginTop: 4 }}>AI agents in this browser can design here too (WebMCP tools are on).</div>}
            </div>

            <Section title="Model · モデル">
              <div style={{ fontSize: 13, lineHeight: 1.5, opacity: 0.9, width: '100%' }}>
                {dropped ? <>Showing <b>{dropped.name}</b> (dropped file).</> : <>Showing <b>{file ? file.split('/').pop() : 'the toy figure (no model file)'}</b>{import.meta.hot ? ', reloads when the file changes' : ''}.</>}
                {reloadedAt && !dropped && <> Reloaded {reloadedAt}.</>}
                <br />
                {info.clips.length} clips · {info.faceKeys.length} face keys · {info.parts.length} parts · {info.bones.length} bones
              </div>
              <label>
                <input type="file" accept=".glb,.gltf" style={{ display: 'none' }} onChange={(e) => load(e.target.files?.[0])} />
                <Button size="sm" asChild>
                  <span>Open .glb…</span>
                </Button>
              </label>
              {dropped && (
                <Button size="sm" onClick={() => setDropped(null)}>
                  Back to the built-in model
                </Button>
              )}
            </Section>

            <Section title="Look · 見た目">
              <Pick label="Style" choices={MODEL_STYLES.map((m, i) => ({ v: m.id, ja: `${i + 1} ${m.ja}`, en: m.en }))} value={style.id} onChange={(v) => set({ modelStyle: v })} />
              <div style={{ fontSize: 12, opacity: 0.75, marginTop: -4 }}>{style.note}</div>
              <Pick label="Material" choices={[{ v: 'style', ja: '—', en: 'The style\u2019s own' }, ...MATERIAL_LOOKS.map((l, i) => ({ v: l.id, ja: String.fromCharCode(65 + i), en: l.en }))]} value={s.material} onChange={(v) => set({ material: v })} />
              <Pick label="Gender" choices={GENDERS} value={s.avatar.gender} onChange={(v) => set({ avatar: presetFor(v, { ...s.avatar, gender: v }) })} />
              <Pick label="Hair" choices={HAIRS} value={s.avatar.hair} onChange={(v) => setAvatar({ hair: v })} />
              <Pick label="Outfit" choices={OUTFITS} value={s.avatar.outfit} onChange={(v) => setAvatar({ outfit: v })} />
              <Pick label="Glasses" choices={GLASSES} value={s.avatar.glasses} onChange={(v) => setAvatar({ glasses: v })} />
              <Pick label="Hat" choices={HATS} value={s.avatar.hat} onChange={(v) => setAvatar({ hat: v })} />
              <Pick label="Height" choices={HEIGHTS} value={s.avatar.height} onChange={(v) => setAvatar({ height: v })} />
              <Pick label="Build" choices={BUILDS} value={s.avatar.build} onChange={(v) => set({ avatar: { ...s.avatar, build: v }, shape: null })} />
              <div style={{ display: 'flex', gap: 6, alignItems: 'center', width: '100%' }}>
                <span style={{ fontSize: 13, width: 64 }}>Skin</span>
                {SKIN_TONES.map((t) => (
                  <button key={t.c} title={t.en} onClick={() => setAvatar({ skin: t.c })} style={{ width: 24, height: 24, borderRadius: 12, background: t.c, border: s.avatar.skin === t.c ? '2px solid #fff' : '2px solid transparent', cursor: 'pointer' }} />
                ))}
              </div>
              <Color label="Hair color" value={s.avatar.hairColor} onChange={(c) => setAvatar({ hairColor: c })} />
              <Color label="Top" value={s.avatar.top} onChange={(c) => setAvatar({ top: c })} />
              <Color label="Bottom" value={s.avatar.bottom} onChange={(c) => setAvatar({ bottom: c })} />
              <Color label="Accent" value={s.avatar.accent} onChange={(c) => setAvatar({ accent: c })} />
              <Button size="sm" aria-pressed={s.avatar.backpack} onClick={() => setAvatar({ backpack: !s.avatar.backpack })}>
                Backpack
              </Button>
              <Button size="sm" onClick={() => set({ avatar: randomAvatar(s.avatar), shape: null })}>
                ランダム Random
              </Button>
            </Section>

            <Section title="Body · 体">
              <Slider label="Feminine" value={shape.feminine} onChange={(v) => set({ shape: { ...shape, feminine: v } })} />
              <Slider label="Sturdy" value={shape.sturdy} onChange={(v) => set({ shape: { ...shape, sturdy: v } })} />
              <Slider label="Slim" value={shape.slim} onChange={(v) => set({ shape: { ...shape, slim: v } })} />
              <Slider label="Head size" min={0.7} max={1.5} value={s.head} onChange={(v) => set({ head: v })} />
              <Slider label="Hands" min={0.6} max={1.6} value={s.hands} onChange={(v) => set({ hands: v })} />
              <Slider label="Arm width" min={0.6} max={1.6} value={s.arms} onChange={(v) => set({ arms: v })} />
              <Slider label="Leg width" min={0.6} max={1.6} value={s.legs} onChange={(v) => set({ legs: v })} />
            </Section>

            <Section title="Face · 表情">
              {(Object.keys(EXPRESSIONS) as Expression[]).map((e) => (
                <Button
                  key={e}
                  size="sm"
                  aria-pressed={!s.face && s.expression === e}
                  onClick={() => {
                    set({ expression: e, face: null })
                    const g = GESTURE_FOR[e]
                    if (g) play(g)
                  }}
                >
                  {EXPRESSION_NAMES[e].ja} <span style={{ opacity: 0.7, fontWeight: 400 }}>{EXPRESSION_NAMES[e].en}</span>
                </Button>
              ))}
              <div style={{ display: 'flex', gap: 6, width: '100%', alignItems: 'center' }}>
                <Button size="sm" aria-pressed={s.talking} onClick={() => set({ talking: !s.talking })}>
                  話す Talk
                </Button>
                <input value={s.say} onChange={(e) => set({ say: e.target.value })} placeholder="kana line for lips" style={{ flex: 1, minWidth: 0, padding: '6px 8px', borderRadius: 8, border: '1px solid #555', background: '#2a2733', color: 'inherit', fontSize: 14 }} />
              </div>
              <details style={{ width: '100%' }}>
                <summary style={{ cursor: 'pointer', fontSize: 13, opacity: 0.85 }}>Fine-tune every face key {s.face ? '(edited)' : ''}</summary>
                <div style={{ display: 'flex', flexDirection: 'column', gap: 4, marginTop: 8 }}>
                  {info.faceKeys.map((k) => (
                    <Slider key={k} label={k} value={faceNow[k] ?? 0} onChange={(v) => set({ face: { ...faceNow, [k]: v } })} />
                  ))}
                  {s.face && (
                    <Button size="sm" onClick={() => set({ face: null })}>
                      Back to preset
                    </Button>
                  )}
                </div>
              </details>
            </Section>

            <Section title="Animation · 動き">
              {loops.map((c) => (
                <Button key={c} size="sm" aria-pressed={s.clip === c} onClick={() => set({ clip: c, scrub: s.scrub === null ? null : s.scrub })}>
                  {c}
                </Button>
              ))}
              <div style={{ width: '100%', fontSize: 13, opacity: 0.7 }}>Play once</div>
              {GESTURES.filter((g) => info.clips.includes(g.clip) || !info.clips.length).map((g) => (
                <Button key={g.clip} size="sm" onClick={() => play(g.clip)}>
                  {g.ja} <span style={{ opacity: 0.7, fontWeight: 400 }}>{g.en}</span>
                </Button>
              ))}
              <Slider label="Speed" min={0} max={2} value={s.speed} onChange={(v) => set({ speed: v })} />
              <div style={{ display: 'flex', gap: 6, alignItems: 'center', width: '100%' }}>
                <Button size="sm" aria-pressed={s.scrub !== null} onClick={() => set({ scrub: s.scrub === null ? 0.5 : null })}>
                  Hold frame
                </Button>
                {s.scrub !== null && <input type="range" min={0} max={1} step={0.005} value={s.scrub} onChange={(e) => set({ scrub: Number(e.target.value) })} style={{ flex: 1 }} />}
              </div>
            </Section>

            <Section title="View">
              {(['full', 'face', 'torso', 'styles', 'bodies', 'looks'] as const).map((v) => (
                <Button key={v} size="sm" aria-pressed={s.shot === v} onClick={() => set({ shot: v })}>
                  {({ full: 'Full body', face: 'Face', torso: 'Torso', styles: 'All 10 styles', bodies: 'All body types', looks: 'All materials' } as const)[v]}
                </Button>
              ))}
              <Button size="sm" aria-pressed={s.spin} onClick={() => set({ spin: !s.spin })}>
                Turntable
              </Button>
            </Section>

            <div style={{ display: 'flex', gap: 6, flexWrap: 'wrap' }}>
              <Button
                size="sm"
                onClick={() => {
                  void navigator.clipboard?.writeText(JSON.stringify(s, null, 2))
                  setCopied(true)
                  setTimeout(() => setCopied(false), 1500)
                }}
              >
                {copied ? 'Copied' : 'Copy settings'}
              </Button>
              <Button size="sm" onClick={() => setS(DEFAULTS)}>
                Reset all
              </Button>
            </div>
          </div>
        </UiRoot>
      )}
    </div>
  )
}

function Section({ title, children }: { title: string; children: React.ReactNode }) {
  return (
    <div>
      <div style={{ fontSize: 13, opacity: 0.7, marginBottom: 6, fontWeight: 700 }}>{title}</div>
      <div style={{ display: 'flex', flexWrap: 'wrap', gap: 6 }}>{children}</div>
    </div>
  )
}

function Slider({ label, value, onChange, min = 0, max = 1 }: { label: string; value: number; onChange: (v: number) => void; min?: number; max?: number }) {
  return (
    <label style={{ display: 'flex', alignItems: 'center', gap: 8, width: '100%', fontSize: 13 }}>
      <span style={{ width: 96, flexShrink: 0, overflow: 'hidden', textOverflow: 'ellipsis' }}>{label}</span>
      <input type="range" min={min} max={max} step={0.01} value={value} onChange={(e) => onChange(Number(e.target.value))} style={{ flex: 1 }} />
      <span style={{ width: 36, textAlign: 'right', opacity: 0.8, fontVariantNumeric: 'tabular-nums' }}>{value.toFixed(2)}</span>
    </label>
  )
}

function Pick<T extends string>({ label, choices, value, onChange }: { label: string; choices: Choice<T>[]; value: T; onChange: (v: T) => void }) {
  return (
    <label style={{ display: 'flex', alignItems: 'center', gap: 8, width: '100%', fontSize: 13 }}>
      <span style={{ width: 64, flexShrink: 0 }}>{label}</span>
      <select value={value} onChange={(e) => onChange(e.target.value as T)} style={{ flex: 1, padding: '5px 6px', borderRadius: 8, border: '1px solid #555', background: '#2a2733', color: 'inherit', fontSize: 14 }}>
        {choices.map((c) => (
          <option key={c.v} value={c.v}>
            {c.ja} · {c.en}
          </option>
        ))}
      </select>
    </label>
  )
}

function Color({ label, value, onChange }: { label: string; value: string; onChange: (c: string) => void }) {
  return (
    <label style={{ display: 'flex', alignItems: 'center', gap: 8, width: '100%', fontSize: 13 }}>
      <span style={{ width: 64, flexShrink: 0 }}>{label}</span>
      <input type="color" value={value} onChange={(e) => onChange(e.target.value)} style={{ width: 44, height: 26, border: 'none', background: 'none', padding: 0 }} />
      <span style={{ opacity: 0.7 }}>{value}</span>
    </label>
  )
}
