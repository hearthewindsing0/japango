import { useEffect, useState } from 'react'
import { DialogueBox, NoteBox, Subtitle, Toggle } from '../ui'
import { JaText, jaSegments, pickWord, type WordPick } from './JaText'
import type { Dict } from './dict'
import type { Caption } from './talk'
import { toRomaji } from './romaji'
import { usePrefs } from '../state/prefs'

/** Subtitles for the people talking nearby: who is speaking and what they
 *  say, with furigana and word cards. Fades out as you walk away; once the
 *  conversation ends, a short note on its language or culture. */
export function TalkCaption({
  caption,
  dict,
  furigana,
  english,
  onWord,
  onEnglish,
  subtitles = false,
}: {
  caption: Caption
  dict: Dict | null
  furigana: boolean
  english: boolean
  onWord: (w: WordPick) => void
  onEnglish: () => void
  /** Drama-style subtitles with no box (the clean screen). */
  subtitles?: boolean
}) {
  const { conv, spot, line, clear } = caption
  const l = line >= 0 ? conv.lines[line] : null
  // "Huh?": the English of the line being said, just this once (they're
  // not talking to you, so nobody says it again). Press ? or tap え？.
  const key = `${conv.id}:${line}`
  const [peek, setPeek] = useState('')
  const romajiOn = usePrefs((s) => s.reading === 'romaji')
  const peeked = peek === key
  useEffect(() => {
    if (!l || english) return
    const onKey = (e: KeyboardEvent) => {
      if (e.key !== '?' || e.repeat || e.target instanceof HTMLInputElement || e.target instanceof HTMLTextAreaElement) return
      e.preventDefault()
      setPeek(key)
    }
    window.addEventListener('keydown', onKey)
    return () => window.removeEventListener('keydown', onKey)
  }, [key, !!l, english]) // eslint-disable-line react-hooks/exhaustive-deps
  const huh = l && !english && !peeked && clear > 0.3 && (
    <button
      type="button"
      onClick={() => setPeek(key)}
      title="What did they say? Show this line in English (?)"
      className="mt-1 inline-flex items-baseline gap-1.5 rounded-full bg-black/25 px-3 py-0.5 text-[0.8em] text-white/65 backdrop-blur-sm transition-colors hover:bg-black/45 hover:text-white"
    >
      <span lang="ja">え？</span>
      <span className="text-[0.85em] opacity-75">Huh?</span>
    </button>
  )
  const speaker = l ? conv.speakers[l.s] : null
  const en = (
    <Toggle size="sm" className="h-7 px-2.5" pressed={english} onPressedChange={onEnglish} title="English under each line (T)" aria-label="English">
      EN
    </Toggle>
  )
  if (subtitles)
    return l ? (
      <Subtitle
        className="pointer-events-auto"
        speaker={speaker && <JaText text={speaker.name} dict={dict} furigana={furigana} onWord={onWord} />}
        speakerIndex={l.s}
        text={jaSegments(l.ja, dict)}
        english={l.en}
        showEnglish={english || peeked}
        furigana={furigana}
        romaji={romajiOn ? toRomaji(l.ja, dict) : null}
        clarity={clear}
        onWord={pickWord(onWord)}
      >
        {huh}
      </Subtitle>
    ) : (
      <Subtitle className="pointer-events-auto" english={english ? conv.summary : undefined}>
        <p className="mt-1 max-w-[36em] text-[1em] text-[#ffe7a3]">💡 {conv.note}</p>
      </Subtitle>
    )
  if (!l)
    return (
      <NoteBox className="pointer-events-auto w-full" english={english ? conv.summary : undefined}>
        {conv.note}
      </NoteBox>
    )
  return (
    <DialogueBox
      className="pointer-events-auto w-full"
      mode="overhear"
      place={
        <span className="min-w-0 truncate">
          {spot.name} · {conv.title}
        </span>
      }
      actions={en}
      speaker={speaker && <JaText text={speaker.name} dict={dict} furigana={furigana} onWord={onWord} />}
      speakerIndex={l.s}
      text={jaSegments(l.ja, dict)}
      english={l.en}
      showEnglish={english || peeked}
      furigana={furigana}
      clarity={clear}
      typeSpeed={24}
      more={false}
      onWord={pickWord(onWord)}
    />
  )
}
