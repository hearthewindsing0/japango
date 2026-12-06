import type { ReactNode } from 'react'
import { Kbd, Shade, cn } from '../ui'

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
        'relative flex min-h-[4.8em] flex-col items-center justify-center gap-1 rounded-2xl px-2 py-2.5 text-center transition-colors',
        kind === 'switch' && it.on ? 'bg-white/85 text-sumi' : 'bg-white/8 text-white hover:bg-white/15',
      )}
    >
      <span className="text-[1.6em] leading-none" aria-hidden>
        {it.icon}
      </span>
      <span className="text-[0.95em] leading-tight">{it.label}</span>
      {it.note && <span className={cn('text-[0.75em] leading-tight', kind === 'switch' && it.on ? 'text-sumi/70' : 'text-white/55')}>{it.note}</span>}
      {it.shortcut && <Kbd className="absolute top-1.5 left-1.5 text-[0.62em] opacity-50">{it.shortcut}</Kbd>}
    </button>
  )
  return (
    <Shade open={open} onOpenChange={onOpenChange} title="Menu">
      <div className="flex flex-col gap-4">
        <div className="px-2 pt-1">{lock}</div>
        <div className="grid grid-cols-3 gap-2">{apps.map((it) => tile(it, 'app'))}</div>
        <div>
          <div className="mb-1.5 px-1 text-[0.8em] text-white/55">設定 · Settings</div>
          <div className="grid grid-cols-3 gap-2">{switches.map((it) => tile(it, 'switch'))}</div>
        </div>
        {footer}
      </div>
    </Shade>
  )
}
