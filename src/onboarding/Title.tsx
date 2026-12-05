import { useState, type ReactNode } from 'react'
import { Button, UiRoot, Window } from '../ui'
import type { Avatar } from '../game/avatar'

/** An account used on this device before (game/account.ts). */
export interface TitleAccount {
  email: string
  /** How it signs in, in words: "Google", "a passkey"... */
  via: string
}

/** The title over the slowly turning diorama.
 *
 *  - Signed in, or a guest with a character: Continue as them.
 *  - Signed out on a device that has played with an account before:
 *    Continue as that account (signing in the way it did last time), or
 *    switch to another account, or start a new character.
 *  - Nobody yet: Start, or "I have an account".
 *
 *  `signIn`: the account window, for "I have an account" and "Use another
 *  account" (once signed in, the character shows up under Continue). */
export function Title({
  saved,
  scale,
  width,
  height,
  onStart,
  onContinue,
  signIn,
  accounts = [],
  onResume,
}: {
  saved: Avatar | null
  scale: number
  width: number
  height: number
  onStart: () => void
  onContinue: () => void
  signIn?: ReactNode
  accounts?: TitleAccount[]
  /** Sign back in as one of `accounts`; resolves to a note to show (an
   *  email sent, an error), or null. */
  onResume?: (email: string) => Promise<string | null>
}) {
  const [account, setAccount] = useState(false)
  const [note, setNote] = useState<string | null>(null)
  const [busy, setBusy] = useState(false)
  const resume = async (email: string) => {
    if (!onResume) return
    setBusy(true)
    setNote(null)
    setNote(await onResume(email).catch((e: unknown) => (e instanceof Error ? e.message : String(e))))
    setBusy(false)
  }
  const [last, ...others] = accounts
  return (
    <UiRoot scale={scale} className="absolute top-0 left-0" style={{ width, height }}>
      {/* Soft vignette so the logo reads over the city. */}
      <div className="pointer-events-none absolute inset-0 bg-[radial-gradient(ellipse_at_50%_42%,transparent_30%,rgb(13_12_18/0.6)_100%)]" />
      <div className="absolute inset-0 flex flex-col items-center justify-between gap-6 px-6 pt-[12%] pb-[8%] text-center">
        <div className="flex flex-col items-center gap-3">
          <h1 className="font-arcade text-5xl leading-none text-paper [text-shadow:4px_4px_0_var(--color-shu),8px_8px_0_rgb(13_12_18/0.8)]">NAKA NAKA</h1>
          <div className="font-pixel text-3xl leading-none text-paper drop-hard" lang="ja">なかなか</div>
          <div className="corner-sm bg-ink/80 px-4 py-1.5 font-pixel text-2xl text-gold drop-hard" lang="ja">
            六本木 <span className="text-lg text-paper-dim">· Roppongi, Tokyo</span>
          </div>
        </div>
        <div className="flex w-[min(22rem,100%)] flex-col gap-3">
          {saved ? (
            <>
              <Button size="lg" variant="primary" className="h-16 w-full flex-col gap-1" onClick={onContinue} autoFocus>
                <span className="text-xl">つづける · Continue</span>
                <span className="text-sm font-normal text-white/85">
                  as <span lang="ja">{saved.kana}</span> ({saved.name})
                </span>
              </Button>
              <Button size="lg" variant="outline" className="w-full" onClick={onStart}>
                New character
              </Button>
            </>
          ) : last ? (
            <>
              <Button size="lg" variant="primary" className="h-16 w-full flex-col gap-1" disabled={busy} onClick={() => void resume(last.email)} autoFocus>
                <span className="text-xl">つづける · Continue</span>
                <span className="max-w-full truncate text-sm font-normal text-white/85">
                  as {last.email} · {last.via}
                </span>
              </Button>
              {others.map((a) => (
                <Button key={a.email} variant="secondary" className="w-full truncate" disabled={busy} onClick={() => void resume(a.email)}>
                  {a.email}
                </Button>
              ))}
              {note && <p className="corner-sm bg-ink/85 px-3 py-2 text-sm text-paper">{note}</p>}
              <div className="flex gap-3">
                {signIn && (
                  <Button variant="outline" className="flex-1" onClick={() => setAccount(true)}>
                    Switch account
                  </Button>
                )}
                <Button variant="outline" className="flex-1" onClick={onStart}>
                  New character
                </Button>
              </div>
            </>
          ) : (
            <>
              <Button size="lg" variant="primary" className="h-16 w-full flex-col gap-1" onClick={onStart} autoFocus>
                <span className="text-xl">はじめる · Start</span>
              </Button>
              {signIn && (
                <Button size="lg" variant="outline" className="w-full" onClick={() => setAccount(true)}>
                  ログイン · I have an account
                </Button>
              )}
            </>
          )}
        </div>
      </div>
      {signIn && (
        <Window open={account && !saved} onOpenChange={setAccount} width={460} title="ログイン" subtitle="Sign in to pick up your game">
          {signIn}
        </Window>
      )}
    </UiRoot>
  )
}
