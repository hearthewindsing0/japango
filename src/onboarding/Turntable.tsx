import { ContactShadows } from '@react-three/drei'
import { Canvas, useFrame, useThree } from '@react-three/fiber'
import { Suspense, useEffect, useRef, useState } from 'react'
import * as THREE from 'three'
import { AVATAR_SCALE, AvatarFigure } from '../game/AvatarFigure'
import { HEIGHT_SCALE, type Avatar } from '../game/avatar'
import type { Clip, Expression, FaceKey } from '../game/people3d/expressions'
import { Person3D } from '../game/people3d/Person3D'

// The character creator's stage: the player's modeled person (the same
// chibi anime model as the character playground and the street, see
// game/people3d) on a little wooden turntable that turns slowly on its
// own. Drag to spin it. The camera leans in for the face and hair, and the
// person hops when you change something and waves when you get to the name.

export type Shot = 'full' | 'face'

export interface StageLook {
  expression: Expression
  /** Hand-set face keys (from an agent's set_face), over the expression. */
  face?: Partial<Record<FaceKey, number>> | null
  talking?: boolean
  say?: string
  gesture: Clip | null
  gestureKey: number
}

const damp = (a: number, b: number, k: number, dt: number) => a + (b - a) * (1 - Math.exp(-k * dt))

function Stage({ avatar, shot, wave, spin, look: pose }: { avatar: Avatar; shot: Shot; wave: boolean; spin: React.RefObject<{ angle: number; vel: number; dragging: boolean }>; look: StageLook }) {
  const table = useRef<THREE.Group>(null)
  const hop = useRef<THREE.Group>(null)
  const camera = useThree((s) => s.camera)
  const look = useRef({ y: 0.95, d: 7.2, h: 1.6 })
  const hopT = useRef(1)
  const key = JSON.stringify({ ...avatar, name: '', kana: '' })
  const last = useRef(key)
  useEffect(() => {
    if (last.current !== key) hopT.current = 0
    last.current = key
  }, [key])

  useFrame((_, dtRaw) => {
    const dt = Math.min(dtRaw, 0.05)
    const sp = spin.current
    // Turns slowly on its own; a drag flings it, then it eases back.
    if ((wave || shot === 'face') && !sp.dragging && Math.abs(sp.vel) < 1) {
      // Saying hello, or a close look at the face: turn to the camera
      // (a flick still spins it round first).
      const front = Math.round(sp.angle / (Math.PI * 2)) * Math.PI * 2
      sp.angle = damp(sp.angle, front, 3, dt)
      sp.vel = 0
    } else if (!sp.dragging) {
      sp.vel = damp(sp.vel, 0.35, 1.5, dt)
      sp.angle += sp.vel * dt
    }
    if (table.current) table.current.rotation.y = sp.angle
    // Camera: whole person, or close on the face (chibi anime face height,
    // as in the playground's faceY).
    const k = HEIGHT_SCALE[avatar.height]
    const head = avatar.headSize ?? 1
    const want = shot === 'face' ? { y: (1.42 + 0.08 * head) * k, d: 3.6, h: (1.6 + 0.08 * head) * k } : { y: 0.98 * k, d: 6.4, h: 1.55 }
    const l = look.current
    l.y = damp(l.y, want.y, 4, dt)
    l.d = damp(l.d, want.d, 4, dt)
    l.h = damp(l.h, want.h, 4, dt)
    camera.position.set(0, l.h, l.d)
    camera.lookAt(0, l.y, 0)
    // A little hop after each change.
    hopT.current = Math.min(1, hopT.current + dt * 2.6)
    const u = hopT.current
    if (hop.current) hop.current.position.y = u < 1 ? Math.sin(u * Math.PI) * 0.18 : 0
  })

  // A wave hello on the name step.
  const [waves, setWaves] = useState(0)
  useEffect(() => {
    if (wave) setWaves((n) => n + 1)
  }, [wave])
  const gesture = wave ? ('Wave' as Clip) : pose.gesture
  const gestureKey = wave ? 1000 + waves : pose.gestureKey

  return (
    <>
      <hemisphereLight args={['#fff6e8', '#c9b49a', 1.6]} />
      <directionalLight position={[2.5, 6, 5]} intensity={2.3} color="#ffe6c4" castShadow shadow-mapSize={[1024, 1024]} shadow-bias={-0.0005}>
        <orthographicCamera attach="shadow-camera" args={[-2, 2, 2, -2, 0.5, 15]} />
      </directionalLight>
      <directionalLight position={[-4, 3, -2]} intensity={0.7} color="#dfe8ff" />
      <group ref={table}>
        {/* The turntable: a wooden disc on a slimmer base. */}
        <mesh position={[0, -0.08, 0]} receiveShadow castShadow>
          <cylinderGeometry args={[1.25, 1.25, 0.16, 48]} />
          <meshLambertMaterial color="#e8c9a0" />
        </mesh>
        <mesh position={[0, -0.005, 0]} receiveShadow>
          <cylinderGeometry args={[1.13, 1.13, 0.012, 48]} />
          <meshLambertMaterial color="#f3dcbc" />
        </mesh>
        <mesh position={[0, -0.22, 0]}>
          <cylinderGeometry args={[1.05, 1.1, 0.14, 48]} />
          <meshLambertMaterial color="#c99b6d" />
        </mesh>
        <group ref={hop}>
          {/* The toy stands in while the model loads. */}
          <Suspense
            fallback={
              <group scale={AVATAR_SCALE * 0.8}>
                <AvatarFigure avatar={avatar} />
              </group>
            }
          >
            <Person3D key={avatar.gender /* another model file: start its clips afresh */} avatar={avatar} expression={wave ? 'happy' : pose.expression} face={wave ? undefined : pose.face ?? undefined} talking={pose.talking} say={pose.say} gesture={gesture} gestureKey={gestureKey} />
          </Suspense>
        </group>
      </group>
      <ContactShadows position={[0, -0.3, 0]} opacity={0.35} scale={5} blur={2.6} far={1} />
    </>
  )
}

