import { useEffect, useLayoutEffect, useMemo, useState } from 'react'
import { useFrame, useThree } from '@react-three/fiber'
import * as THREE from 'three'
import { ATLAS, PART_SHAPES, buildFacades, tpl, type PartInstances, type PartShape } from './facades'
import type { HeightFn } from './geometry'
import { cellAt, groundAt, type GameMap, type MapTile } from './map'
import { SEE_THROUGH_UNIFORMS, seeThroughGlsl, seeThroughUniforms } from './seeThrough'
import type { Focus } from './World'
import { inReach, near } from './lod'

// Draws facades.ts's details for one tile: painted parts, and the tenant
// signs and billboards from one shared texture. Signs, vending machines and
// billboard lamps light up after dark.

const FONT = '"M PLUS 1 Variable", "Hiragino Sans", "Noto Sans JP", "Yu Gothic", "Meiryo", sans-serif'

/** Tenant signs: what's upstairs in a Roppongi tenant building. */
const TENANTS: [string, string, string][] = [
  ['スナック', '#7a2e5c', '#fff4e0'],
  ['居酒屋', '#b8322a', '#fff8ec'],
  ['焼肉', '#2b2b2b', '#f6c344'],
  ['らーめん', '#f2c94c', '#3a1f12'],
  ['寿司', '#f8f3e6', '#1f3b5c'],
  ['焼鳥', '#3a2a22', '#ffe2a8'],
  ['カラオケ', '#e2457a', '#ffffff'],
  ['BAR', '#1d2b45', '#f2d27a'],
  ['歯科', '#ffffff', '#2f7bbf'],
  ['整体', '#e8f3e4', '#2f6e3a'],
  ['美容室', '#f7e6ee', '#8a3a5c'],
  ['ネイル', '#fbe3ea', '#c2456e'],
  ['英会話', '#2f7bbf', '#ffffff'],
  ['麻雀', '#1f5a3a', '#fff6d8'],
  ['中華', '#c8262c', '#ffd85a'],
  ['喫茶', '#6b4a32', '#fff1d6'],
  ['鉄板焼', '#262626', '#ff9b4a'],
  ['もつ鍋', '#7a1f1f', '#fff3e0'],
  ['占い', '#4a2a6e', '#f2d9ff'],
  ['内科', '#ffffff', '#2a8a6a'],
  ['ダーツ', '#111a33', '#5ee0ff'],
  ['蕎麦', '#f1e6cc', '#2b2b2b'],
  ['天ぷら', '#fff6dc', '#8a4b12'],
  ['割烹', '#1e1e1e', '#f1e6cc'],
  ['餃子', '#f5d34a', '#b3261e'],
  ['ワイン', '#5a1630', '#f5e6c8'],
  ['ラウンジ', '#202030', '#e6c07a'],
  ['おでん', '#fff1d6', '#a1361e'],
  ['韓国料理', '#2d5fa8', '#ffffff'],
  ['司法書士', '#f4f4f0', '#333a44'],
  ['不動産', '#2f8a4e', '#ffffff'],
  ['整骨院', '#ffffff', '#c23b3b'],
]

/** Rooftop billboards facing the big roads. */
const BOARDS: [string, string, string, string][] = [
  ['英会話', 'はじめよう', '#2f7bbf', '#ffffff'],
  ['ビール', '冷えてます', '#f4b400', '#3a1f12'],
  ['焼肉', '食べ放題', '#2b2b2b', '#f6c344'],
  ['カラオケ', '24時間営業', '#e2457a', '#ffffff'],
  ['求人', 'スタッフ募集中', '#ffffff', '#c23b3b'],
  ['歯医者', '予約受付中', '#e9f4fb', '#2f6fa8'],
  ['ラーメン', '深夜営業', '#c8262c', '#fff3c4'],
  ['不動産', '賃貸・売買', '#2f8a4e', '#ffffff'],
  ['脱毛', '初回半額', '#fbe3ea', '#b0365f'],
  ['ジム', '24時間', '#1d2b45', '#7fe0a8'],
  ['日本酒', '飲み比べ', '#f1e6cc', '#3a2a22'],
  ['回転寿司', 'いらっしゃいませ', '#ffffff', '#1f3b5c'],
  ['クリニック', '内科・皮膚科', '#ffffff', '#2a8a6a'],
  ['学習塾', '合格をめざそう', '#f2c94c', '#1f2a44'],
  ['お弁当', 'テイクアウト', '#fff6dc', '#c0603a'],
  ['ホテル', '空室あり', '#4a2a6e', '#ffe08a'],
]

