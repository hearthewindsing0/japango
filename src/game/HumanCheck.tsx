// The "Quick check" card for Turnstile (turnstile.ts). Always mounted, so
// the widget has somewhere to live, but only seen in the rare case
// Cloudflare wants the player to tick the box; most never see it.

import { useEffect, useState } from 'react'
import { cn } from '../ui'
import { addHumanHost, cancelHumanCheck, useHumanCheck } from './turnstile'

/** `inline`: inside a window (the account window's email form) rather
 *  than floating over the game. */
export function HumanCheck({ inline = false }: { inline?: boolean }) {
  const [host, setHost] = useState<HTMLDivElement | null>(null)
  const showing = useHumanCheck()
  const on = !!host && showing === host
  useEffect(() => (host ? addHumanHost(host) : undefined), [host])
  return (
    <div
      role={on ? 'dialog' : undefined}
      aria-hidden={!on}
      aria-label="Quick check"
      className={cn(
        inline ? 'w-full' : 'pointer-events-auto absolute bottom-[22%] left-1/2 z-50 w-[340px] max-w-[92vw] -translate-x-1/2',
        on ? 'corner-sm flex flex-col gap-2 bg-paper px-3 py-2.5 text-ink drop-hard-sm' : 'pointer-events-none h-0 overflow-hidden opacity-0',
      )}
    >
      {on && (
        <div className="flex items-start justify-between gap-2">
          <div>
            <p className="text-[1.05em]">ちょっと確認させてください</p>
            <p className="text-[0.85em] text-ink/70">A quick check that you’re a person. It keeps bots from using up the free conversations.</p>
          </div>
          <button type="button" onClick={cancelHumanCheck} className="shrink-0 px-1 text-ink/50 hover:text-ink" aria-label="Close">
            ✕
          </button>
        </div>
      )}
      <div ref={setHost} className="flex min-h-0 justify-center" />
    </div>
  )
}
