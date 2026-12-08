import type { Gender } from '../avatar'

// The range of people styles, from the street's blocky toys to realistic
// people, for picking a direction in the playground (/characters/).
// Each style is a model file plus how it is drawn: the shading, an ink
// outline, and bone sizes for proportions.

export type Shading = 'lambert' | 'toon' | 'standard' | 'physical'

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
}

const by = (man: string, woman: string) => (g: Gender) => `/characters/${g === 'woman' ? woman : man}.glb`

export const MODEL_STYLES: ModelStyle[] = [
  { id: 'toy', ja: 'おもちゃ', en: 'Blocky toy', note: 'The soft blocks on the street today.', file: null, shading: 'lambert', outline: 0 },
  { id: 'chibi', ja: 'ちび', en: 'Chibi', note: 'The first Blender model: big head, dot eyes.', file: () => '/characters/base.glb', shading: 'lambert', outline: 0 },
  { id: 'chibi-anime', ja: 'ちびアニメ', en: 'Chibi anime', note: 'Chibi proportions with the anime faces.', file: by('chibi-man', 'chibi-woman'), shading: 'lambert', outline: 0 },
  { id: 'anime', ja: 'アニメ', en: 'Anime', note: 'Smaller head, gendered builds and anime faces.', file: by('man', 'woman'), shading: 'lambert', outline: 0 },
  { id: 'anime-cel', ja: 'セル画', en: 'Cel anime', note: 'The anime model with two-tone cel shading and ink lines.', file: by('man', 'woman'), shading: 'toon', outline: 0.0045 },
  { id: 'anime-tall', ja: '等身高め', en: 'Tall anime', note: 'Cel anime with a smaller head, closer to real proportions.', file: by('man', 'woman'), shading: 'toon', outline: 0.004, bones: { Head: 0.86 } },
  { id: 'real-cel', ja: 'アニメ調リアル', en: 'Anime-shaded real', note: 'Real proportions and faces, drawn with cel shading and ink lines, like 3D anime games.', file: by('real-man', 'real-woman'), shading: 'toon', outline: 0.0035 },
  { id: 'film', ja: 'アニメ映画', en: '3D animated film', note: 'Real bodies with a bigger head and soft, smooth shading.', file: by('real-man', 'real-woman'), shading: 'standard', outline: 0, bones: { Head: 1.12 } },
  { id: 'semi', ja: 'セミリアル', en: 'Semi-real', note: 'Real proportions and faces, plain matte shading.', file: by('real-man', 'real-woman'), shading: 'lambert', outline: 0 },
  { id: 'real', ja: 'リアル', en: 'Realistic', note: 'Real proportions with skin, cloth and eye shading.', file: by('real-man', 'real-woman'), shading: 'physical', outline: 0 },
]
