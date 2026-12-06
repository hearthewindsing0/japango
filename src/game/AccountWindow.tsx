import { useState } from 'react'
import { Button } from '../ui'
import { FREE_ACCOUNT, FREE_GUEST } from './free-ai'
import { HumanCheck } from './HumanCheck'
import { addPasskey, emailLink, neverAsk, setNeverAsk, signInPasskey, signInWith, signOut, useAccount } from './account'

/** Why the window opened by itself: just arrived, or about to charge the card. */
export type SaveReason = 'arrived' | 'talked' | 'topup' | 'ai' | 'returning' | null

const INTRO: Record<Exclude<SaveReason, null>, { ja: string; en: string }> = {
  arrived: {
    ja: 'アカウントを作成',
    en: 'Create an account to save your progress.',
  },
  talked: {
    ja: 'アカウントを作成',
    en: 'Create an account to save your progress.',
  },
  returning: {
    ja: 'おかえりなさい！',
    en: 'Welcome back! Sign in the way you did before, and your character, card and stamps come along.',
  },
  ai: {
    ja: 'アカウントでもっと話そう',
    en: `Your ${FREE_GUEST} free AI replies are used up. Make an account for ${FREE_ACCOUNT} more free, then pay as you go from your card.`,
  },
  topup: {
    ja: 'チャージにはアカウントが必要です',
    en: 'You need an account to charge your card. Sign in first, then charge.',
  },
}

const input = 'corner-sm h-11 min-w-0 flex-1 bg-ink-3 px-3 text-paper outline-none focus:shadow-[inset_0_0_0_2px_var(--color-kin)]'

/** The account window: save the guest into an account (sign in), or see
 *  who's signed in, add a passkey, sign out. */
export function AccountPanel({ reason, onGuest }: { reason: SaveReason; onGuest?: () => void }) {
  const st = useAccount()
  const [email, setEmail] = useState('')
  const [sent, setSent] = useState<string | null>(null)
  const [busy, setBusy] = useState<string | null>(null)
  const [err, setErr] = useState<string | null>(null)
  const [note, setNote] = useState<string | null>(null)
  const [never, setNever] = useState(neverAsk)

  const run = async (what: string, f: () => Promise<string | null>) => {
    setBusy(what)
    setErr(null)
    setNote(null)
    const e = await f().catch((x: unknown) => (x instanceof Error ? x.message : String(x)))
    setBusy(null)
    if (e) setErr(e)
    return !e
  }

  if (st.status === 'loading') return <p className="text-paper-dim">…</p>
  if (st.status === 'off') return <p className="text-sm text-paper-dim">Accounts aren’t switched on here yet. Your game is kept in this browser for now.</p>

  if (st.status === 'signed')
    return (
      <div className="flex flex-col gap-4 text-[0.95em] leading-relaxed">
        <p className="corner-sm bg-matcha px-3 py-2 text-sumi">
          ✅ Saved to your account: <b>{st.email}</b>. Sign in with it on any device to pick up where you left off.
        </p>
        <p className="text-[0.8em] text-paper-dim">🔒 Your AI key (if you connected one) isn’t part of your account: it stays on this device only.</p>
        {st.methods.includes('passkey') && (
          <div className="flex flex-col gap-1">
            <Button
              variant="secondary"
              disabled={!!busy}
              onClick={() => run('addkey', addPasskey).then((ok) => ok && setNote('Passkey added. Next time, sign in with it in one tap.'))}
            >
              🔑 Add a passkey to this device
            </Button>
            <span className="text-[0.8em] text-paper-dim">Sign in next time with Face ID, a fingerprint or your screen lock. No email needed.</span>
          </div>
        )}
        {note && <p className="text-[0.85em] text-matcha">{note}</p>}
        {err && <p className="text-[0.85em] text-shu">{err}</p>}
        <Button variant="outline" disabled={!!busy} onClick={() => void signOut()}>
          Switch account
        </Button>
        <p className="text-[0.8em] text-paper-dim">Signs you out and back to the title, to sign in as someone else or start a new character. Your game stays safe in your account, and this device remembers it for next time.</p>
      </div>
    )

  const intro = reason ? INTRO[reason] : null
  const m = st.methods
  return (
    <div className="flex flex-col gap-4 text-[0.95em] leading-relaxed">
      {intro ? (
        <div>
          <div className="font-pixel text-lg" lang="ja">
            {intro.ja}
          </div>
          <p>{intro.en}</p>
        </div>
      ) : (
        <p>
          You’re playing as a <b>guest</b>: everything is kept in this browser only. <b>Save to an account</b> and your character, stamps, KAERU card and the people who remember
          you are safe, on any device. Nothing you’ve done so far is lost.
        </p>
      )}
      {(m.includes('google') || m.includes('apple')) && (
        <div className="flex flex-col gap-2">
          {m.includes('google') && (
            <Button size="lg" variant="gold" disabled={!!busy} onClick={() => void run('google', () => signInWith('google'))}>
              Continue with Google
            </Button>
          )}
          {m.includes('apple') && (
            <Button size="lg" variant="secondary" disabled={!!busy} onClick={() => void run('apple', () => signInWith('apple'))}>
              Continue with Apple
            </Button>
          )}
        </div>
      )}
      {m.includes('email') &&
        (sent ? (
          <p className="corner-sm bg-ink-3 px-3 py-2">
            📬 We emailed a sign-in link to <b>{sent}</b>. Open it on this device within 15 minutes.{' '}
            <button type="button" className="underline" onClick={() => setSent(null)}>
              Use another email
            </button>
          </p>
        ) : (
          <form
            className="flex flex-col gap-1 text-[0.85em]"
            onSubmit={(e) => {
              e.preventDefault()
              const to = email.trim()
              if (!/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(to)) return setErr('That doesn’t look like an email address.')
              void run('email', () => emailLink(to)).then((ok) => ok && setSent(to))
            }}
          >
            <span>{m.includes('google') || m.includes('apple') ? 'Or get' : 'Get'} a sign-in link by email</span>
            <div className="flex gap-2">
              <input
                type="email"
                className={input}
                value={email}
                placeholder="you@example.com"
                autoComplete="email"
                onChange={(e) => setEmail(e.target.value)}
                onKeyDown={(e) => e.stopPropagation()}
              />
              <Button type="submit" disabled={!!busy}>
                {busy === 'email' ? 'Sending…' : 'Email me'}
              </Button>
            </div>
            <HumanCheck inline />
          </form>
        ))}
      {m.includes('passkey') && (
        <button type="button" className="self-start text-[0.85em] text-paper-dim underline hover:text-paper" disabled={!!busy} onClick={() => void run('passkey', signInPasskey)}>
          🔑 Sign in with a passkey
        </button>
      )}
      {err && <p className="text-[0.85em] text-shu">{err}</p>}
      {onGuest && (
        <Button variant="outline" onClick={onGuest}>
          {reason === 'topup' || reason === 'ai' ? 'Not now' : 'Continue as a guest'}
        </Button>
      )}
      {(reason === 'arrived' || reason === 'talked') && (
        <label className="flex cursor-pointer items-center gap-2 self-center text-[0.85em] text-paper-dim">
          <input
            type="checkbox"
            className="size-4 accent-[var(--color-kin)]"
            checked={never}
            onChange={(e) => {
              setNever(e.target.checked)
              setNeverAsk(e.target.checked)
            }}
          />
          Don’t ask me again
        </label>
      )}
      <p className="text-[0.75em] text-paper-dim">We only keep your email to sign you in and find your card. No passwords, no newsletters.</p>
    </div>
  )
}
