import type { Gender } from '../avatar'

// The range of people styles, from the street's blocky toys to realistic
// people, for picking a direction in the playground (/characters/).
// Each style is a model file plus how it is drawn: the shading, an ink
// outline, and bone sizes for proportions.

export type Shading = 'lambert' | 'toon' | 'standard' | 'physical' | 'anime'

/** How the anime shading draws (shading 'anime'). */
export interface AnimeLook {
  id: string
  en: string
  note: string
  /** Where light turns to shadow (-1..1 of the key light angle). */
  edge: number
  /** Width of the light-to-shadow blend: 0.01 = a hard cel line, 0.4 = painted. */
  soft: number
  /** How strongly shadows shift warm (skin) and cool (cloth, hair): 0..1. */
  hue: number
  /** How dark the shadow tone is: 0..1. */
  depth: number
  /** Light rim around the silhouette: 0..1. */
  rim: number
  /** Shine on hair and skin: 0..1. */
  spec: number
  /** Outline thickness in meters (0 = none) and whether it takes each part's own darker color. */
  line: number
  toneLine: boolean
}

export const MATERIAL_LOOKS: AnimeLook[] = [
  { id: 'matte', en: 'Matte (now)', note: 'Today: plain soft light, no shadow shapes.', edge: 0, soft: 1, hue: 0, depth: 0, rim: 0, spec: 0, line: 0, toneLine: false },
  { id: 'cel', en: 'Crisp cel', note: 'Two flat tones with a sharp edge, warm pink shadows on skin.', edge: 0.05, soft: 0.015, hue: 0.7, depth: 0.55, rim: 0, spec: 0, line: 0, toneLine: false },
  { id: 'soft', en: 'Soft anime', note: 'Gentle shadow edge, warm shadows, a light rim.', edge: 0.0, soft: 0.16, hue: 0.7, depth: 0.5, rim: 0.35, spec: 0.25, line: 0, toneLine: false },
  { id: 'lined', en: 'Cel + color lines', note: 'Crisp cel with thin lines in each part\u2019s own darker color.', edge: 0.05, soft: 0.02, hue: 0.7, depth: 0.5, rim: 0.2, spec: 0.3, line: 0.0032, toneLine: true },
  { id: 'gacha', en: 'Glossy game', note: 'Like 3D anime games: cel, bright rim, shiny hair, thin lines.', edge: 0.0, soft: 0.05, hue: 0.8, depth: 0.5, rim: 0.6, spec: 0.7, line: 0.0026, toneLine: true },
  { id: 'painted', en: 'Painted', note: 'Wide soft gradients with strong color shift, like a watercolor.', edge: -0.1, soft: 0.45, hue: 1, depth: 0.6, rim: 0.25, spec: 0.15, line: 0, toneLine: false },
  { id: 'ink', en: 'Manga ink', note: 'Crisp cel, deep shadows, black ink lines.', edge: 0.1, soft: 0.01, hue: 0.4, depth: 0.7, rim: 0, spec: 0.2, line: 0.0045, toneLine: false },
]

export interface ModelStyle {
  id: string
  ja: string
  en: string
  /** One line on what it is. */
  note: string
  /** The model for a gender; null = the street's toy figure (AvatarFigure). */
  file: ((g: Gender) => string) | null
  shading: Shading
  /** Ink outline thickness in meters (0 = none). */
  outline: number
  /** Bone sizes on top of the playground's, e.g. a smaller head. */
  bones?: Record<string, number>
  /** MATERIAL_LOOKS id, for shading 'anime'. */
  anime?: string
}

const by = (man: string, woman: string) => (g: Gender) => `/characters/${g === 'woman' ? woman : man}.glb`

