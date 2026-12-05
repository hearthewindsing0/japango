import { useEffect, useRef, useState } from 'react'
import { Badge, Button, cn } from '../ui'
import { startCharge, useCard, useTap, type CardLine } from './card'
import { FARE_YEN, dollars, yen, type PackId } from './shop'
import { lineStation } from './station'

// The カエルカード (KAERU card) window: the card, what's on it, what it
// paid for, and charging it (チャージ) with real money through Stripe.
// カエル is a frog, and 買える (kaeru) means "can buy".

/** The card itself: a green IC card with a frog on it. */
export function KaeruCard({ number, balance, className }: { number?: string; balance?: number; className?: string }) {
  return (
    <div
      className={cn(
        'relative aspect-[1.586] w-full max-w-[340px] overflow-hidden rounded-[14px] text-sumi shadow-[0_6px_0_rgb(0_0_0/0.35)]',
        'bg-[radial-gradient(120%_90%_at_85%_10%,#c8f08a_0%,#7cc25c_45%,#3f8f3a_100%)]',
        className,
      )}
    >
      {/* Lily pad stripes, and the frog. */}
      <div className="absolute -right-10 -bottom-14 size-48 rounded-full bg-[#2f7a33]/45" />
      <div className="absolute -right-2 -bottom-6 size-32 rounded-full bg-[#2f7a33]/50" />
      <div className="absolute right-4 bottom-3 text-[64px] leading-none drop-shadow-[0_3px_0_rgb(0_0_0/0.25)]">🐸</div>
      <div className="absolute top-3 left-4">
        <div className="font-arcade text-[15px] tracking-wider">KAERU</div>
        <div className="mt-1 font-pixel text-lg font-bold">カエルカード</div>
      </div>
      {/* The IC chip mark. */}
      <div className="absolute top-3.5 right-4 grid h-7 w-9 grid-cols-2 gap-[2px] rounded-[5px] bg-[#e9d27a] p-[3px] shadow-[inset_0_0_0_1px_#a68a2a]">
        {[0, 1, 2, 3].map((i) => (
          <i key={i} className="rounded-[2px] bg-[#d8bb55]" />
        ))}
      </div>
      {balance != null && (
        <div className="absolute bottom-10 left-4">
          <div className="text-[11px] font-bold opacity-75">残高 · balance</div>
          <div className="font-arcade text-xl">{yen(balance)}</div>
        </div>
      )}
      {number && <div className="absolute bottom-3 left-4 font-arcade text-[9px] tracking-widest opacity-70">{number}</div>}
    </div>
  )
}

const when = (at: string) => {
  const d = new Date(at.replace(' ', 'T') + 'Z')
  return Number.isNaN(d.getTime()) ? '' : `${d.getMonth() + 1}/${d.getDate()} ${String(d.getHours()).padStart(2, '0')}:${String(d.getMinutes()).padStart(2, '0')}`
}

/** A history line in words: Japanese first, the way a card statement or a
 *  ticket machine's 履歴 (rireki, history) shows it. */
function describe(l: CardLine): { ja: string; en: string } {
  if (l.kind === 'starter') return { ja: 'プレゼント', en: 'Welcome gift' }
  if (l.kind === 'charge') return { ja: 'チャージ', en: 'Charge (top-up)' }
  if (l.kind === 'refund') return { ja: '払い戻し', en: 'Refund' }
  if (l.kind === 'move') return l.amount > 0 ? { ja: '移し替え', en: `Moved in from card ${l.item ?? ''}`.trim() } : { ja: '移し替え', en: `Moved to card ${l.item ?? ''}`.trim() }
  const [item, count] = (l.item ?? '').split('*')
  const fare = /^fare:(\w+)$/.exec(item)
  if (fare) {
    const st = lineStation(fare[1], '六本木')
    return { ja: `乗車 ${st && st.ref === fare[1] ? st.ja : ''} ${fare[1]}`, en: 'Subway ride' }
  }
  if (item.startsWith('antnbee:')) return { ja: 'アントンビー', en: `Ant 'n Bee${count ? `, ${count} drinks` : ''}` }
  return { ja: '支払い', en: 'Payment' }
}

