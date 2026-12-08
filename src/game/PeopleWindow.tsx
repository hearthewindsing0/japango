import { useEffect, useState } from 'react'
import { Button, Furigana, cn } from '../ui'
import { markSeen, pickReply, unreadOf, usePhone, type Text } from '../state/phone'
import { allBonds, ago, LEVEL_NAME, levelOf, useBonds } from './bonds'
import type { Dict } from './dict'
import { ENGLISH_BADGE, englishOf } from './english'
import { jaSegments, pickWord, type WordPick } from './JaText'
import { useBag } from '../state/bag'

// The phone's people app: everyone you've talked to (bonds.ts), how well
// they know you, and your texts with them (state/phone.ts). Opened from
// the menu shade. Not a collection: just who you know.

const clock = (ms: number) => new Date(ms).toLocaleString('ja-JP', { timeZone: 'Asia/Tokyo', month: 'numeric', day: 'numeric', hour: '2-digit', minute: '2-digit' })

export function PeoplePanel({ dict, furigana, english, onWord }: { dict: Dict | null; furigana: boolean; english: boolean; onWord: (w: WordPick) => void }) {
  useBonds((s) => s.v)
  const phone = usePhone()
  const bonds = allBonds()
  const ids = [...new Set([...Object.keys(bonds), ...Object.keys(phone.threads)])]
    .filter((id) => bonds[id]?.who || phone.threads[id]?.length)
    .sort((a, b) => Math.max(bonds[b]?.last ?? 0, phone.threads[b]?.at(-1)?.at ?? 0) - Math.max(bonds[a]?.last ?? 0, phone.threads[a]?.at(-1)?.at ?? 0))
  const [open, setOpen] = useState<string | null>(null)
  const myPhone = useBag((s) => s.items.phone)
  // No Japanese number yet: you can see who you've met, but nobody can
  // text you until you buy a phone (PhoneShop.tsx) and swap numbers.
  const noPhone = myPhone ? (
    <p className="mb-2 px-1 text-[0.8em] text-paper-dim">📱 あなたの番号 Your number: {myPhone.note}</p>
  ) : (
    <p className="corner-sm mb-2 bg-ink-3 px-3 py-2 text-[0.85em] text-paper-dim">
      📵 No Japanese number yet. Buy a prepaid phone at a phone shop (携帯ショップ), like the one across Roppongi Crossing from ALMOND, then swap numbers with people (番号交換).
    </p>
  )
  useEffect(() => {
    if (open) markSeen(open)
  }, [open, phone.threads[open ?? '']?.length]) // eslint-disable-line react-hooks/exhaustive-deps

  if (!ids.length)
    return (
      <div>
        {noPhone}
        <p className="p-2 text-paper-dim">Nobody yet. Walk up to someone and talk: the people you meet show up here, and friends you swap numbers with can text you.</p>
      </div>
    )

  if (open) {
    const b = bonds[open]
    const who = b?.who
    const level = levelOf(b)
    const plans = Object.values(phone.plans).filter((p) => p.person === open && p.status === 'set' && p.to > Date.now())
    const ja = (t: string) => <Furigana text={jaSegments(t, dict)} furigana={furigana} onWord={pickWord(onWord)} />
    return (
      <div className="flex flex-col gap-2">
        <div className="flex items-center gap-2">
          <Button size="sm" variant="ghost" onClick={() => setOpen(null)}>
            ← 戻る
          </Button>
          <div className="flex flex-col leading-tight">
            <span className="text-[1.1em]">{who?.name ?? open}</span>
            {b && (
              <span className="text-[0.8em] text-paper-dim">
                {LEVEL_NAME[level].ja} · {LEVEL_NAME[level].en} · met {b.met}×, last {ago(b.last)}
                {who && ` · ${ENGLISH_BADGE[englishOf({ id: open, age: who.age, occupation: who.job }).english]}`}
              </span>
            )}
          </div>
        </div>
        {plans.map((p) => (
          <div key={p.id} className="corner-sm bg-kin/90 px-3 py-1.5 text-sumi">
            📅 {p.what}: {ja(p.placeJa)} <span className="text-[0.85em]">({p.placeEn})</span>, {clock(p.from)}〜{clock(p.to).split(' ').at(-1)}
          </div>
        ))}
        <div className="flex max-h-[50vh] flex-col gap-1.5 overflow-y-auto pr-1">
          {(phone.threads[open] ?? []).map((t: Text) => (
            <div key={t.id} className={cn('flex flex-col gap-1', t.from === 'me' ? 'items-end' : 'items-start')}>
              <div className={cn('corner-sm max-w-[85%] px-3 py-1.5', t.from === 'me' ? 'bg-matcha text-sumi' : 'bg-paper text-ink')}>
                <div className="text-[1.05em] leading-[1.8]">{ja(t.ja)}</div>
                {english && t.en && <div className="text-[0.8em] opacity-70">{t.en}</div>}
                <div className="text-right text-[0.65em] opacity-50">{clock(t.at)}</div>
              </div>
              {t.replies && !t.chose && (
                <div className="flex flex-wrap justify-end gap-1 self-end">
                  {t.replies.map((r) => (
                    <Button key={r.id} size="sm" variant="gold" onClick={() => pickReply(open, t.id, r.id)} title={r.en}>
                      {r.ja}
                    </Button>
                  ))}
                </div>
              )}
            </div>
          ))}
          {!phone.threads[open]?.length && <p className="text-[0.85em] text-paper-dim">{b?.contact ? 'No texts yet.' : 'You haven’t swapped numbers yet. Next time you meet, ask: 番号交換しませんか？'}</p>}
        </div>
        {b?.memories.length ? (
          <details className="text-[0.85em] text-paper-dim">
            <summary className="cursor-pointer">What they remember about you ({b.memories.length})</summary>
            <ul className="mt-1 list-disc pl-5">
              {b.memories.map((m) => (
                <li key={m.fact}>{m.fact}</li>
              ))}
            </ul>
          </details>
        ) : null}
      </div>
    )
  }

  return (
    <div>
      {noPhone}
      <ul className="flex max-h-[60vh] flex-col gap-1 overflow-y-auto">
      {ids.map((id) => {
        const b = bonds[id]
        const level = levelOf(b)
        const last = phone.threads[id]?.at(-1)
        const unread = unreadOf(phone, id)
        return (
          <li key={id}>
            <button type="button" onClick={() => setOpen(id)} className="corner-sm flex w-full items-center gap-3 bg-ink-3 px-3 py-2 text-left hover:bg-ink-2">
              <span className="flex min-w-0 flex-1 flex-col leading-tight">
                <span>
                  {b?.who?.name ?? id} <span className="text-[0.8em] text-paper-dim">{b?.who?.nameEn}</span>
                </span>
                <span className="truncate text-[0.8em] text-paper-dim">
                  {last ? last.ja : b?.who ? `${b.who.age}, ${b.who.job}` : ''}
                </span>
              </span>
              <span className="shrink-0 text-right text-[0.75em] text-kin">
                {b?.contact && <span title="You have their number">📱 </span>}
                {LEVEL_NAME[level].ja}
              </span>
              {unread > 0 && <span className="shrink-0 rounded-full bg-shu px-2 text-[0.75em] text-white">{unread}</span>}
            </button>
          </li>
        )
      })}
      </ul>
    </div>
  )
}
