import { useEffect, useState, type ReactNode } from 'react'
import { cn } from '../ui'

/**
 * Where you are, said once: a title that fades in when you reach a new
 * street, station or room, and fades out after a few seconds (the clean
 * screen's stand-in for the always-on place panel).
 */
export function PlaceBanner({ id, title, subtitle, detail, hold = 3500 }: { id: string; title: ReactNode; subtitle?: ReactNode; detail?: ReactNode; hold?: number }) {
  const [shown, setShown] = useState<string | null>(null)
  const [visible, setVisible] = useState(false)
  useEffect(() => {
    if (!id) return
    setShown(id)
    setVisible(true)
    const t = window.setTimeout(() => setVisible(false), hold)
    return () => window.clearTimeout(t)
  }, [id, hold])
  if (!shown) return null
  return (
    <div
      aria-live="polite"
      className={cn(
        'pointer-events-none absolute inset-x-0 top-[9%] flex justify-center px-4 transition-[opacity,transform] duration-700 motion-reduce:transition-none',
        visible ? 'translate-y-0 opacity-100' : '-translate-y-2 opacity-0',
      )}
    >
      <div className="flex flex-col items-center text-center text-white [text-shadow:0_2px_0_rgb(0_0_0/0.55),0_0_18px_rgb(0_0_0/0.45)]">
        <div className="font-pixel text-[2.4em] leading-tight">{title}</div>
        {subtitle && <div className="mt-0.5 text-[1.05em]">{subtitle}</div>}
        {detail && <div className="mt-1 text-[0.9em] text-white/85">{detail}</div>}
        <div className="mt-2 h-px w-40 bg-linear-to-r from-transparent via-white/80 to-transparent" />
      </div>
    </div>
  )
}
