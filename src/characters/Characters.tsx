import { ContactShadows, OrbitControls } from '@react-three/drei'
import { Canvas, useFrame } from '@react-three/fiber'
import { Suspense, useRef, useState } from 'react'
import * as THREE from 'three'
import { AvatarFigure, emptyRig, type AvatarRig } from '../game/AvatarFigure'
import { DEFAULT_AVATAR, HEIGHT_SCALE, presetFor, randomAvatar, type Avatar } from '../game/avatar'
import { EXPRESSIONS, EXPRESSION_NAMES, GESTURES, GESTURE_FOR, type Clip, type Expression } from '../game/people3d/expressions'
import { Person3D } from '../game/people3d/Person3D'
import { Button, UiRoot } from '../ui'

// /characters/: the modeled people (public/characters/base.glb, built in
// Blender by scripts/characters/build_base.py) next to today's toy figure,
// wearing the same avatar. Try expressions, gestures, talking and walking.
// URL: ?ui=0 hides the panel, ?shot=face frames the faces,
// ?expr=<name>, ?seed=<n> picks a random person, ?only=new hides the toy.

const params = new URLSearchParams(location.search)

function seeded(seed: number) {
  let s = seed >>> 0 || 1
  return () => ((s = (s * 1664525 + 1013904223) >>> 0) / 2 ** 32)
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
  return (
    <AvatarFigure avatar={avatar} rig={rig} />
  )
}

function Stage({ freeze, avatar, expression, talking, walking, gesture, gestureKey, face, only }: { freeze?: { clip: Clip; t: number }; avatar: Avatar; expression: Expression; talking: boolean; walking: boolean; gesture: Clip | null; gestureKey: number; face: boolean; only: boolean }) {
  const gap = only ? 0 : 0.85
  return (
    <>
      <hemisphereLight args={['#fff6e8', '#c9b49a', 1.6]} />
      <directionalLight position={[2.5, 6, 5]} intensity={2.3} color="#ffe6c4" castShadow shadow-mapSize={[2048, 2048]} shadow-bias={-0.0004}>
        <orthographicCamera attach="shadow-camera" args={[-3, 3, 3, -3, 0.5, 20]} />
      </directionalLight>
      <directionalLight position={[-4, 3, -2]} intensity={0.7} color="#dfe8ff" />
      {!only && (
        <group position={[-gap, 0, 0]}>
          <Toy avatar={avatar} walking={walking} />
        </group>
      )}
      <group position={[gap, 0, 0]} rotation-y={(Number(params.get('turn') ?? 0) * Math.PI) / 180}>
        <Suspense fallback={null}>
          <Person3D freeze={freeze} avatar={avatar} expression={expression} talking={talking} speed={walking ? 1.3 : 0} gesture={gesture} gestureKey={gestureKey} stance={talking ? 'Talk' : 'Idle'} say="こんにちは、ろっぽんぎへようこそ" />
        </Suspense>
      </group>
      <mesh rotation-x={-Math.PI / 2} receiveShadow>
        <circleGeometry args={[4, 48]} />
        <meshLambertMaterial color="#e8dcc6" />
      </mesh>
      <ContactShadows position={[0, 0.002, 0]} opacity={0.35} scale={6} blur={2.4} far={2} />
      <OrbitControls makeDefault target={face ? [gap, 1.64 * HEIGHT_SCALE[avatar.height], 0] : params.get('shot') === 'torso' ? [gap, 1.15, 0] : [0, 1.0, 0]} />
    </>
  )
}