/** The turntable in its own canvas; fills its parent. */
export function Turntable({ avatar, shot, wave, look }: { avatar: Avatar; shot: Shot; wave: boolean; look: StageLook }) {
  const spin = useRef({ angle: 0.5, vel: 0.35, dragging: false })
  const drag = useRef<{ x: number; t: number } | null>(null)
  return (
    <div
      className="size-full touch-none"
      style={{ cursor: 'grab' }}
      onPointerDown={(e) => {
        ;(e.target as HTMLElement).setPointerCapture?.(e.pointerId)
        drag.current = { x: e.clientX, t: performance.now() }
        spin.current.dragging = true
        spin.current.vel = 0
      }}
      onPointerMove={(e) => {
        if (!drag.current) return
        const now = performance.now()
        const dx = e.clientX - drag.current.x
        const da = dx * 0.012
        spin.current.angle += da
        spin.current.vel = da / Math.max(0.008, (now - drag.current.t) / 1000)
        drag.current = { x: e.clientX, t: now }
      }}
      onPointerUp={() => {
        drag.current = null
        spin.current.dragging = false
        spin.current.vel = Math.max(-8, Math.min(8, spin.current.vel))
      }}
      onPointerCancel={() => {
        drag.current = null
        spin.current.dragging = false
      }}
    >
      {/* preserveDrawingBuffer: agents can take a snapshot (WebMCP). */}
      <Canvas shadows camera={{ fov: 30, near: 0.1, far: 50, position: [0, 1.6, 7.2] }} gl={{ antialias: true, alpha: true, preserveDrawingBuffer: true, toneMapping: THREE.ACESFilmicToneMapping }} dpr={[1, 2]}>
        <Stage avatar={avatar} shot={shot} wave={wave} spin={spin} look={look} />
      </Canvas>
    </div>
  )
}