/** `where`: the player's spot (as for ?at=), to come back to after paying. */
/** `askSave`: before a guest's first real-money charge, offer to save the
 *  card to an account first; true when it did (and the charge waits). */
export function CardPanel({ where, askSave }: { where?: () => string; askSave?: () => boolean }) {
  const st = useCard()
  const [busy, setBusy] = useState<PackId | null>(null)
  const [err, setErr] = useState<string | null>(null)

  if (st.status === 'loading') return <div className="py-6 text-center text-paper-dim">カードを読み込み中… Reading your card…</div>
  if (st.status === 'none')
    return (
      <div className="flex flex-col items-center gap-3 py-2 text-center">
        <KaeruCard />
        <p className="text-sm text-paper-dim">The card reader is offline here, so the gates are open and drinks are on the house.</p>
      </div>
    )
  const card = st.card
  const charge = async (id: PackId) => {
    if (askSave?.()) return
    setBusy(id)
    setErr(null)
    const e = await startCharge(id, where?.())
    if (e) {
      setErr(e)
      setBusy(null)
    }
  }
  return (
    <div className="flex flex-col gap-4">
      <div className="flex flex-wrap items-center gap-4">
        <KaeruCard number={card.number} balance={card.balance} className="max-w-[280px] flex-1 basis-[240px]" />
        <div className="min-w-0 flex-1 basis-[150px] text-sm leading-relaxed">
          <div>
            <b className="font-pixel text-base">残高</b> <span className="text-paper-dim">(ざんだか) balance</span>
          </div>
          <div className="font-arcade text-2xl text-gold">{yen(card.balance)}</div>
          <div className="mt-2 text-paper-dim">
            Tap it at the station gates (a ride is {yen(FARE_YEN)}) and pay at the bar. It's how most people in Tokyo pay for small things.
          </div>
        </div>
      </div>

      <section>
        <div className="mb-1.5 flex flex-wrap items-baseline gap-x-2 border-b border-paper/15 pb-1">
          <span className="font-pixel text-lg text-gold">チャージ</span>
          <span className="text-xs text-paper-dim">(chāji, from English "charge"): put money on the card</span>
        </div>
        {card.canCharge ? (
          <div className="grid grid-cols-3 gap-2">
            {card.packs.map((p) => (
              <Button
                key={p.id}
                variant={p.tag ? 'gold' : 'secondary'}
                className="relative h-auto flex-col gap-1.5 py-3"
                disabled={!!busy || card.balance + p.yen > card.max}
                onClick={() => charge(p.id as PackId)}
              >
                {p.tag && (
                  <Badge variant="shu" className="absolute -top-2.5 right-1 text-[10px]">
                    {p.tag}
                  </Badge>
                )}
                <span className="font-arcade text-sm">{yen(p.yen)}</span>
                <span className="text-sm font-normal opacity-80">{busy === p.id ? '…' : dollars(p.cents)}</span>
              </Button>
            ))}
          </div>
        ) : (
          <div className="corner-sm bg-white/5 px-3 py-2 text-sm text-paper-dim">Charging isn't open yet. Your card works with what's on it.</div>
        )}
        {err && <div className="mt-2 text-sm text-shu">{err}</div>}
        {card.canCharge && <div className="mt-1.5 text-xs text-paper-dim">Paid securely through Stripe. Game yen only: it can't be cashed out.</div>}
      </section>

      <section>
        <div className="mb-1.5 flex flex-wrap items-baseline gap-x-2 border-b border-paper/15 pb-1">
          <span className="font-pixel text-lg text-gold">履歴</span>
          <span className="text-xs text-paper-dim">(りれき) history</span>
        </div>
        <div className="flex flex-col">
          {card.history.map((l, i) => {
            const d = describe(l)
            return (
              <div key={i} className="grid grid-cols-[5.5rem_1fr_auto] items-baseline gap-2 border-b border-paper/5 py-1 text-sm">
                <span className="font-arcade text-[9px] text-paper-dim">{when(l.at)}</span>
                <span className="min-w-0 truncate">
                  <b className="font-pixel">{d.ja}</b> <span className="text-xs text-paper-dim">{d.en}</span>
                </span>
                <span className={cn('font-arcade text-[11px]', l.amount < 0 ? 'text-paper' : 'text-matcha')}>
                  {l.amount < 0 ? '-' : '+'}
                  {yen(Math.abs(l.amount))}
                </span>
              </div>
            )
          })}
        </div>
      </section>
      <div className="text-xs text-paper-dim">
        Card {card.number}. It lives in this browser: clearing site data loses it, like dropping a real card.
      </div>
    </div>
  )
}

/** A short beep or two, like a reader: one high ピッ for yes, a lower
 *  triple ピピピ for no. */
function beep(ok: boolean) {
  try {
    const ctx = new AudioContext()
    const notes = ok ? [[2100, 0, 0.11]] : [[1300, 0, 0.09], [1300, 0.13, 0.09], [1300, 0.26, 0.09]]
    for (const [f, t, d] of notes) {
      const o = ctx.createOscillator()
      const g = ctx.createGain()
      o.type = 'square'
      o.frequency.value = f
      g.gain.setValueAtTime(0.0001, ctx.currentTime + t)
      g.gain.exponentialRampToValueAtTime(0.08, ctx.currentTime + t + 0.01)
      g.gain.exponentialRampToValueAtTime(0.0001, ctx.currentTime + t + d)
      o.connect(g).connect(ctx.destination)
      o.start(ctx.currentTime + t)
      o.stop(ctx.currentTime + t + d + 0.02)
    }
    setTimeout(() => void ctx.close(), 800)
  } catch {
    // no audio
  }
}

/**
 * The reader's screen, for a moment after each tap: at a gate it shows the
 * fare and what's left, like the little display on a real gate; when the
 * card's short it says so, with a way to charge it.
 */
export function TapReader({ muted, onCharge }: { muted: boolean; onCharge: () => void }) {
  const t = useTap()
  const [shown, setShown] = useState<typeof t>(null)
  const timer = useRef<ReturnType<typeof setTimeout> | null>(null)
  useEffect(() => {
    if (!t) return
    setShown(t)
    if (!muted) beep(t.ok)
    if (timer.current) clearTimeout(timer.current)
    timer.current = setTimeout(() => setShown(null), t.ok ? 2600 : 5000)
  }, [t, muted])
  useEffect(() => () => void (timer.current && clearTimeout(timer.current)), [])
  if (!shown) return null
  return (
    <div className="pointer-events-auto absolute top-[22%] left-1/2 z-[3] -translate-x-1/2" onClick={(e) => e.stopPropagation()}>
      <div
        className={cn(
          'corner w-[min(19rem,calc(100vw-24px))] px-4 py-3 text-center shadow-[0_5px_0_rgb(0_0_0/0.35)]',
          shown.ok ? 'bg-[#0f2a4a] text-paper [box-shadow:inset_0_0_0_2px_#5fd3e6]' : 'bg-shu text-white',
        )}
      >
        {shown.ok ? (
          <>
            <div className="font-pixel text-2xl">ピッ</div>
            {shown.paid > 0 && (
              <div className="mt-1 text-sm">
                <b className="font-pixel">{shown.where === 'shop' ? 'お支払い' : '運賃'}</b>{' '}
                <span className="opacity-75">({shown.where === 'shop' ? 'oshiharai, payment' : 'unchin, fare'})</span>{' '}
                <span className="font-arcade text-xs">{yen(shown.paid)}</span>
              </div>
            )}
            <div className="mt-1 text-sm">
              <b className="font-pixel">残額</b> <span className="opacity-75">(zangaku, left)</span>{' '}
              <span className="font-arcade text-sm text-sora">{yen(shown.balance)}</span>
            </div>
          </>
        ) : (
          <>
            <div className="font-pixel text-2xl">ピピピッ</div>
            <div className="mt-1 font-pixel text-lg">残高不足です</div>
            <div className="text-sm opacity-90">(zandaka-busoku desu) Not enough on your card.</div>
            <div className="mt-1 text-sm">
              <b className="font-pixel">チャージしてください</b>
              <div className="text-xs opacity-90">(chāji shite kudasai) Please charge it.</div>
            </div>
            <Button variant="gold" size="sm" className="mt-2" onClick={onCharge}>
              🐸 チャージ · Charge
            </Button>
          </>
        )}
      </div>
    </div>
  )
}
