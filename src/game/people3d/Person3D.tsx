import { useGLTF } from '@react-three/drei'
import { useFrame } from '@react-three/fiber'
import { useEffect, useMemo, useRef } from 'react'
import * as THREE from 'three'
import { clone as cloneSkinned } from 'three/examples/jsm/utils/SkeletonUtils.js'
import { HEIGHT_SCALE, tuneBones, type Avatar } from '../avatar'
import { STREET_LOOK, bodyTypeOf, type AnimeLook, type Shading } from './styles'
import { EXPRESSIONS, MOUTH_KEYS, VISEMES, type Clip, type Expression, type FaceKey } from './expressions'

// A modeled person: one rigged body from public/characters/base.glb with
// the hair, clothes and extras from an Avatar switched on and painted, a
// face that blends between expressions, blinks and moves its lips, and
// animation clips (idle, walk, talk and gestures). Every person shares
// the same geometry and clips; each one only owns its skeleton, its
// materials and its animation mixer.

export const MODEL_URL = '/characters/base.glb'
/** Anime-style man and woman (scripts/characters/build_base.py --gender male|female). */
export const MODEL_FOR = { man: '/characters/chibi-man.glb', woman: '/characters/chibi-woman.glb' } as const

/** Drawn a little bigger than life, like the toys (character.ts TOY_SCALE). */
export const PERSON_SCALE = 1.1

export interface PersonProps {
  avatar: Avatar
  expression?: Expression
  /** Lips move while true. `say` (kana) shapes the vowels, if given. */
  talking?: boolean
  say?: string
  /** Walking speed in m/s (0 = standing). */
  speed?: number
  /** A one-shot gesture. Change `gestureKey` to play the same one again. */
  gesture?: Clip | null
  gestureKey?: number
  /** Idle body loop while standing: plain idle or talking hands. */
  stance?: Clip
  castShadow?: boolean
  /** Playground overrides (src/characters/): another model file, exact
   *  parts and paint, hand-set face keys and body shapes, bone sizes,
   *  animation speed. */
  url?: string
  parts?: string[]
  paint?: Record<string, string>
  face?: Partial<Record<FaceKey, number>>
  shape?: { feminine: number; sturdy: number; slim: number }
  /** Bone sizes: one number scales the bone (and what hangs from it);
   *  [x, y, z] scales along the bone's own axes (y runs along the bone). */
  bones?: Record<string, number | [number, number, number]>
  timeScale?: number
  /** How it is drawn (styles.ts): shading and an ink outline in meters. */
  shading?: Shading
  outline?: number
  /** Settings for shading 'anime' (styles.ts MATERIAL_LOOKS). */
  anime?: AnimeLook
  /** Told what the loaded model has (clip names, face keys, parts). */
  onInfo?: (info: { clips: string[]; faceKeys: string[]; parts: string[]; bones: string[] }) => void
  /** Read every frame instead of the props above, for people the game
   *  moves without re-rendering (speed, talking, stance, expression). */
  /** Hold one frame of a clip (0..1 through it), for stills. */
  freeze?: { clip: Clip; t: number }
  drive?: () => Partial<Pick<PersonProps, 'speed' | 'talking' | 'stance' | 'expression'>>
}

const shade = (c: string, k: number) => '#' + new THREE.Color(c).multiplyScalar(k).getHexString()
const mix = (a: string, b: string, k: number) => '#' + new THREE.Color(a).lerp(new THREE.Color(b), k).getHexString()

/** Which meshes in the model to show for an avatar. */
function partsFor(a: Avatar, has: (part: string) => boolean = () => false): Set<string> {
  const typed = a.body && has('Body_' + a.body) ? a.body : null
  if (typed) return dressedParts(a, typed, has)
  const on = new Set(['Body', 'HeadMesh', 'Face', 'Shoes'])
  const hatted = a.hat !== 'none'
  // Hats sit over close-cut styles; spikes and buns flatten under them.
  const hair = hatted ? ({ spiky: 'short', bun: 'ponytail' } as Record<string, string>)[a.hair] ?? a.hair : a.hair
  on.add('Hair_' + hair)
  switch (a.outfit) {
    case 'tee':
      on.add('Top_tee').add('Pants')
      break
    case 'hoodie':
      on.add('Top_long').add('Hood').add('Strings').add('Pants')
      break
    case 'shirt':
      on.add('Top_long').add('Collar').add('Pants')
      break
    case 'jacket':
      on.add('Top_jacket').add('Lapels').add('Pants')
      break
    case 'dress':
      on.add('Top_tee').add('Dress_skirt')
      break
    case 'skirt':
      on.add('Top_tee').add('Skirt')
      break
  }
  if (a.glasses !== 'none') on.add('Glasses_' + a.glasses)
  if (hatted) on.add('Hat_' + a.hat)
  if (a.backpack) on.add('Backpack')
  return on
}