function drawAtlas(ctx: CanvasRenderingContext2D) {
  const S = ATLAS.size
  ctx.clearRect(0, 0, S, S)
  ctx.fillStyle = '#3a3c44'
  ctx.fillRect(0, 0, S, S)
  ctx.textAlign = 'center'
  ctx.textBaseline = 'middle'
  const { tenant, board } = ATLAS
  TENANTS.forEach(([text, bg, fg], i) => {
    const x = (i % tenant.cols) * tenant.w
    const y = Math.floor(i / tenant.cols) * tenant.h
    ctx.fillStyle = '#fbf3e4'
    ctx.beginPath()
    ctx.roundRect(x + 3, y + 3, tenant.w - 6, tenant.h - 6, 12)
    ctx.fill()
    ctx.fillStyle = bg
    ctx.beginPath()
    ctx.roundRect(x + 7, y + 7, tenant.w - 14, tenant.h - 14, 9)
    ctx.fill()
    ctx.fillStyle = fg
    const chars = [...text]
    const size = Math.min(40, Math.floor((tenant.h - 30) / chars.length))
    ctx.font = `800 ${size}px ${FONT}`
    chars.forEach((ch, k) => ctx.fillText(ch, x + tenant.w / 2, y + (tenant.h - size * chars.length) / 2 + size * (k + 0.5), tenant.w - 16))
  })
  BOARDS.forEach(([title, sub, bg, fg], i) => {
    const x = (i % board.cols) * board.w
    const y = board.y + Math.floor(i / board.cols) * board.h
    ctx.fillStyle = '#fbf3e4'
    ctx.beginPath()
    ctx.roundRect(x + 3, y + 3, board.w - 6, board.h - 6, 12)
    ctx.fill()
    ctx.fillStyle = bg
    ctx.beginPath()
    ctx.roundRect(x + 8, y + 8, board.w - 16, board.h - 16, 9)
    ctx.fill()
    ctx.fillStyle = fg
    ctx.font = `900 46px ${FONT}`
    ctx.fillText(title, x + board.w / 2, y + 50, board.w - 30)
    ctx.font = `700 22px ${FONT}`
    ctx.fillText(sub, x + board.w / 2, y + 96, board.w - 30)
  })
}

let atlas: THREE.CanvasTexture | null = null
/** The shared sign texture, redrawn once the sign font's glyphs are in. */
function useAtlas() {
  const [tex] = useState(() => {
    if (atlas || typeof document === 'undefined') return atlas
    const cv = document.createElement('canvas')
    cv.width = cv.height = ATLAS.size
    const ctx = cv.getContext('2d')
    if (!ctx) return null
    drawAtlas(ctx)
    atlas = new THREE.CanvasTexture(cv)
    atlas.colorSpace = THREE.SRGBColorSpace
    atlas.anisotropy = 4
    const text = [...TENANTS.map((t) => t[0]), ...BOARDS.flatMap((b) => [b[0], b[1]])].join('')
    Promise.all([document.fonts.load(`800 40px ${FONT}`, text), document.fonts.load(`900 46px ${FONT}`, text), document.fonts.load(`700 22px ${FONT}`, text)])
      .then(() => {
        drawAtlas(ctx)
        if (atlas) atlas.needsUpdate = true
      })
      .catch(() => {})
    return atlas
  })
  return tex
}

/** Lambert with a color and night glow per part (instanced) or from the
 *  map, and the buildings' see-through hole round the player. */
function facadeMaterial(uniforms: ReturnType<typeof seeThroughUniforms> & { uNight: { value: number } }, map: THREE.Texture | null) {
  // Parts are instanced: their color comes from instanceColor.
  const m = new THREE.MeshLambertMaterial(map ? { map } : {})
  m.onBeforeCompile = (shader) => {
    Object.assign(shader.uniforms, uniforms)
    shader.vertexShader = shader.vertexShader
      .replace('#include <common>', `#include <common>\nattribute float aGlow; varying float vGlow; varying vec3 vWorld;`)
      .replace('#include <begin_vertex>', `#include <begin_vertex>\nvGlow = ${map ? '1.0' : 'aGlow'};\n#ifdef USE_INSTANCING\nvWorld = (modelMatrix * instanceMatrix * vec4(transformed, 1.0)).xyz;\n#else\nvWorld = (modelMatrix * vec4(transformed, 1.0)).xyz;\n#endif`)
    shader.fragmentShader = shader.fragmentShader
      .replace('#include <common>', `#include <common>\n${SEE_THROUGH_UNIFORMS} uniform float uNight; varying float vGlow; varying vec3 vWorld;`)
      .replace('#include <clipping_planes_fragment>', `#include <clipping_planes_fragment>\nfloat vBase = uPlayer.y - 1.0;\n${seeThroughGlsl()}`)
      .replace('#include <emissivemap_fragment>', `#include <emissivemap_fragment>\ntotalEmissiveRadiance += diffuseColor.rgb * vGlow * uNight * ${map ? 1.15 : 1.3};`)
  }
  m.customProgramCacheKey = () => `facade-${map ? 'sign' : 'parts'}`
  return m
}

