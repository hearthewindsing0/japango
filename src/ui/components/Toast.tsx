import { Portal, Toast as RxToast } from 'radix-ui'
import type { ReactNode } from 'react'
import { create } from 'zustand'
import { cn } from '../lib/cn'
import { useUiScale } from './UiRoot'

export type ToastKind = 'celebrate' | 'info' | 'discovery' | 'warn'

interface ToastItem {
  id: number
  kind: ToastKind
  title: ReactNode
  body?: ReactNode
  duration: number
}

// A store so any code (game loop included) can call toast().
const useToasts = create<{ items: ToastItem[] }>(() => ({ items: [] }))
let nextId = 1

/** Show a toast from anywhere: toast({ kind: 'celebrate', title: 'ようこそ！' }). */
export function toast(t: { kind?: ToastKind; title: ReactNode; body?: ReactNode; duration?: number }) {
  const item = { id: nextId++, kind: t.kind ?? 'info', title: t.title, body: t.body, duration: t.duration ?? 3500 }
  useToasts.setState((s) => ({ items: [...s.items.slice(-3), item] }))
  return item.id
}

function dismiss(id: number) {
  useToasts.setState((s) => ({ items: s.items.filter((t) => t.id !== id) }))
}

const ICON: Record<ToastKind, string> = { celebrate: '🎉', info: '✦', discovery: '★', warn: '!' }
const TONE: Record<ToastKind, string> = {
  celebrate: 'bg-shu text-white',
  info: 'bg-ink text-paper frame',
  discovery: 'bg-ink text-paper frame-gold',
  warn: 'bg-kin text-sumi',
}

/** Renders toasts. Put one inside your UiRoot. */
export function Toaster({ position = 'top' }: { position?: 'top' | 'bottom' }) {
  const list = useToasts((s) => s.items)
  const { scale, theme } = useUiScale()
  return (
    <RxToast.Provider swipeDirection="up">
      {list.map((t) => (
        <RxToast.Root
          key={t.id}
          duration={t.duration}
          onOpenChange={(open) => !open && dismiss(t.id)}
          className="animate-pop drop-hard data-[state=closed]:opacity-0 data-[swipe=end]:-translate-y-[var(--radix-toast-swipe-end-y)]"
        >
          <div className={cn('corner flex items-center gap-3 px-5 py-3', TONE[t.kind])}>
            <span className={cn('text-2xl', t.kind === 'celebrate' && 'animate-thump')}>{ICON[t.kind]}</span>
            <div className="min-w-0">
              <RxToast.Title className="text-xl leading-tight">{t.title}</RxToast.Title>
              {t.body && <RxToast.Description className="text-sm opacity-80">{t.body}</RxToast.Description>}
            </div>
          </div>
        </RxToast.Root>
      ))}
      {/* In a portal, so the zoom isn't applied twice inside a UiRoot. */}
      <Portal.Root>
        <RxToast.Viewport
          className={cn(
            'jg-ui fixed left-1/2 z-50 flex w-max list-none max-w-[calc((100vw-32px)/var(--z))] -translate-x-1/2 flex-col items-center gap-2 outline-none',
            position === 'top' ? 'top-[18%]' : 'bottom-[18%]',
          )}
          data-theme={theme}
          style={{ zoom: scale, ['--z' as string]: scale }}
        />
      </Portal.Root>
    </RxToast.Provider>
  )
}