/** Parts for a body type: its own body (clothes painted on, see WEAR),
 *  its own skirt or dress, and the small extras. */
function dressedParts(a: Avatar, id: string, has: (part: string) => boolean): Set<string> {
  const on = new Set(['Body_' + id, 'HeadMesh', 'Face', 'Shoes'])
  const hatted = a.hat !== 'none'
  const hair = hatted ? ({ spiky: 'short', bun: 'ponytail' } as Record<string, string>)[a.hair] ?? a.hair : a.hair
  on.add('Hair_' + hair)
  if (a.outfit === 'hoodie') on.add('Hood').add('Strings')
  if (a.outfit === 'shirt') on.add('Collar')
  if (a.outfit === 'jacket') on.add('Lapels')
  if (a.outfit === 'skirt') on.add('Skirt_' + id)
  if (a.outfit === 'dress') on.add('Dress_' + id)
  if (a.glasses !== 'none') on.add('Glasses_' + a.glasses)
  if (hatted) on.add('Hat_' + a.hat)
  // The backpack fitted to this body, when the model has one.
  if (a.backpack) on.add(has('Backpack_' + id) ? 'Backpack_' + id : 'Backpack')
  return on
}

/** Clothes painted on a body type, by zone of its rest pose: 0 skin,
 *  1 chest, 2 belly, 3 hips, 4 upper arm (short sleeve), 5 rest of the
 *  arm to the wrist, 6 thigh, 7 shin. 1 = top color, 2 = bottom. */
const WEAR: Record<Avatar['outfit'], number[]> = {
  tee: [0, 1, 1, 2, 1, 0, 2, 2],
  hoodie: [0, 1, 1, 2, 1, 1, 2, 2],
  shirt: [0, 1, 1, 2, 1, 1, 2, 2],
  jacket: [0, 1, 1, 1, 1, 1, 2, 2],
  skirt: [0, 1, 1, 2, 1, 0, 0, 0],
  dress: [0, 1, 1, 1, 1, 0, 0, 0],
}

export interface Wear {
  top: string
  bottom: string
  zones: number[]
  /** Shoulder joint, from the middle (build_base.py SHOULDER_X). */
  shoulder: number
}

/** Paint for each material slot in the model. */
function paintFor(a: Avatar): Record<string, string> {
  const skirted = a.outfit === 'dress' || a.outfit === 'skirt'
  return {
    skin: a.skin,
    hair: a.hairColor,
    brow: shade(a.hairColor, 0.8),
    top: a.top,
    bottom: a.bottom,
    accent: a.outfit === 'jacket' ? (a.top === '#f4f1e8' ? '#2b3445' : '#f4f1e8') : a.accent,
    bag: a.accent,
    trim: mix(a.top, '#ffffff', 0.7),
    shoes: a.outfit === 'tee' || a.outfit === 'hoodie' ? '#ece8df' : skirted ? (a.bottom === a.top ? '#3a3330' : shade(a.bottom, 0.6)) : '#3a3330',
    frame: '#2a2320',
    eye: '#120d0b',
    iris: '#6a4330',
    pupil: '#1c120d',
    sclera: '#fbf8f2',
    teeth: '#ece6d8',
    lips: mix(a.skin, '#b8645c', 0.35),
    eyeShine: '#ffffff',
    mouth: '#6e3434',
    tongue: '#e27b7b',
    blush: '#ff8f9a',
    sweat: '#9fd8ff',
  }
}

/** Face features are unlit decals; the rest takes light like the diorama. */
const DECALS = new Set(['eye', 'sclera', 'iris', 'pupil', 'eyeShine', 'brow', 'mouth', 'tongue', 'blush', 'sweat'])

