import { useEffect, useRef, useState, type ReactNode } from 'react'
import { cn } from '../lib/cn'
import { Furigana, type JaSegment } from './Furigana'
import { SPEAKER_COLORS } from './Dialogue'

/* ------------------------------------------------------------------ */
/* The immersive layer: things that sit on the 3D world with no box    */
/* around them, appear when they're needed and fade when they're not.  */
/* ------------------------------------------------------------------ */

/** White text with a dark outline, readable over any street. */
const OUTLINE = '[text-shadow:0_0_2px_rgb(0_0_0/0.95),0_0_3px_rgb(0_0_0/0.9),0_2px_3px_rgb(0_0_0/0.8),0_0_14px_rgb(0_0_0/0.45)]'

/**
 * A line of dialogue as subtitles, like watching a drama: no box, white
 * outlined text centered low on the screen, the speaker in their color,
 * English (when on) in a smaller pale line under it. Fades with `clarity`
 * (overheard talk as you walk away).
 */
export function Subtitle({
  speaker,
  speakerIndex = 0,
  text,
  english,
  showEnglish = true,
  furigana = false,
  clarity = 1,
  onWord,
  className,
  children,
}: {
  speaker?: ReactNode
  speakerIndex?: number
  text?: string | JaSegment[]
  english?: ReactNode
  showEnglish?: boolean
  furigana?: boolean
  clarity?: number
  onWord?: (key: string, el: HTMLElement) => void
  className?: string
  /** Extra line under the subtitle (e.g. a culture note). */
  children?: ReactNode
}) {
  return (
    <div className={cn('flex w-full flex-col items-center text-center text-white transition-opacity duration-500', OUTLINE, className)} style={{ opacity: 0.25 + 0.75 * clarity }}>
      {text != null && (
        <p className="text-[1.45em] leading-[1.75] font-medium text-balance [&_rt]:text-white/85" lang="ja">
          {speaker && (
            <span className="mr-1.5 text-[0.8em]" style={{ color: SPEAKER_COLORS[speakerIndex % SPEAKER_COLORS.length] }}>
              （{speaker}）
            </span>
          )}
          <Furigana text={text} furigana={furigana} onWord={onWord} />
        </p>
      )}
      {showEnglish && english && <p className="mt-0.5 text-[1.05em] leading-snug text-[#ffe7a3]">{english}</p>}
      {children}
    </div>
  )
}

/**
 * A title said once: fades in when `id` changes (a new street, station,
 * room) and fades out after `hold` ms.
 */
export function PlaceTitle({ id, title, subtitle, hold = 3500, className }: { id: string; title: ReactNode; subtitle?: ReactNode; hold?: number; className?: string }) {
  const [shown, setShown] = useState(false)
  useEffect(() => {
    if (!id) return
    setShown(true)
    const t = window.setTimeout(() => setShown(false), hold)
    return () => window.clearTimeout(t)
  }, [id, hold])
  return (
    <div
      aria-live="polite"
      className={cn(
        'pointer-events-none flex flex-col items-center text-center text-white transition-[opacity,transform] duration-700 motion-reduce:transition-none',
        OUTLINE,
        shown ? 'translate-y-0 opacity-100' : '-translate-y-2 opacity-0',
        className,
      )}
    >
      <div className="font-pixel text-[2.4em] leading-tight">{title}</div>
      {subtitle && <div className="mt-0.5 text-[1.05em]">{subtitle}</div>}
      <div className="mt-2 h-px w-40 bg-linear-to-r from-transparent via-white/80 to-transparent" />
    </div>
  )
}

/**
 * A tip that fades in, stays for `hold` ms and fades away by itself. Each
 * `id` shows once per visit; `onDone` fires when it has faded.
 */