export function Characters() {
  const seed = params.get('seed')
  const [avatar, setAvatar] = useState<Avatar>(() => (seed ? randomAvatar(DEFAULT_AVATAR, seeded(Number(seed))) : DEFAULT_AVATAR))
  const [expression, setExpression] = useState<Expression>(() => (params.get('expr') as Expression) ?? 'neutral')
  const [talking, setTalking] = useState(params.get('talk') === '1')
  const [walking, setWalking] = useState(params.get('walk') === '1')
  const [gesture, setGesture] = useState<Clip | null>(null)
  const [gestureKey, setGestureKey] = useState(0)
  const [face, setFace] = useState(params.get('shot') === 'face')
  const only = params.get('only') === 'new'
  // ?pose=Bow&t=0.5 holds a frame of a clip, for stills.
  const pose = params.get('pose')
  const showUi = params.get('ui') !== '0'
  const play = (c: Clip) => {
    setGesture(c)
    setGestureKey((k) => k + 1)
  }
  const shot = params.get('shot')
  const hs = HEIGHT_SCALE[avatar.height]
  const cam = shot === 'torso' ? { position: [only ? 1.2 : 2, 1.3, 2.2] as [number, number, number], fov: 30 } : face ? { position: [only ? 0 : 0.85, 1.7 * hs, 1.25] as [number, number, number], fov: 30 } : { position: [0, 1.45, 5.6] as [number, number, number], fov: 32 }

  return (
    <div style={{ position: 'fixed', inset: 0, fontFamily: "'M PLUS 1 Variable', system-ui, sans-serif" }}>
      <Canvas key={face ? 'face' : 'full'} shadows dpr={[1, 2]} camera={cam} gl={{ antialias: true, preserveDrawingBuffer: true, toneMapping: THREE.ACESFilmicToneMapping }}>
        <color attach="background" args={['#efe6d6']} />
        <Stage freeze={pose ? { clip: pose as Clip, t: Number(params.get('t') ?? 0.5) } : undefined} avatar={avatar} expression={expression} talking={talking} walking={walking} gesture={gesture} gestureKey={gestureKey} face={face} only={only} />
      </Canvas>
      {showUi && (
        <UiRoot style={{ position: 'absolute', inset: 0, pointerEvents: 'none' }}>
        <div style={{ pointerEvents: 'auto', position: 'absolute', left: 16, top: 16, bottom: 16, width: 'min(360px, calc(100vw - 32px))', overflowY: 'auto', padding: 16, borderRadius: 14, background: 'rgba(22, 20, 28, 0.88)', color: '#f4f1e8', display: 'flex', flexDirection: 'column', gap: 14 }}>
          <div>
            <div style={{ fontSize: 20, fontWeight: 800 }}>Characters</div>
            <div style={{ fontSize: 14, opacity: 0.8, lineHeight: 1.5 }}>Left: today's toy. Right: the new modeled person, same look. Drag to orbit.</div>
          </div>
          <Section title="Expression · 表情">
            {(Object.keys(EXPRESSIONS) as Expression[]).map((e) => (
              <Button
                key={e}
                size="sm"
                aria-pressed={expression === e}
                onClick={() => {
                  setExpression(e)
                  const g = GESTURE_FOR[e]
                  if (g) play(g)
                }}
              >
                {EXPRESSION_NAMES[e].ja} <span style={{ opacity: 0.7, fontWeight: 400 }}>{EXPRESSION_NAMES[e].en}</span>
              </Button>
            ))}
          </Section>
          <Section title="Gesture · しぐさ">
            {GESTURES.map((g) => (
              <Button key={g.clip} size="sm" onClick={() => play(g.clip)}>
                {g.ja} <span style={{ opacity: 0.7, fontWeight: 400 }}>{g.en}</span>
              </Button>
            ))}
          </Section>
          <Section title="Body">
            <Button size="sm" aria-pressed={talking} onClick={() => setTalking((v) => !v)}>
              話す Talk
            </Button>
            <Button size="sm" aria-pressed={walking} onClick={() => setWalking((v) => !v)}>
              歩く Walk
            </Button>
            <Button size="sm" aria-pressed={face} onClick={() => setFace((v) => !v)}>
              顔 Close-up
            </Button>
          </Section>
          <Section title="Person">
            <Button size="sm" onClick={() => setAvatar((a) => randomAvatar(a))}>
              ランダム Random
            </Button>
            <Button size="sm" onClick={() => setAvatar(presetFor('man'))}>
              男性 Man
            </Button>
            <Button size="sm" onClick={() => setAvatar(presetFor('woman'))}>
              女性 Woman
            </Button>
          </Section>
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