/** Three flat tones for cel shading. */
let toonRamp: THREE.DataTexture | null = null
function ramp() {
  if (!toonRamp) {
    toonRamp = new THREE.DataTexture(new Uint8Array([90, 90, 90, 255, 185, 185, 185, 255, 255, 255, 255, 255]), 3, 1, THREE.RGBAFormat)
    toonRamp.minFilter = toonRamp.magFilter = THREE.NearestFilter
    toonRamp.needsUpdate = true
  }
  return toonRamp
}

const EYES = new Set(['sclera', 'iris', 'pupil', 'teeth'])

const WARM = new Set(['skin', 'lips'])

/** The shadow tone a part is multiplied by: warm pink on skin, cool violet
 *  on cloth and hair, as anime paints them. */
function shadowTint(name: string, a: AnimeLook) {
  const d = a.depth
  const gray = new THREE.Color(1 - d * 0.8, 1 - d * 0.8, 1 - d * 0.8)
  const hued = WARM.has(name) ? new THREE.Color(1 - d * 0.45, 1 - d * 0.95, 1 - d * 0.85) : new THREE.Color(1 - d * 0.95, 1 - d * 0.9, 1 - d * 0.6)
  return gray.lerp(hued, a.hue)
}

/** Anime shading: shadow shapes from the key light (the first directional
 *  light) with a set edge and softness, hue-shifted shadow tones, a light
 *  rim around the silhouette and a cel shine. */
function animeMaterial(name: string, color: string, a: AnimeLook, head = false, wear?: Wear): THREE.Material {
  const m = new THREE.MeshLambertMaterial({ color })
  // Faces stay lit (anime keeps shadow off the face but at its very edge),
  // and soft-edged so the low-poly head shows no blotches.
  const u = {
    uEdge: { value: head ? a.edge - 0.45 : a.edge + 0.12 },
    uSoft: { value: Math.max(a.soft, head ? 0.12 : 0.05) },
    uHair: { value: name === 'hair' ? 1 : 0 },
    uWear: { value: wear ? wear.zones : [0, 0, 0, 0, 0, 0, 0, 0] },
    uWearTop: { value: new THREE.Color(wear?.top ?? color) },
    uWearBottom: { value: new THREE.Color(wear?.bottom ?? color) },
    uShX: { value: wear?.shoulder ?? 0.15 },
    uShadowCloth: { value: shadowTint('cloth', a) },
    uShadow: { value: shadowTint(name, a) },
    uRim: { value: a.rim },
    uSpec: { value: name === 'hair' ? a.spec : WARM.has(name) ? a.spec * 0.35 : a.spec * 0.15 },
    uSpecPow: { value: name === 'hair' ? 24 : 60 },
  }
  m.onBeforeCompile = (sh) => {
    Object.assign(sh.uniforms, u)
    if (wear) {
      sh.vertexShader = sh.vertexShader
        .replace('void main() {', 'varying vec3 vRest;\nvoid main() {')
        .replace('#include <begin_vertex>', '#include <begin_vertex>\nvRest = position;')
    }
    sh.fragmentShader = sh.fragmentShader
      .replace('void main() {', 'uniform float uEdge, uSoft, uRim, uSpec, uSpecPow, uHair;\nuniform vec3 uShadow, uShadowCloth;\n' + (wear ? WEAR_GLSL : '') + 'void main() {')
      .replace(
        'vec4 diffuseColor = vec4( diffuse, opacity );',
        wear
          ? `vec4 diffuseColor = vec4( diffuse, opacity );
        float aW = uWear[int(wearZone(vRest) + 0.5)];
        diffuseColor.rgb = aW > 1.5 ? uWearBottom : aW > 0.5 ? uWearTop : diffuse;
        float aCloth = step(0.5, aW);`
          : 'vec4 diffuseColor = vec4( diffuse, opacity );\n        float aCloth = 0.0;',
      )
      .replace(
        '#include <opaque_fragment>',
        `#if NUM_DIR_LIGHTS > 0
        vec3 aL = directionalLights[0].direction;
        vec3 aC = directionalLights[0].color;
        #else
        vec3 aL = normalize(vec3(0.3, 0.8, 0.5));
        vec3 aC = vec3(1.0);
        #endif
        vec3 aN = normalize(normal);
        vec3 aV = normalize(vViewPosition);
        float aT = smoothstep(uEdge - uSoft, uEdge + uSoft, dot(aN, aL));
        // A touch more saturation: tone mapping washes flat colors out.
        vec3 aBase = max(mix(vec3(dot(diffuseColor.rgb, vec3(0.2126, 0.7152, 0.0722))), diffuseColor.rgb, 1.2), 0.0);
        vec3 aCol = mix(aBase * mix(uShadow, uShadowCloth, aCloth), aBase, aT);
        float aRim = smoothstep(0.55, 0.75, 1.0 - max(dot(aN, aV), 0.0)) * uRim * (0.3 + 0.7 * aT);
        aCol += mix(aBase, vec3(1.0), 0.65) * aRim * 0.45;
        vec3 aH = normalize(aL + aV);
        float aS = smoothstep(0.55, 0.6, pow(max(dot(aN, aH), 0.0), uSpecPow)) * uSpec * aT * (1.0 - uHair);
        aCol += vec3(1.0, 0.97, 0.92) * aS * 0.3;
        // Hair: the anime "angel ring", a band of shine around the crown.
        float aRing = smoothstep(0.3, 0.4, aN.y) * (1.0 - smoothstep(0.58, 0.68, aN.y)) * smoothstep(0.2, 0.5, dot(aN, aV));
        aCol += mix(aBase, vec3(0.85, 0.8, 0.9), 0.5) * aRing * uSpec * uHair * 0.6;
        // Keep the scene's light level (day, night) without its shading:
        // sun plus sky, where the playground's lights (2.3 + 1.6) are 1.
        // 0.74 matches the matte look's brightness after tone mapping.
        float aSky = 1.6;
        #if NUM_HEMI_LIGHTS > 0
        aSky = max(max(hemisphereLights[0].skyColor.r, hemisphereLights[0].skyColor.g), hemisphereLights[0].skyColor.b);
        #endif
        float aLevel = 0.74 * clamp((max(max(aC.r, aC.g), aC.b) + aSky) / 3.9, 0.3, 1.2);
        outgoingLight = aCol * aLevel;
        #include <opaque_fragment>`,
      )
  }
  m.customProgramCacheKey = () => (wear ? 'anime-wear' : 'anime')
  return m
}