/** One shape's parts on a tile, as one instanced mesh. */
function Parts({ shape, data, material }: { shape: PartShape; data: PartInstances; material: THREE.Material }) {
  const mesh = useMemo(() => {
    // The tile's own geometry shares the template's buffers and adds the
    // night glow as a per-instance attribute.
    const t = tpl()[shape]
    const g = new THREE.BufferGeometry()
    for (const [k, a] of Object.entries(t.attributes)) g.setAttribute(k, a)
    g.setIndex(t.index)
    g.setAttribute('aGlow', new THREE.InstancedBufferAttribute(data.glow.slice(), 1))
    const m = new THREE.InstancedMesh(g, material, data.count)
    m.instanceMatrix.array.set(data.matrices)
    m.instanceColor = new THREE.InstancedBufferAttribute(data.colors.slice(), 3)
    m.boundingSphere = data.bounds.clone()
    m.castShadow = true
    m.receiveShadow = true
    m.count = 0
    m.userData.version = -1
    return m
  }, [shape, data, material])
  // Only the parts within reach of the player are drawn (lod.ts): pack them
  // to the front of the buffers whenever the player has moved a bit.
  // Roof things (tanks, penthouses, billboards) are bigger, so the rounded
  // boxes reach a little further.
  const margin = shape === 'rbox' ? 40 : 0
  useFrame(() => {
    if (mesh.userData.version === near.version) return
    mesh.userData.version = near.version
    const { matrices, colors, glow } = data
    const mat = mesh.instanceMatrix
    const col = mesh.instanceColor!
    const glw = mesh.geometry.getAttribute('aGlow') as THREE.InstancedBufferAttribute
    const M = mat.array as Float32Array
    const C = col.array as Float32Array
    const G = glw.array as Float32Array
    // Whole tile out of reach: nothing to do.
    const b = data.bounds
    let k = 0
    if (inReach(b.center.x, b.center.z, b.radius + margin))
      for (let i = 0; i < data.count; i++) {
        if (!inReach(matrices[i * 16 + 12], matrices[i * 16 + 14], margin)) continue
        if (k !== i) {
          M.set(matrices.subarray(i * 16, i * 16 + 16), k * 16)
          C.set(colors.subarray(i * 3, i * 3 + 3), k * 3)
          G[k] = glow[i]
        }
        k++
      }
    // Only the part that changed goes to the GPU.
    for (const a of [mat, col, glw]) {
      a.clearUpdateRanges()
      a.addUpdateRange(0, k * a.itemSize)
      a.needsUpdate = true
    }
    mesh.count = k
    // Cull and shadow against what's drawn, not the whole tile.
    mesh.boundingSphere!.center.set(near.x, b.center.y, near.y)
    mesh.boundingSphere!.radius = near.r + margin + 60
  })
  useEffect(
    () => () => {
      // Free only this tile's buffers: drop the shared template ones from
      // the geometry first, or disposing it would delete them for every tile.
      const g = mesh.geometry
      for (const k of Object.keys(tpl()[shape].attributes)) g.deleteAttribute(k)
      g.setIndex(null)
      g.dispose()
      mesh.dispose()
    },
    [mesh, shape],
  )
  return <primitive object={mesh} />
}

export function Facades({ map, tile, clip, height, focus, night }: { map: GameMap; tile: MapTile; clip: THREE.Plane[]; height: HeightFn; focus: React.RefObject<Focus>; night: number }) {
  const built = useMemo(() => buildFacades(tile, (x, y) => cellAt(map, x, y), height), [map, tile, height])
  useEffect(
    () => () => {
      built.signs.dispose()
    },
    [built],
  )
  const tex = useAtlas()
  const uniforms = useMemo(() => ({ ...seeThroughUniforms(), uNight: { value: 0 } }), [])
  const parts = useMemo(() => facadeMaterial(uniforms, null), [uniforms])
  const signs = useMemo(() => facadeMaterial(uniforms, tex), [uniforms, tex])
  useEffect(
    () => () => {
      parts.dispose()
      signs.dispose()
    },
    [parts, signs],
  )
  useLayoutEffect(() => {
    parts.clippingPlanes = clip
    signs.clippingPlanes = clip
  }, [parts, signs, clip])
  const camera = useThree((s) => s.camera)
  useFrame(() => {
    const { x, y } = focus.current
    uniforms.uPlayer.value.set(x, groundAt(map, x, y) + 1.0, y)
    uniforms.uCam.value.copy(camera.position)
    uniforms.uNight.value = night
  })
  return (
    <>
      {PART_SHAPES.map((k) => built.parts[k].count > 0 && <Parts key={k} shape={k} data={built.parts[k]} material={parts} />)}
      {tex && <mesh geometry={built.signs} material={signs} receiveShadow />}
    </>
  )
}
