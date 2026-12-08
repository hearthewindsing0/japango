import { ContactShadows, OrbitControls } from '@react-three/drei'
import { Canvas, useFrame } from '@react-three/fiber'
import { Suspense, useEffect, useRef, useState } from 'react'
import * as THREE from 'three'
import { AvatarFigure, emptyRig, type AvatarRig } from '../game/AvatarFigure'
import { BUILDS, DEFAULT_AVATAR, GENDERS, GLASSES, HAIRS, HATS, HEIGHTS, HEIGHT_SCALE, OUTFITS, SKIN_TONES, presetFor, randomAvatar, type Avatar, type Choice } from '../game/avatar'
import { EXPRESSIONS, EXPRESSION_NAMES, GESTURES, GESTURE_FOR, type Clip, type Expression } from '../game/people3d/expressions'
import { Person3D } from '../game/people3d/Person3D'
import { Button, UiRoot } from '../ui'
import { registerTools } from './webmcp'

// /characters/: the character playground. Plays with the modeled people
// (public/characters/base.glb, built in Blender by
// scripts/characters/build_base.py) live:
//  - look, body shape, bone sizes, every face key, clips, speed, scrub;
//  - drop any .glb on the page to try it (works on the deployed site too);
//  - in `bun run dev`, saving base.glb (e.g. Ctrl+S in Blender with
//    scripts/characters/blender_autoexport.py) reloads the model here.
// Settings stay in localStorage. URL: ?ui=0 hides the panel,
// ?shot=face|torso, ?expr=<name>, ?seed=<n>, ?only=new, ?pose=Clip&t=0.5.

const params = new URLSearchParams(location.search)
const KEY = 'nakanaka.playground'
const BASE_URL = '/characters/base.glb'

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
  compare: boolean
  shot: 'full' | 'face' | 'torso'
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
  compare: true,
  shot: 'full',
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
  if (shot === 'face' || shot === 'torso') s = { ...s, shot }
  if (params.get('only') === 'new') s = { ...s, compare: false }
  if (params.get('talk') === '1') s = { ...s, talking: true }
  if (params.get('walk') === '1') s = { ...s, clip: 'Walk' }
  return s
}

function Toy({ avatar, walking }: { avatar: Avatar; walking: boolean }) {
  const rig = useRef<AvatarRig>(emptyRig())
  useFrame(({ clock }) => {
    const t = clock.elapsedTime
    const r = rig.current
    const sw = walking ? Math.sin(t * 7) * 0.5 : 0
    if (r.legL) r.legL.rotation.x = sw
    if (r.legR) r.legR.rotation.x = -sw
    if (r.armL) r.armL.rotation.x = -sw * 0.8
    if (r.armR) r.armR.rotation.x = sw * 0.8
    if (r.body) r.body.position.y = Math.sin(t * 2) * 0.01
  })
  return <AvatarFigure avatar={avatar} rig={rig} />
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

function Stage({ s, url, gesture, gestureKey, onInfo }: { s: Settings; url: string; gesture: Clip | null; gestureKey: number; onInfo: (i: Info) => void }) {
  const gap = s.compare ? 0.85 : 0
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
  const target: [number, number, number] = s.shot === 'face' ? [gap, 1.64 * hs, 0] : s.shot === 'torso' ? [gap, 1.15, 0] : [0, 1.0, 0]
  return (
    <>
      <hemisphereLight args={['#fff6e8', '#c9b49a', 1.6]} />
      <directionalLight position={[2.5, 6, 5]} intensity={2.3} color="#ffe6c4" castShadow shadow-mapSize={[2048, 2048]} shadow-bias={-0.0004}>
        <orthographicCamera attach="shadow-camera" args={[-3, 3, 3, -3, 0.5, 20]} />
      </directionalLight>
      <directionalLight position={[-4, 3, -2]} intensity={0.7} color="#dfe8ff" />
      {s.compare && (
        <group position={[-gap, 0, 0]}>
          <Spin on={s.spin}>
            <Toy avatar={s.avatar} walking={walking} />
          </Spin>
        </group>
      )}
      <group position={[gap, 0, 0]}>
        <Spin on={s.spin}>
          <Suspense fallback={null}>
            <Person3D
              key={url + (freeze ? ':f' : '')}
              url={url}
              freeze={freeze}
              avatar={s.avatar}
              expression={s.expression}
              face={s.face ?? undefined}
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

  // Model source: base.glb (reloaded when it changes in dev) or a dropped file.
  const [version, setVersion] = useState(0)
  const [dropped, setDropped] = useState<{ url: string; name: string } | null>(null)
  const [reloadedAt, setReloadedAt] = useState<string | null>(null)
  useEffect(() => {
    const hot = import.meta.hot
    if (!hot) return
    const on = (d: { file: string }) => {
      if (!d.file.endsWith('base.glb')) return
      setVersion((v) => v + 1)
      setReloadedAt(new Date().toLocaleTimeString())
    }
    hot.on('characters:changed', on)
    return () => hot.off?.('characters:changed', on)
  }, [])
  const url = dropped?.url ?? (version ? `${BASE_URL}?v=${version}` : BASE_URL)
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
  const gx = s.compare ? 0.85 : 0
  const cam =
    s.shot === 'torso'
      ? { position: [gx + 1.2, 1.3, 2.2] as [number, number, number], fov: 30 }
      : s.shot === 'face'
        ? { position: [gx, 1.7 * hs, 1.25] as [number, number, number], fov: 30 }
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
        <Canvas key={s.shot} shadows dpr={[1, 2]} camera={cam} gl={{ antialias: true, preserveDrawingBuffer: true, toneMapping: THREE.ACESFilmicToneMapping }}>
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
                {dropped ? <>Showing <b>{dropped.name}</b> (dropped file).</> : <>Showing <b>base.glb</b>{import.meta.hot ? ', reloads when the file changes' : ''}.</>}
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
                  Back to base.glb
                </Button>
              )}
            </Section>

            <Section title="Look · 見た目">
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
              {(['full', 'face', 'torso'] as const).map((v) => (
                <Button key={v} size="sm" aria-pressed={s.shot === v} onClick={() => set({ shot: v })}>
                  {v === 'full' ? 'Full body' : v === 'face' ? 'Face' : 'Torso'}
                </Button>
              ))}
              <Button size="sm" aria-pressed={s.compare} onClick={() => set({ compare: !s.compare })}>
                Toy beside
              </Button>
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