/** Which clothing zone a point of a body type is in, from its rest
 *  position (glTF y-up: Blender z is y). Arms by distance to the arm's
 *  axis in the A pose (48 degrees), the rest by height. */
const WEAR_GLSL = `uniform float uWear[8];
uniform vec3 uWearTop, uWearBottom;
uniform float uShX;
varying vec3 vRest;
float wearZone(vec3 g) {
  vec3 p = vec3(g.x, -g.z, g.y);
  float s = p.x < 0.0 ? -1.0 : 1.0;
  vec3 d = p - vec3(uShX * s, 0.005, 1.262);
  vec3 up = vec3(0.7431 * s, 0.0, -0.6691);
  float t = dot(d, up);
  if (p.z < 1.32 && t > -0.03 && length(d - up * t) < 0.095) return t < 0.14 ? 4.0 : t < 0.475 ? 5.0 : 0.0;
  // A crew neckline: skin inside the neck's own width, cloth over the shoulders.
  if (p.z > 1.275 && length(vec2(p.x, p.y - 0.01)) < 0.086) return 0.0;
  if (p.z > 1.36) return 0.0;
  if (p.z >= 1.07) return 1.0;
  if (p.z >= 0.97) return 2.0;
  if (p.z >= 0.84) return 3.0;
  if (p.z >= 0.6) return 6.0;
  if (p.z >= 0.1) return 7.0;
  return 0.0;
}
`

/** A part's own darker color, for colored line art. */
function lineTone(name: string, color: string) {
  const c = new THREE.Color(color).multiplyScalar(0.42)
  return WARM.has(name) ? c.lerp(new THREE.Color('#7a3030'), 0.35) : c
}