export const MODEL_STYLES: ModelStyle[] = [
  { id: 'toy', ja: 'おもちゃ', en: 'Blocky toy', note: 'The soft blocks on the street today.', file: null, shading: 'lambert', outline: 0 },
  { id: 'chibi', ja: 'ちび', en: 'Chibi', note: 'The first Blender model: big head, dot eyes.', file: () => '/characters/base.glb', shading: 'lambert', outline: 0 },
  { id: 'chibi-anime', ja: 'ちびアニメ', en: 'Chibi anime', note: 'Chibi proportions, anime faces, soft anime shading. Henry\u2019s pick (2026-12-08), used on the street.', file: by('chibi-man', 'chibi-woman'), shading: 'anime', outline: 0, anime: 'soft' },
  { id: 'anime', ja: 'アニメ', en: 'Anime', note: 'Smaller head, gendered builds and anime faces.', file: by('man', 'woman'), shading: 'lambert', outline: 0 },
  { id: 'anime-cel', ja: 'セル画', en: 'Cel anime', note: 'The anime model with two-tone cel shading and ink lines.', file: by('man', 'woman'), shading: 'toon', outline: 0.0045 },
  { id: 'anime-tall', ja: '等身高め', en: 'Tall anime', note: 'Cel anime with a smaller head, closer to real proportions.', file: by('man', 'woman'), shading: 'toon', outline: 0.004, bones: { Head: 0.86 } },
  { id: 'real-cel', ja: 'アニメ調リアル', en: 'Anime-shaded real', note: 'Real proportions and faces, drawn with cel shading and ink lines, like 3D anime games.', file: by('real-man', 'real-woman'), shading: 'toon', outline: 0.0035 },
  { id: 'film', ja: 'アニメ映画', en: '3D animated film', note: 'Real bodies with a bigger head and soft, smooth shading.', file: by('real-man', 'real-woman'), shading: 'standard', outline: 0, bones: { Head: 1.12 } },
  { id: 'semi', ja: 'セミリアル', en: 'Semi-real', note: 'Real proportions and faces, plain matte shading.', file: by('real-man', 'real-woman'), shading: 'lambert', outline: 0 },
  { id: 'real', ja: 'リアル', en: 'Realistic', note: 'Real proportions with skin, cloth and eye shading.', file: by('real-man', 'real-woman'), shading: 'physical', outline: 0 },
]

/** Candidate body types (build_base.py BODY_TYPES, same order), built into
 *  the chibi anime models as Body_b0..Body_b9 with `--bodies`. `legs` is a
 *  leg length (bone size along the leg). */
export const BODY_TYPES: Record<Gender, { en: string; legs: number }[]> = {
  woman: [
    { en: 'Petite', legs: 0.94 },
    { en: 'Slim model', legs: 1.07 },
    { en: 'Hourglass', legs: 1 },
    { en: 'Athletic', legs: 1.02 },
    { en: 'Curvy', legs: 1 },
    { en: 'Pear', legs: 0.98 },
    { en: 'Tall elegant', legs: 1.12 },
    { en: 'Soft round', legs: 0.95 },
    { en: 'Classic anime', legs: 1.08 },
    { en: 'Chibi doll', legs: 0.86 },
  ],
  man: [
    { en: 'Lean', legs: 1 },
    { en: 'Athletic V', legs: 1.03 },
    { en: 'Muscular hero', legs: 1.03 },
    { en: 'Stocky', legs: 0.93 },
    { en: 'Tall slim', legs: 1.12 },
    { en: 'Dad bod', legs: 0.97 },
    { en: 'Bishounen', legs: 1.08 },
    { en: 'Heavyweight', legs: 0.98 },
    { en: 'Swimmer', legs: 1.02 },
    { en: 'Chibi buddy', legs: 0.86 },
  ],
}

/** The look people on the street are drawn with (Henry picked C, 2026-12-08). */
export const STREET_LOOK = MATERIAL_LOOKS.find((l) => l.id === 'soft')!
export const lookOf = (id?: string) => MATERIAL_LOOKS.find((l) => l.id === id)
