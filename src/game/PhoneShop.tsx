import { useState } from 'react'
import { Button, ChoiceList, Furigana } from '../ui'
import { give, useBag } from '../state/bag'
import { payAtShop } from './card'
import type { Dict } from './dict'
import { jaSegments, pickWord, type WordPick } from './JaText'
import { speak } from './speech'
import { PHONE_YEN } from './shop'

// Buying a Japanese phone at a carrier shop (ソフトバンク, ドコモ, au...):
// the first mini story. Until you have one, the Talk app has no number to
// text from and nobody can swap numbers with you. The clerk walks you
// through it in shop Japanese, a little English if you ask, and you pay
// with the KAERU card.

/** Carrier shops in the map's shop names. */
export const PHONE_SHOP = /ソフトバンク|softbank|ドコモ|docomo|^au\b|au style|auショップ|ワイモバイル|y!mobile|ymobile|楽天モバイル|rakuten mobile|uq|携帯|ケータイ|モバイル|mobile/i

interface Choice {
  ja: string
  en: string
  /** The step it leads to; a string is the clerk's gentle redirect. */
  to: number | 'pay' | { ja: string; en: string }
}

interface Step {
  ja: string
  en: string
  choices: Choice[]
}

const STEPS: Step[] = [
  {
    ja: 'いらっしゃいませ。本日はどのようなご用件でしょうか？',
    en: 'Welcome. How can I help you today?',
    choices: [
      { ja: '携帯を買いたいんですが。', en: 'I’d like to buy a phone.', to: 1 },
      { ja: 'SIMカードがほしいです。', en: 'I want a SIM card.', to: 1 },
      {
        ja: 'Phone, please. English OK?',
        en: '(in English)',
        to: {
          ja: 'あ、えっと… Phone? はい、ケータイですね。こちらへどうぞ。',
          en: 'Ah, um… Phone? Yes, a mobile. This way, please.',
        },
      },
    ],
  },
  {
    ja: 'ご契約ですか？それともプリペイドですか？',
    en: 'A contract, or prepaid?',
    choices: [
      { ja: 'プリペイドでお願いします。', en: 'Prepaid, please.', to: 2 },
      {
        ja: '契約でお願いします。',
        en: 'A contract, please.',
        to: {
          ja: 'ご契約には在留カードが必要です。お持ちでなければ、プリペイドがおすすめですよ。',
          en: 'A contract needs a residence card. If you don’t have one, I’d recommend prepaid.',
        },
      },
      {
        ja: 'どう違いますか？',
        en: 'What’s the difference?',
        to: {
          ja: '契約は毎月お支払い、プリペイドは先にお支払いです。旅行の方はプリペイドが多いですね。',
          en: 'With a contract you pay monthly; prepaid you pay up front. Visitors usually go prepaid.',
        },
      },
    ],
  },
  {
    ja: '身分証明書を見せていただけますか？',
    en: 'May I see some ID?',
    choices: [
      { ja: 'はい、パスポートです。', en: 'Yes, here’s my passport.', to: 3 },
      {
        ja: '身分証明書って何ですか？',
        en: 'What’s 身分証明書?',
        to: {
          ja: 'パスポートなど、お名前がわかるものです。',
          en: 'Something with your name on it, like a passport.',
        },
      },
    ],
  },
  {
    ja: `ありがとうございます。今キャンペーン中で、通話とデータのプランが${PHONE_YEN}円です。`,
    en: `Thank you. There’s a campaign on: a calls-and-data plan is ¥${PHONE_YEN}.`,
    choices: [
      {
        ja: 'それでお願いします。カードで。',
        en: 'That one, please. By card.',
        to: 'pay',
      },
      {
        ja: '安いですね！',
        en: 'That’s cheap!',
        to: {
          ja: 'はい、今だけなんです。いかがですか？',
          en: 'Yes, only for now. Shall we?',
        },
      },
    ],
  },
]

function number() {
  const d = () => Math.floor(Math.random() * 10)
  return `080-${d()}${d()}${d()}${d()}-${d()}${d()}${d()}${d()}`
}

export function PhoneShopPanel({
  shop,
  dict,
  furigana,
  english,
  muted,
  onWord,
  onDone,
}: {
  shop: string
  dict: Dict | null
  furigana: boolean
  english: boolean
  muted: boolean
  onWord: (w: WordPick) => void
  onDone: () => void
}) {
  const phone = useBag((s) => s.items.phone)
  const [step, setStep] = useState(0)
  const [line, setLine] = useState<{ ja: string; en: string }>(STEPS[0])
  const [said, setSaid] = useState<string | null>(null)
  const [paying, setPaying] = useState(false)
  const [done, setDone] = useState<{ ja: string; en: string } | null>(null)
  const clerk = (l: { ja: string; en: string }) => {
    setLine(l)
    if (!muted) void speak(l.ja, null)
  }
  const ja = (t: string) => <Furigana text={jaSegments(t, dict)} furigana={furigana} onWord={pickWord(onWord)} />

  if (phone && !done)
    return (
      <div className="flex flex-col gap-2">
        <p>{ja('いつもありがとうございます。')}</p>
        <p className="text-paper-dim">You already have a Japanese phone: {phone.note}. Swap numbers with people you meet (番号交換).</p>
        <Button onClick={onDone}>OK</Button>
      </div>
    )

  const choose = async (c: Choice) => {
    setSaid(c.ja)
    if (c.to === 'pay') {
      setPaying(true)
      const r = await payAtShop(['phone:prepaid'])
      setPaying(false)
      if (!r.ok && r.reason === 'low') {
        clerk({
          ja: '申し訳ございません、カードの残高が足りないようです。',
          en: 'I’m sorry, the card doesn’t seem to have enough on it.',
        })
        return
      }
      // Paid (or no card here, offline: on the house).
      const n = number()
      give({
        id: 'phone',
        ja: 'プリペイド携帯',
        en: 'Prepaid Japanese phone',
        note: n,
      })
      const end = {
        ja: `ありがとうございます！お客様の番号は${n}です。`,
        en: `Thank you! Your number is ${n}.`,
      }
      clerk(end)
      setDone(end)
      return
    }
    if (typeof c.to === 'number') {
      setStep(c.to)
      clerk(STEPS[c.to])
    } else clerk(c.to)
  }

  return (
    <div className="flex flex-col gap-3">
      <div className="text-[0.8em] text-paper-dim">{shop} · 店員 shop clerk</div>
      {said && <div className="corner-sm self-end max-w-[85%] bg-matcha px-3 py-1.5 text-sumi">{ja(said)}</div>}
      <div className="corner-sm bg-paper px-3 py-2 text-ink">
        <div className="text-[1.1em] leading-[1.8]">{ja(line.ja)}</div>
        {english && <div className="text-[0.85em] opacity-70">{line.en}</div>}
      </div>
      {done ? (
        <div className="flex flex-col gap-2">
          <p className="text-[0.9em] text-paper-dim">📱 You have a Japanese phone. Ask people you meet: 「番号交換しませんか？」. Texts show up in 💬 Talk on the menu.</p>
          <Button variant="gold" onClick={onDone}>
            {ja('ありがとうございました！')}
          </Button>
        </div>
      ) : (
        <ChoiceList
          key={`${step}:${line.ja}`}
          autoFocus
          numbered
          items={STEPS[step].choices.map((c) => ({
            label: c.ja,
            hint: english ? c.en : undefined,
            disabled: paying,
          }))}
          onChoose={(i) => void choose(STEPS[step].choices[i])}
        />
      )}
    </div>
  )
}
