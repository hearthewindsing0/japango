import type { ReactNode } from 'react'
import { Kbd, Window, cn } from '../ui'

export interface MenuItem {
  id: string
  icon: ReactNode
  label: ReactNode
  /** Small line under the label (a balance, a count). */
  note?: ReactNode
  shortcut?: string
  /** A switch that's on (furigana, sound...). */
  on?: boolean
  onClick: () => void
}

/**
 * The clean screen's one button: your phone (スマホ). Everything the
 * hotbar held is in here, with the clock, weather and where you are on its
 * lock screen. P opens it.
 */
export function PhoneButton({ onClick, badge, className }: { onClick: () => void; badge?: ReactNode; className?: string }) {
  return (
    <button
      type="button"
      onClick={onClick}
      aria-label="Phone menu (P)"
      title="Phone menu (P)"
      className={cn(
        'pointer-events-auto relative grid size-12 place-items-center rounded-2xl bg-ink/55 text-[1.5em] text-white shadow-[0_2px_0_rgb(0_0_0/0.35)] backdrop-blur-sm transition-colors hover:bg-ink/80',
        className,
      )}
    >
      <span aria-hidden>📱</span>
      {badge && <span className="absolute -top-1.5 -right-1.5 rounded-full bg-shu px-1.5 font-arcade text-[0.32em] leading-[1.9] text-white">{badge}</span>}
    </button>
  )
}

export function PhoneMenu({
  open,
  onOpenChange,
  lock,
  apps,
  switches,
  footer,
}: {
  open: boolean
  onOpenChange: (open: boolean) => void
  /** The lock screen: time, weather, where you are. */
  lock: ReactNode
  /** Things that open a window (map, stamps, card...). */
  apps: MenuItem[]
  /** On/off settings (furigana, English, sound...). */
  switches: MenuItem[]
  footer?: ReactNode
}) {
  const tile = (it: MenuItem, kind: 'app' | 'switch') => (
    <button
      key={it.id}
      type="button"
      onClick={it.onClick}
      aria-pressed={kind === 'switch' ? !!it.on : undefined}
      className={cn(
        'corner relative flex min-h-[5.2em] flex-col items-center justify-center gap-1 px-2 py-2.5 text-center transition-colors',
        kind === 'switch' && it.on ? 'bg-kin text-sumi' : 'bg-ink-3 text-paper hover:bg-ink-4',
      )}
    >
      <span className="text-[1.6em] leading-none" aria-hidden>
        {it.icon}
      </span>
      <span className="text-[0.95em] leading-tight">{it.label}</span>
      {it.note && <span className={cn('text-[0.75em] leading-tight', kind === 'switch' && it.on ? 'text-sumi/75' : 'text-paper-dim')}>{it.note}</span>}
      {it.shortcut && <Kbd className="absolute top-1.5 left-1.5 text-[0.62em] opacity-70">{it.shortcut}</Kbd>}
    </button>
  )
  return (
    <Window open={open} onOpenChange={onOpenChange} width={460} title="スマホ" subtitle="Phone · P closes">
      <div className="flex flex-col gap-4">
        <div className="corner bg-linear-to-br from-ink-3 to-ink-2 px-4 py-3">{lock}</div>
        <div className="grid grid-cols-3 gap-2">{apps.map((it) => tile(it, 'app'))}</div>
        <div>
          <div className="mb-1.5 font-pixel text-[0.85em] text-paper-dim">設定 · Settings</div>
          <div className="grid grid-cols-3 gap-2">{switches.map((it) => tile(it, 'switch'))}</div>
        </div>
        {footer}
      </div>
    </Window>
  )
}
