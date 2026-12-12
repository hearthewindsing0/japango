import { Dialog } from 'radix-ui'
import { useEffect, useRef, useState, type ReactNode } from 'react'
import { cn } from '../lib/cn'
import { useUiScale } from './UiRoot'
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
  romaji,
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
  /** The line in romaji, shown under it (for players who can't read kana). */
  romaji?: string | null
  clarity?: number
  onWord?: (key: string, el: HTMLElement) => void
  className?: string
  /** Extra line under the subtitle (e.g. a culture note). */
  children?: ReactNode
}) {
  return (
    <div className={cn('flex w-full flex-col items-center text-center text-white transition-opacity duration-500', OUTLINE, className)} style={{ opacity: 0.25 + 0.75 * clarity }}>
      {text != null && (
        <p className="text-[1.45em] leading-[1.75] font-medium whitespace-pre-line text-balance [&_rt]:text-white/85" lang="ja">
          {speaker && (
            <span className="mr-1.5 text-[0.8em]" style={{ color: SPEAKER_COLORS[speakerIndex % SPEAKER_COLORS.length] }}>
              （{speaker}）
            </span>
          )}
          <Furigana text={text} furigana={furigana} onWord={onWord} />
        </p>
      )}
      {romaji && <p className="text-[1.05em] leading-snug tracking-wide text-white/85 italic">{romaji}</p>}
      {showEnglish && english && <p className="mt-0.5 text-[1.05em] leading-snug text-[#ffe7a3]">{english}</p>}
      {children}
    </div>
  )
}

/**
 * Where you are, as a small sign in the top-left corner that slides in when
 * `id` changes and fades after `hold` ms. Styled after Tokyo's signs: blue
 * road-name plates for streets and areas, white station signs with the
 * line's colour along the bottom, a dark plate for rooms.
 */
export type SignKind = 'street' | 'station' | 'inside'
export function PlaceTitle({
  id,
  title,
  subtitle,
  kind = 'street',
  line,
  hold = 4000,
  className,
}: {
  id: string
  title: ReactNode
  subtitle?: ReactNode
  kind?: SignKind
  /** Station line colour for the stripe. */
  line?: string
  hold?: number
  className?: string
}) {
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
        'pointer-events-none inline-flex max-w-[15rem] flex-col overflow-hidden rounded-[5px] shadow-[0_2px_6px_rgba(0,0,0,0.35)] transition-[opacity,transform] duration-700 motion-reduce:transition-none',
        kind === 'street' && 'bg-[#1d4f9c] p-[3px] text-white',
        kind === 'station' && 'bg-[#f7f7f2] text-[#1b1b1b]',
        kind === 'inside' && 'bg-[#2b2622]/90 p-[3px] text-[#f3e9d8]',
        shown ? 'translate-x-0 opacity-100' : '-translate-x-3 opacity-0',
        className,
      )}
    >
      <div className={cn('rounded-[3px] px-2.5 py-0.5', kind === 'street' && 'border border-white/85', kind === 'inside' && 'border border-[#f3e9d8]/40')}>
        <div className="text-[0.95em] leading-snug font-bold tracking-wide">{title}</div>
        {subtitle && <div className={cn('pb-0.5 text-[0.68em] leading-tight', kind === 'station' ? 'text-[#1b1b1b]/70' : 'opacity-85')}>{subtitle}</div>}
      </div>
      {kind === 'station' && <div className="h-[5px]" style={{ background: line ?? '#00a3d9' }} />}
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

/**
 * A small tab hanging from the top edge of the screen. Tap it, or pull it
 * down, to bring down the menu (a `Shade`).
 */
export function PullTab({ onOpen, label = 'Menu', hint, className }: { onOpen: () => void; label?: string; hint?: ReactNode; className?: string }) {
  const start = useRef<number | null>(null)
  return (
    <button
      type="button"
      aria-label={label}
      title={label}
      onClick={onOpen}
      onPointerDown={(e) => {
        start.current = e.clientY
        e.currentTarget.setPointerCapture(e.pointerId)
      }}
      onPointerMove={(e) => {
        if (start.current !== null && e.clientY - start.current > 24) {
          start.current = null
          onOpen()
        }
      }}
      onPointerUp={() => (start.current = null)}
      className={cn(
        'group pointer-events-auto relative flex touch-none justify-center rounded-b-lg bg-black/20 px-3 pt-1 pb-1.5 text-white/70 backdrop-blur-sm transition-colors hover:bg-black/45 hover:text-white focus-visible:bg-black/45',
        className,
      )}
    >
      <span className="h-[3px] w-8 rounded-full bg-current" aria-hidden />
      {hint && <span className="pointer-events-none absolute top-full mt-1 rounded-full bg-black/40 px-2 py-0.5 text-[0.65em] whitespace-nowrap opacity-0 transition-opacity group-hover:opacity-100 group-focus-visible:opacity-100">{hint}</span>}
    </button>
  )
}

/**
 * A sheet that drops down from the top edge over the game, like a phone's
 * notification shade. Esc, a tap outside, or the handle at the bottom puts
 * it away (swipe the handle up on touch).
 */
export function Shade({ open, onOpenChange, title, children }: { open: boolean; onOpenChange: (open: boolean) => void; title: string; children: ReactNode }) {
  const { scale, theme } = useUiScale()
  const start = useRef<number | null>(null)
  return (
    <Dialog.Root open={open} onOpenChange={onOpenChange}>
      <Dialog.Portal>
        <Dialog.Overlay data-theme={theme} className="jg-ui fixed inset-0 z-40 bg-black/25" />
        <Dialog.Content
          data-theme={theme}
          aria-describedby={undefined}
          className="jg-ui fixed top-0 left-1/2 z-50 max-h-[calc(100dvh/var(--z))] w-[min(30rem,calc(100vw/var(--z)))] -translate-x-1/2"
          style={{ zoom: scale, ['--z' as string]: scale }}
        >
          <div className="flex max-h-[inherit] animate-drop flex-col overflow-hidden rounded-b-3xl bg-[#14110d]/80 text-white shadow-[0_10px_30px_rgba(0,0,0,0.45)] backdrop-blur-md">
            <Dialog.Title className="sr-only">{title}</Dialog.Title>
            <div className="min-h-0 overflow-auto px-4 pt-4 pb-2">{children}</div>
            <Dialog.Close
              aria-label="Close"
              className="flex touch-none justify-center py-2.5 text-white/60 hover:text-white"
              onPointerDown={(e) => (start.current = e.clientY)}
              onPointerMove={(e) => {
                if (start.current !== null && start.current - e.clientY > 24) {
                  start.current = null
                  onOpenChange(false)
                }
              }}
            >
              <span className="h-1 w-10 rounded-full bg-current" />
            </Dialog.Close>
          </div>
        </Dialog.Content>
      </Dialog.Portal>
    </Dialog.Root>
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