const seenTips = new Set<string>()
export function FadeTip({ id, children, hold = 6000, onDone, className }: { id: string | null; children: ReactNode; hold?: number; onDone?: (id: string) => void; className?: string }) {
  const [on, setOn] = useState<string | null>(null)
  const done = useRef(onDone)
  done.current = onDone
  useEffect(() => {
    if (!id || seenTips.has(id)) return
    seenTips.add(id)
    setOn(id)
    const t = window.setTimeout(() => {
      setOn(null)
      done.current?.(id)
    }, hold)
    return () => window.clearTimeout(t)
  }, [id, hold])
  return (
    <div
      role="status"
      className={cn(
        'pointer-events-none flex items-start gap-2 rounded-full bg-black/45 px-4 py-1.5 text-[0.95em] text-white backdrop-blur-sm transition-opacity duration-700 motion-reduce:transition-none',
        on ? 'opacity-100' : 'opacity-0',
        className,
      )}
    >
      <span aria-hidden>💡</span>
      <span>{children}</span>
    </div>
  )
}

/** The one button left on screen: ☰ opens the menu. */
export function MenuButton({ onClick, label = 'Menu', className }: { onClick: () => void; label?: string; className?: string }) {
  return (
    <button
      type="button"
      onClick={onClick}
      aria-label={label}
      title={label}
      className={cn(
        'pointer-events-auto grid size-11 place-items-center rounded-full bg-black/30 text-white backdrop-blur-sm transition-colors hover:bg-black/55 focus-visible:bg-black/55',
        className,
      )}
    >
      <svg viewBox="0 0 24 24" className="size-6" aria-hidden>
        <path d="M4 7h16M4 12h16M4 17h16" stroke="currentColor" strokeWidth="2.2" strokeLinecap="round" />
      </svg>
    </button>
  )
}

export interface CompassMark {
  id: string
  /** Bearing from you, radians clockwise from north. */
  bearing: number
  icon: ReactNode
  label?: ReactNode
  /** Distance in meters, shown small. */
  dist?: number
}

const CARDINALS: [number, string][] = [
  [0, '北 N'],
  [Math.PI / 2, '東 E'],
  [Math.PI, '南 S'],
  [(3 * Math.PI) / 2, '西 W'],
]

/**
 * The map, blended in: a thin compass strip along the top of the screen,
 * north and the places you're heading for slide across it as you turn.
 * Shown while you move (`visible`), gone when you stop.
 */
export function CompassStrip({ heading, marks = [], visible = true, width = 420, className }: { heading: number; marks?: CompassMark[]; visible?: boolean; width?: number; className?: string }) {
  const fov = Math.PI * 0.9
  const x = (bearing: number) => {
    const d = Math.atan2(Math.sin(bearing - heading), Math.cos(bearing - heading))
    return Math.abs(d) > fov / 2 ? null : (d / fov + 0.5) * width
  }
  const ticks: number[] = []
  for (let i = 0; i < 24; i++) ticks.push((i * Math.PI) / 12)
  return (
    <div
      aria-hidden
      className={cn('pointer-events-none relative h-[2.6em] text-white transition-opacity duration-700 motion-reduce:transition-none', OUTLINE, visible ? 'opacity-100' : 'opacity-0', className)}
      style={{ width, maskImage: 'linear-gradient(90deg, transparent, #000 18%, #000 82%, transparent)' }}
    >
      <div className="absolute inset-x-0 top-[1.15em] h-px bg-white/55" />
      {ticks.map((b) => {
        const px = x(b)
        return px == null ? null : <div key={b} className="absolute top-[0.85em] h-[0.6em] w-px bg-white/60" style={{ left: px }} />
      })}
      {CARDINALS.map(([b, t]) => {
        const px = x(b)
        return px == null ? null : (
          <div key={t} className={cn('absolute top-[1.35em] -translate-x-1/2 font-pixel text-[0.8em] leading-none', b === 0 && 'text-[#ff8a7a]')} style={{ left: px }}>
            {t}
          </div>
        )
      })}
      {marks.map((m) => {
        const px = x(m.bearing)
        return px == null ? null : (
          <div key={m.id} className="absolute top-0 flex -translate-x-1/2 flex-col items-center leading-none" style={{ left: px }}>
            <span className="text-[1em]">{m.icon}</span>
          </div>
        )
      })}
      <div className="absolute top-[0.7em] left-1/2 h-[0.9em] w-[2px] -translate-x-1/2 rounded bg-[#f5c542]" />
    </div>
  )
}