function makeMaterial(name: string, color: string, shading: Shading = 'lambert', anime?: AnimeLook, head = false, wear?: Wear): THREE.Material {
  // Body types wear painted clothes, which only the anime shading draws.
  if (wear) return animeMaterial(name, color, anime ?? STREET_LOOK, false, wear)
  if (shading === 'anime' && anime && !DECALS.has(name) && !EYES.has(name)) return animeMaterial(name, color, anime, head)
  const lit = shading === 'standard' || shading === 'physical'
  if (lit && EYES.has(name)) return new THREE.MeshPhysicalMaterial({ color, roughness: 0.25, clearcoat: 1, clearcoatRoughness: 0.08 })
  if (DECALS.has(name)) {
    const m = new THREE.MeshBasicMaterial({ color, side: THREE.DoubleSide, polygonOffset: true, polygonOffsetFactor: -2, polygonOffsetUnits: -2 })
    if (name === 'blush') Object.assign(m, { transparent: true, opacity: 0.75, depthWrite: false })
    if (name === 'sweat') Object.assign(m, { transparent: true, opacity: 0.9 })
    return m
  }
  if (shading === 'toon') return new THREE.MeshToonMaterial({ color, gradientMap: ramp() })
  if (shading === 'standard') return new THREE.MeshStandardMaterial({ color, roughness: name === 'hair' ? 0.55 : 0.75 })
  if (shading === 'physical') {
    if (name === 'skin' || name === 'lips') return new THREE.MeshPhysicalMaterial({ color, roughness: 0.55, sheen: 0.35, sheenRoughness: 0.6, sheenColor: new THREE.Color('#ff9a7a') })
    if (name === 'hair') return new THREE.MeshPhysicalMaterial({ color, roughness: 0.4, sheen: 0.6, sheenRoughness: 0.35, sheenColor: new THREE.Color(color).lerp(new THREE.Color('#ffffff'), 0.4) })
    return new THREE.MeshPhysicalMaterial({ color, roughness: 0.85, sheen: 0.5, sheenRoughness: 0.8, sheenColor: new THREE.Color(color).lerp(new THREE.Color('#ffffff'), 0.25) })
  }
  return new THREE.MeshLambertMaterial({ color })
}

/** Ink outline: the mesh again, pushed out along its normals and drawn
 *  back faces only (the inverted hull trick). Shares skeleton and morphs. */
function outlineOf(mesh: THREE.Mesh, thickness: number, colors: string[] = ['#241c18']): THREE.Mesh {
  const ink = (color: string) => {
    const mat = new THREE.MeshBasicMaterial({ color, side: THREE.BackSide })
    mat.onBeforeCompile = (sh) => {
      sh.vertexShader = sh.vertexShader.replace('#include <begin_vertex>', `vec3 transformed = vec3(position) + normalize(normal) * ${thickness.toFixed(5)};`)
    }
    mat.customProgramCacheKey = () => 'outline' + thickness
    return mat
  }
  const mat = colors.length > 1 ? colors.map(ink) : ink(colors[0])
  const sk = mesh as THREE.SkinnedMesh
  const o = sk.isSkinnedMesh ? new THREE.SkinnedMesh(mesh.geometry, mat) : new THREE.Mesh(mesh.geometry, mat)
  if (sk.isSkinnedMesh) (o as unknown as THREE.SkinnedMesh).bind(sk.skeleton, sk.bindMatrix)
  o.position.copy(mesh.position)
  o.quaternion.copy(mesh.quaternion)
  o.scale.copy(mesh.scale)
  o.morphTargetInfluences = mesh.morphTargetInfluences
  o.morphTargetDictionary = mesh.morphTargetDictionary
  o.frustumCulled = false
  o.name = mesh.name + '_ink'
  return o
}

/** Vowels of a kana line, for lip shapes. */
const VOWEL: Record<string, FaceKey> = { a: 'aa', i: 'ih', u: 'ou', e: 'ee', o: 'oh' }
function vowelsOf(kana: string): FaceKey[] {
  const rows: [string, string][] = [
    ['あかさたなはまやらわがざだばぱぁゃ', 'a'],
    ['いきしちにひみりぎじぢびぴぃ', 'i'],
    ['うくすつぬふむゆるぐずづぶぷぅゅ', 'u'],
    ['えけせてねへめれげぜでべぺぇ', 'e'],
    ['おこそとのほもよろをごぞどぼぽぉょ', 'o'],
  ]
  const out: FaceKey[] = []
  for (const ch of kana) {
    const c = ch.charCodeAt(0) >= 0x30a1 && ch.charCodeAt(0) <= 0x30f6 ? String.fromCharCode(ch.charCodeAt(0) - 0x60) : ch
    const row = rows.find(([s]) => s.includes(c))
    if (row) out.push(VOWEL[row[1]])
    else if (c === 'ん' || c === 'っ') out.push('ou')
  }
  return out
}

