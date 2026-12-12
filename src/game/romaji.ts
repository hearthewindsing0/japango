// Japanese lines in romaji, for players who can't read kana yet (the
// reading switch: off, ふりがな, or romaji). Words come from the dictionary's
// split of the line, with their readings; a line it hasn't split is read
// as it is, so one with kanji and no readings has no romaji (null), unless
// the AI gave its own (live replies).

import { kanaRomaji, toKatakana } from './kana'
import type { Dict } from './dict'

const PUNCT: Record<string, string> = { '。': '.', '、': ',', '？': '?', '！': '!', '「': '"', '」': '"', '『': '"', '』': '"', '…': '...', '・': ' ', '〜': '~', '～': '~', '　': ' ', '（': '(', '）': ')', '：': ':', '，': ',', '．': '.' }
/** Particles said differently from how they're written. */
const PARTICLE: Record<string, string> = { は: 'wa', へ: 'e', を: 'o' }

/** One word (in kana) in romaji. */
function wordRomaji(kana: string): string {
  let out = ''
  let run = ''
  const flush = () => {
    if (run) out += kanaRomaji(run)
    run = ''
  }
  for (const c of kana) {
    if (PUNCT[c] !== undefined) {
      flush()
      out += PUNCT[c]
    } else if (/[\p{Script=Hiragana}\p{Script=Katakana}ー]/u.test(c)) run += c
    else {
      flush()
      out += c
    }
  }
  flush()
  return out
}

/** The line in romaji, words apart; null when there are kanji it can't read. */
export function toRomaji(text: string, dict: Dict | null): string | null {
  if (!text) return null
  const segs = dict?.texts[text]
  const words = segs ? segs.map(([surface, , reading]) => ({ surface, read: reading || surface })) : [{ surface: text, read: text }]
  if (words.some((w) => /\p{Script=Han}/u.test(w.read))) return null
  const parts = words.map((w) => PARTICLE[w.surface] ?? wordRomaji(toKatakana(w.read.replace(/(こんにち|こんばん)は/g, '$1わ'))))
  return parts
    .join(' ')
    .replace(/\s+([.,?!:)~])/g, '$1')
    .replace(/([(])\s+/g, '$1')
    .replace(/\s{2,}/g, ' ')
    .trim()
}