/** Top-level parts in the model (Blender object names). */
const PART = /^(Body|Body_[\w-]+|Skirt_[\w-]+|Dress_[\w-]+|HeadMesh|Face|Shoes|Hair_\w+|Top_\w+|Pants|Shorts|Skirt|Dress_skirt|Hood|Collar|Lapels|Strings|Glasses_\w+|Hat_\w+|Backpack|Backpack_[\w-]+)$/

const damp = (a: number, b: number, k: number, dt: number) => a + (b - a) * (1 - Math.exp(-k * dt))

export function Person3D({ avatar, expression: expressionProp = 'neutral', talking: talkingProp = false, say, speed: speedProp = 0, gesture = null, gestureKey = 0, stance: stanceProp = 'Idle', castShadow = true, drive, freeze, url, parts, paint: paintOver, face: faceOver, shape, bones: bonesProp, timeScale = 1, shading = 'anime', outline = 0, anime = STREET_LOOK, onInfo }: PersonProps) {
  const gltf = useGLTF(url ?? MODEL_FOR[avatar.gender] ?? MODEL_URL)
  // Each person gets its own skeleton and materials over shared geometry.
  const { root, faces, built, meshes, mixer, actions, boneMap } = useMemo(() => {
    const root = cloneSkinned(gltf.scene) as THREE.Group
    const faces: THREE.Mesh[] = []
    const built: THREE.Mesh[] = []
    // Each mesh with its part name (the Blender object) and material names.
    const meshes: { mesh: THREE.Mesh; part: string; mats: string[] }[] = []
    root.traverse((o) => {
      const m = o as THREE.Mesh
      if (!m.isMesh) return
      m.frustumCulled = false
      const part = (PART.test(m.name) ? m.name : m.parent?.name ?? m.name).replace(/\.\d+$/, '').replace(/_\d+$/, '')
      const mats = (Array.isArray(m.material) ? m.material : [m.material]).map((x) => x.name.replace(/\.\d+$/, ''))
      meshes.push({ mesh: m, part, mats })
      if (part === 'Face') faces.push(m)
      if (m.morphTargetDictionary && 'sturdy' in m.morphTargetDictionary) built.push(m)
    })
    const mixer = new THREE.AnimationMixer(root)
    const boneMap = new Map<string, THREE.Object3D>()
    root.traverse((o) => void ((o as THREE.Bone).isBone && boneMap.set(o.name, o)))
    const actions = Object.fromEntries(gltf.animations.map((c) => [c.name, mixer.clipAction(c)])) as Record<Clip, THREE.AnimationAction>
    return { root, faces, built, meshes, mixer, actions, boneMap }
  }, [gltf])

  // Bone sizes: as given (playground), else the avatar's own tune.
  const { headSize, handSize, armSize, legSize } = avatar
  const bones = useMemo(() => bonesProp ?? tuneBones({ headSize, handSize, armSize, legSize }), [bonesProp, headSize, handSize, armSize, legSize])
  // A body type's leg length, under any bone sizes given.
  const typed = avatar.body && meshes.some((m) => m.part === 'Body_' + avatar.body) ? bodyTypeOf(avatar.gender, avatar.body) : undefined
  const legs = typed?.legs ?? 1
  const allBones = useMemo(() => {
    if (legs === 1) return bones
    const out = { ...bones }
    for (const n of ['LeftUpLeg', 'RightUpLeg', 'LeftLeg', 'RightLeg']) {
      const b = out[n] ?? 1
      out[n] = typeof b === 'number' ? [b, b * legs, b] : [b[0], b[1] * legs, b[2]]
    }
    return out
  }, [legs, bones])

  useEffect(() => {
    onInfo?.({
      clips: gltf.animations.map((c) => c.name),
      faceKeys: Object.keys(faces[0]?.morphTargetDictionary ?? {}),
      parts: [...new Set(meshes.map((m) => m.part))].sort(),
      bones: [...boneMap.keys()],
    })
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [gltf])

  // Show the avatar's parts and paint them.
  const look = JSON.stringify({ ...avatar, name: '', kana: '' })
  useEffect(() => {
    const has = (p: string) => meshes.some((m) => m.part === p)
    const on = parts ? new Set(parts) : partsFor(avatar, has)
    const paint = { ...paintFor(avatar), ...paintOver }
    const wear: Wear = { top: paint.top, bottom: paint.bottom, zones: WEAR[avatar.outfit] ?? WEAR.tee, shoulder: avatar.gender === 'woman' ? 0.142 : 0.152 }
    const made = new Map<string, THREE.Material>()
    const mat = (name: string, head = false, dressed = false) => {
      const key = (head ? name + '@head' : name) + (dressed ? '@dressed' : '')
      if (!made.has(key)) made.set(key, makeMaterial(name, paint[name] ?? '#ff00ff', shading, anime, head, dressed ? wear : undefined))
      return made.get(key)!
    }
    for (const { mesh, part, mats } of meshes) {
      mesh.visible = on.has(part)
      const head = part === 'HeadMesh'
      const dressed = part.startsWith('Body_')
      mesh.material = mats.length > 1 ? mats.map((n) => mat(n, head, dressed)) : mat(mats[0], head, dressed)
      mesh.castShadow = castShadow && part !== 'Face'
    }
    // Ink outlines on everything shown but the face decals.
    const inks: THREE.Mesh[] = []
    if (outline > 0) {
      for (const { mesh, part, mats } of meshes) {
        if (!mesh.visible || part === 'Face' || mats.every((n) => DECALS.has(n) || EYES.has(n))) continue
        const inkColors = anime?.toneLine ? mats.map((n) => '#' + lineTone(n, paint[n] ?? '#888888').getHexString()) : undefined
        const o = outlineOf(mesh, outline / PERSON_SCALE, inkColors)
        mesh.parent?.add(o)
        inks.push(o)
      }
    }
    // Build: body shape keys on the body and the clothes over it.
    const fem = avatar.gender === 'woman' ? 1 : 0
    for (const m of built) {
      const d = m.morphTargetDictionary!
      const w = m.morphTargetInfluences!
      if (d.feminine !== undefined) w[d.feminine] = shape?.feminine ?? fem
      if (d.sturdy !== undefined) w[d.sturdy] = shape?.sturdy ?? (avatar.build === 'sturdy' ? 1 : 0)
      if (d.slim !== undefined) w[d.slim] = shape?.slim ?? (avatar.build === 'slim' ? 1 : 0)
    }
    return () => {
      made.forEach((m) => m.dispose())
      for (const o of inks) {
        o.removeFromParent()
        ;(o.material as THREE.Material).dispose()
      }
    }
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [look, meshes, castShadow, parts?.join(), JSON.stringify(paintOver), shape?.feminine, shape?.sturdy, shape?.slim, shading, outline, anime?.id])

  // Body animation: idle/talk/walk loops, one-shot gestures on top.
  const state = useRef({ base: '' as Clip | '', gesture: null as THREE.AnimationAction | null })
  useEffect(() => {
    if (!gesture) return
    const a = actions[gesture]
    if (!a) return
    const s = state.current
    a.reset().setLoop(THREE.LoopOnce, 1)
    a.clampWhenFinished = false
    a.fadeIn(0.25).play()
    if (s.base) actions[s.base as Clip].fadeOut(0.25)
    s.gesture = a
    const done = (e: { action: THREE.AnimationAction }) => {
      if (e.action !== a) return
      s.gesture = null
      if (s.base) actions[s.base as Clip].reset().fadeIn(0.3).play()
      a.fadeOut(0.3)
    }
    mixer.addEventListener('finished', done)
    return () => mixer.removeEventListener('finished', done)
  }, [gesture, gestureKey, actions, mixer])

  const face_ = useRef({ w: {} as Partial<Record<FaceKey, number>>, blinkAt: 2, blinkT: -1, gazeAt: 1, gaze: [0, 0] as [number, number], vowelT: 0, vowelI: 0, vowel: 'aa' as FaceKey, open: 0 })
  const vowels = useMemo(() => (say ? vowelsOf(say) : []), [say])

  useFrame(({ clock }, dtRaw) => {
    const dt = Math.min(dtRaw, 0.1)
    const t = clock.elapsedTime
    const d = drive?.() ?? {}
    const speed = d.speed ?? speedProp
    const talking = d.talking ?? talkingProp
    const stance = d.stance ?? stanceProp
    const expression = d.expression ?? expressionProp
    if (freeze && actions[freeze.clip]) {
      const a = actions[freeze.clip]
      if (state.current.base !== freeze.clip) {
        mixer.stopAllAction()
        a.reset().play()
        a.paused = true
        state.current.base = freeze.clip
      }
      a.time = freeze.t * a.getClip().duration
      mixer.update(0)
    } else {
    // Pick the loop.
    const want: Clip = speed > 0.15 ? 'Walk' : stance
    const s = state.current
    if (s.base !== want) {
      const next = actions[want]
      if (next) {
        next.reset().play()
        if (s.gesture) next.weight = 0
        else next.fadeIn(s.base ? 0.25 : 0)
        if (s.base) actions[s.base as Clip].fadeOut(0.25)
      }
      s.base = want
    }
    if (actions.Walk) actions.Walk.timeScale = want === 'Walk' ? Math.max(0.6, speed / 1.35) : 1
    mixer.update(dt * timeScale)
    }

    // Bone sizes (playground, body type leg length): after the clips,
    // which don't key scale.
    if (allBones) {
      for (const [name, k] of Object.entries(allBones)) {
        const b = boneMap.get(name)
        if (b) {
          if (typeof k === 'number') b.scale.setScalar(k)
          else b.scale.set(k[0], k[1], k[2])
        }
      }
    }

    // Face.
    if (!faces.length) return
    const f = face_.current
    const target: Partial<Record<FaceKey, number>> = { ...(faceOver ?? EXPRESSIONS[expression]) }
    // Blink every few seconds (not while eyes are already closed in a smile).
    if (t > f.blinkAt && f.blinkT < 0) {
      f.blinkT = 0
      f.blinkAt = t + 2 + Math.random() * 3.5
    }
    if (f.blinkT >= 0) {
      f.blinkT += dt
      const b = f.blinkT < 0.07 ? f.blinkT / 0.07 : Math.max(0, 1 - (f.blinkT - 0.07) / 0.09)
      if (f.blinkT > 0.16) f.blinkT = -1
      const happy = target.happy ?? 0
      target.blink = Math.max(target.blink ?? 0, b * (1 - happy) * (1 - 0.6 * (target.halfLid ?? 0)))
    }
    // Small glances.
    if (t > f.gazeAt) {
      f.gazeAt = t + 1.2 + Math.random() * 3
      f.gaze = Math.random() < 0.55 ? [0, 0] : [(Math.random() - 0.5) * 0.7, (Math.random() - 0.5) * 0.4]
    }
    const gx = f.gaze[0]
    const gy = f.gaze[1]
    target.lookLeft = (target.lookLeft ?? 0) + Math.max(0, gx)
    target.lookRight = (target.lookRight ?? 0) + Math.max(0, -gx)
    target.lookUp = (target.lookUp ?? 0) + Math.max(0, gy)
    target.lookDown = (target.lookDown ?? 0) + Math.max(0, -gy)
    // Lips: one vowel per mora, about 8 a second.
    f.open = damp(f.open, talking ? 1 : 0, 12, dt)
    if (talking) {
      f.vowelT -= dt
      if (f.vowelT <= 0) {
        f.vowelT = 0.1 + Math.random() * 0.06
        f.vowel = vowels.length ? vowels[f.vowelI++ % vowels.length] : VISEMES[Math.floor(Math.random() * VISEMES.length)]
        // Now and then the mouth closes between words.
        if (Math.random() < 0.15) f.vowel = 'blink'
      }
    }
    if (f.open > 0.01) {
      for (const k of MOUTH_KEYS) if (target[k]) target[k] = target[k]! * (1 - 0.65 * f.open)
      if (f.vowel !== 'blink') target[f.vowel] = (target[f.vowel] ?? 0) + 0.85 * f.open
    }
    // The face is split by material; every piece has the same keys.
    const cur = f.w
    for (const key of Object.keys(faces[0].morphTargetDictionary ?? {}) as FaceKey[]) {
      const goal = Math.min(1, target[key] ?? 0)
      const speedK = key === 'blink' || VISEMES.includes(key) ? 40 : 9
      cur[key] = damp(cur[key] ?? 0, goal, speedK, dt)
    }
    for (const m of faces) {
      const d = m.morphTargetDictionary!
      const w = m.morphTargetInfluences!
      for (const k in d) w[d[k]] = cur[k as FaceKey] ?? 0
    }
  })

  const k = PERSON_SCALE * HEIGHT_SCALE[avatar.height]
  // Longer or shorter legs move the feet; lift the person back onto the
  // floor (hip to ankle is 0.79 m in the model).
  return <primitive object={root} scale={k} position-y={0.79 * (legs - 1) * k} />
}
