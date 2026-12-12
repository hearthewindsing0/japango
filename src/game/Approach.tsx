import { useMutation } from '@tanstack/react-query'
import { useEffect, useRef, useState } from 'react'
import { Button, ChoiceList, DialogueBox, Subtitle, Furigana, Kbd, cn } from '../ui'
import { npcReplyMutation, type Turn } from './ai'
import { useTalkSettings } from '../state/talk'
import { setChat, useChat } from '../state/chat'
import { talkHintSeen } from '../state/prefs'
import { GameAiError, gameReplyMutation, useAllowance, type Out } from './game-ai'
import type { AiAllowance } from './free-ai'
import { yen } from './shop'
import { useAccount } from './account'
import { againLine, bondOf, LEVEL_NAME, levelOf, meet, TONE } from './bonds'
import { ENGLISH_BADGE, ENGLISH_LINES, englishAnswer, englishOf } from './english'
import type { Dict } from './dict'
import { chatView, inputLock } from './input'
import { NOT_CAUGHT, matchIntent } from './intent'
import { jaSegments, pickWord, type WordPick } from './JaText'
import { holdUp, lifeLive, type Approachable, type ApproachLine, type LifePerson } from './life'
import { expressionFor } from './people3d/expressions'
import { chatFace } from './people3d/mode'
import { hush, speak, useListen } from './speech'
import { HUH_ASK, HUH_PREFACE } from './huh'
import { loadAvatar } from './avatar'
import { voiceFor } from './voices'
import { playerId } from '../state/player'
import { toRomaji } from './romaji'
import { usePrefs } from '../state/prefs'
import { useBag } from '../state/bag'
import { styleOf } from './speech-style'
import { ARCS, arcOf, finishBeat, liveBeat, storyBrief, storyCtx } from './story/engine'

// Walking up to someone: a "Join the conversation" prompt (Space, or tap
// it), then they greet you and you talk back. Say it out loud (hold Space, or
// the mic button), type it, or pick one of a few stock replies. They stop
// (and their group with them) while you talk, and carry on after.
//
// With the player's own AI connected (ai.ts), they answer whatever you say,
// in character. Without it, the game's AI does (game-ai.ts): 30 free
// replies, 250 more with an account, then ¥10 a reply from the KAERU card
// if the player says so. Otherwise what you say is matched to the nearest stock reply and they
// answer with their scripted line (intent.ts), so it's free.

type Step = 'greet' | 'recommend' | 'directions' | 'topic' | 'english' | 'bye' | 'live' | 'again' | 'number'

/** Stock replies, with the kind of answer each gets. */
const REPLIES: { step: Step; ja: string; en: string; romaji: string }[] = [
  { step: 'recommend', ja: 'このへんで、おすすめはありますか？', en: 'Anything around here you’d recommend?', romaji: 'Kono hen de, osusume wa arimasu ka?' },
  { step: 'directions', ja: 'すみません、道を教えてもらえますか？', en: 'Excuse me, could you tell me the way?', romaji: 'Sumimasen, michi o oshiete moraemasu ka?' },
  { step: 'topic', ja: '最近どうですか？', en: 'How have you been?', romaji: 'Saikin dō desu ka?' },
  { step: 'english', ja: '英語、話せますか？', en: 'Do you speak English?', romaji: 'Eigo, hanasemasu ka?' },
  { step: 'bye', ja: 'ありがとうございました！', en: 'Thank you! (say goodbye)', romaji: 'Arigatō gozaimashita!' },
]

/** Asking to swap numbers: offered once you have a Japanese phone (bought at
 *  a carrier shop, PhoneShop.tsx) and they're not a contact yet. */
const NUMBER_ASK = { step: 'number' as const, ja: '番号交換しませんか？', en: 'Shall we swap numbers?', romaji: 'Bangō kōkan shimasen ka?' }

/** Whether they'll swap numbers with you, and what they say. Decided by the
 *  game, never by the AI, so it's fair and the same each time: people who
 *  won't talk to foreigners or are in a hurry say no; anyone who's met you
 *  before, or warmed to you in this chat, or is chatty by nature, says yes. */
function numberAnswer(c: Chat): { yes: boolean; line: ApproachLine } {
  const p = c.person
  const b = bondOf(p.id)
  const { foreigners } = englishOf(p)
  const said = c.log.filter((t) => t.who === 'player').length
  const open = p.approach?.openness
  const yes = foreigners !== 'refuses' && open !== 'busy' && ((b?.met ?? 0) >= 1 || c.warmth >= 2 || (open === 'chatty' && said >= 2) || (b?.warmth ?? 0) >= 2)
  const reg = styleOf(p).register
  const casual = reg === 'casual' || reg === 'rough'
  const line = yes
    ? casual
      ? { ja: 'いいよ！LINEでいい？…はい、送っといた。', en: 'Sure! LINE OK? …There, sent you mine.' }
      : { ja: 'いいですよ。じゃあ、私の番号です。また連絡しますね。', en: 'Sure. Here’s my number. I’ll be in touch.' }
    : foreigners === 'refuses' || open === 'busy'
      ? casual
        ? { ja: 'いや、ちょっと…ごめん、急いでるんで。', en: 'Nah, um… sorry, I’m in a hurry.' }
        : { ja: 'すみません、それはちょっと…。', en: 'Sorry, that’s a bit…' }
      : casual
        ? { ja: 'えー、今日会ったばっかじゃん。また今度ね！', en: 'Eh, we only just met. Next time!' }
        : { ja: 'うーん、また今度会ったときに、ぜひ。', en: 'Hmm, next time we meet, for sure.' }
  return { yes, line }
}

/** What the player said last, as heard, with the AI's reading of it. */
interface Heard {
  ja: string
  en?: string
  tip?: string
  /** How formally you came across (live replies). */
  register?: string
  /** Free mode: which stock reply it was taken as. */
  as?: string
}

export interface Chat {
  person: LifePerson
  group: LifePerson[]
  /** Where each of the group stood when the chat started (they stay put). */
  spots: { x: number; y: number }[]
  step: Step
  line: ApproachLine
  /** How many times they've answered, to vary the lines. */
  turn: number
  log: Turn[]
  heard: Heard | null
  thinking: boolean
  error: string | null
  /** What they said when the reply failed, to say again with one tap. */
  retry?: string
  /** How this meeting is going (bonds.ts): summed tone of your turns, and
   *  what they picked up about you. */
  warmth: number
  facts: string[]
  /** A phrase they offered for you to try (live replies), with its romaji
   *  and English when the AI gave them. */
  suggest: string
  suggestHelp?: { romaji: string; en: string }
  /** The game's AI stopped answering: free ones used up, card low, or
   *  paying needs an account. They're back to scripted lines. */
  out: Out | null
  /** The player closed that note: don't show it again this chat. */
  quiet: boolean
  /** They've given a live (unscripted) reply. */
  live?: boolean
  /** You swapped numbers this chat. */
  contact?: boolean
  /** "Huh?" on their latest line (`of`, its Japanese): asked once, they
   *  say it again slowly (or more simply); twice, its English shows. */
  huh?: { of: string; n: number }
  /** An easier way to say their latest line (`of`), from a live reply. */
  easy?: { of: string; ja: string; en: string; romaji?: string; sig?: string }
  /** The player has said "Huh?" in this chat: from then on they keep it
   *  simple, say everything slowly, and the replies show romaji and English. */
  slow?: boolean
  /** Things the player could say next, from the latest live reply. */
  replies?: { ja: string; en: string; romaji: string }[]
  /** A story beat being played (story/engine.ts): which, and where in its
   *  talk you are, with the sum of your choices' tone so far. */
  story?: { arc: string; beat: string; node: string; tone: number }
  /** A beat was played to its end (it already counted as a meeting). */
  storyDone?: boolean
}

const lineFor = (p: LifePerson, step: Step, turn: number): ApproachLine => {
  if (step === 'again' || step === 'live' || step === 'number') return NOT_CAUGHT[turn % NOT_CAUGHT.length]
  if (step === 'english') {
    const { english, foreigners } = englishOf(p)
    const bank = ENGLISH_LINES[englishAnswer(english, foreigners)]
    return bank[turn % bank.length]
  }
  const bank = p.approach?.lines[step] ?? []
  return bank[turn % Math.max(1, bank.length)] ?? { ja: 'こんにちは。', en: 'Hello.' }
}

/** How you came across, as a little tag by what you said. */
const REGISTER_TAG: Record<string, string> = { keigo: '敬語 keigo', polite: 'です・ます polite', casual: 'タメ口 casual', rough: '乱暴 rough' }

const AS: Record<string, string> = {
  recommend: 'asking for a recommendation',
  directions: 'asking the way',
  topic: 'asking how they are',
  bye: 'saying goodbye',
  greet: 'saying hello',
  english: 'asking if they speak English',
}

/** Starts talking to whoever is near (Space, or the bubble over their head). */
export function startChat(near: Approachable | null) {
  if (!near || useChat.getState().chat) return
  talkHintSeen()
  const turn = Math.floor(Math.random() * 3)
  // Someone who knows you says so.
  // Someone in a story, at their beat: the beat's talk instead.
  const arc = arcOf(near.person.id)
  const beat = arc && liveBeat(arc)
  if (arc && beat) {
    const node = typeof beat.start === 'string' ? beat.start : beat.start(storyCtx(arc))
    const say = beat.nodes[node].say
    setChat({ person: near.person, group: near.group, spots: near.spots(), step: 'greet', line: say, turn, log: [{ who: 'npc', ja: say.ja }], heard: null, thinking: false, error: null, warmth: 0, facts: [], suggest: '', out: null, quiet: false, story: { arc: arc.id, beat: beat.id, node, tone: 0 } })
    return
  }
  const line = againLine(near.person, turn) ?? lineFor(near.person, 'greet', turn)
  setChat({ person: near.person, group: near.group, spots: near.spots(), step: 'greet', line, turn, log: [{ who: 'npc', ja: line.ja }], heard: null, thinking: false, error: null, warmth: 0, facts: [], suggest: '', out: null, quiet: false })
}

/** The reply choices in a story beat, right now. */
function storyChoices(c: Chat) {
  const arc = c.story && ARCS.find((a) => a.id === c.story!.arc)
  const beat = arc?.beats[c.story!.beat]
  const node = beat?.nodes[c.story!.node]
  if (!arc || !beat || !node) return null
  const ctx = storyCtx(arc)
  return { arc, beat, choices: node.choices.filter((ch) => !ch.if || ch.if(ctx)) }
}

/** The player picks a reply in a story beat: on to the next line, or the
 *  beat ends and its outcome happens. */
function storyChoose(i: number) {
  const c = useChat.getState().chat
  const s = c && storyChoices(c)
  const ch = s?.choices[i]
  if (!c || !c.story || !s || !ch) return
  const { arc, beat } = s
  const log: Turn[] = [...c.log, { who: 'player', ja: ch.ja }]
  const turn = c.turn + 1
  const tone = c.story.tone + (ch.tone ?? 0)
  const next = beat.nodes[ch.to]
  if (next) {
    setChat({ ...c, line: next.say, turn, log: [...log, { who: 'npc', ja: next.say.ja }], heard: { ja: ch.ja }, story: { ...c.story, node: ch.to, tone } })
    return
  }
  const p = c.person
  finishBeat(arc, beat, ch.to, tone, { name: `${p.family}${p.name}`, nameEn: p.nameEn, job: p.occupation, age: p.age })
  const line = beat.outcomes[ch.to]?.say ?? lineFor(p, 'bye', turn)
  setChat({ ...c, line, step: 'bye', turn, log: [...log, { who: 'npc', ja: line.ja }], heard: { ja: ch.ja }, story: undefined, storyDone: true })
}

/** Leaves the conversation (Escape, goodbye).
 *  True when it counted as a meeting: the player said something. */
export function endChat() {
  const c = useChat.getState().chat
  if (!c) return false
  hush()
  setChat(null)
  if (!c.log.some((t) => t.who === 'player')) return false
  // A finished beat has already counted (finishBeat).
  if (c.storyDone) return true
  // Live replies say how you came across; a friendly scripted chat warms
  // them a little.
  meet(c.person.id, {
      warmth: c.live ? c.warmth : 1,
      facts: c.facts,
      who: { name: `${c.person.family}${c.person.name}`, nameEn: c.person.nameEn, job: c.person.occupation, age: c.person.age },
      contact: c.contact,
    })
  return true
}

/** How many times the player has said "Huh?" to their latest line. */
export const huhCount = (c: Chat) => (c.huh?.of === c.line.ja ? c.huh.n : 0)

/** What they're saying now, after any "Huh?": the line, or, said again,
 *  "I'll say it slowly" and the line (or an easier way to say it). */
export function shownLine(c: Chat, dict: Dict | null): { ja: string; en: string; romaji: string | null; again: boolean } {
  const romaji = (l: { ja: string; romaji?: string }) => l.romaji || toRomaji(l.ja, dict)
  if (!huhCount(c)) return { ...c.line, romaji: romaji(c.line), again: false }
  const pre = prefaceFor(c.person)
  const easy = c.easy?.of === c.line.ja ? c.easy : null
  const r = romaji(easy ?? c.line)
  return { ja: `${pre.ja}\n${easy?.ja ?? c.line.ja}`, en: `${pre.en} ${easy?.en || c.line.en}`, romaji: r && `${pre.romaji} ${r}`, again: true }
}

const prefaceFor = (p: LifePerson) => {
  const reg = styleOf(p).register
  return reg === 'casual' || reg === 'rough' ? HUH_PREFACE.casual : HUH_PREFACE.polite
}

/** The player didn't follow. First time: they ask "once more, please" and
 *  the person says it again slowly (more simply, when there's an easier
 *  way from the AI). Second time: the line's English shows. Called inside
 *  the tap, so phones let the voice play. */
export function huh(muted = false) {
  const c = useChat.getState().chat
  if (!c || c.thinking) return
  const n = huhCount(c)
  if (n >= 2) return
  if (n === 1) {
    setChat({ ...c, huh: { of: c.line.ja, n: 2 } })
    return
  }
  const pre = prefaceFor(c.person)
  const easy = c.easy?.of === c.line.ja ? c.easy : null
  const again = easy?.ja ?? c.line.ja
  setChat({
    ...c,
    slow: true,
    huh: { of: c.line.ja, n: 1 },
    log: [...c.log, { who: 'player', ja: HUH_ASK.ja }, { who: 'npc', ja: `${pre.ja}${again}` }],
    heard: { ja: HUH_ASK.ja, en: HUH_ASK.en },
    error: null,
  })
  if (muted) return
  const p = c.person
  // Still on that line (they haven't moved on, or left).
  const still = () => {
    const now = useChat.getState().chat
    return now?.person.id === p.id && now.line.ja === c.line.ja
  }
  void sayAsPlayer(HUH_ASK.ja).then(() => {
    if (still()) void speak(pre.ja, p, () => still() && void speak(again, p, undefined, { huh: true, slow: true, sig: easy?.sig }), { huh: true })
  })
}

/** The player's line being said, so their answer waits for it. */
let playerTalk: Promise<void> = Promise.resolve()

/** Says the player's line in their character's voice (what they picked or
 *  typed; not what they said into the mic, which they just heard). */
function sayAsPlayer(ja: string) {
  const woman = loadAvatar()?.gender === 'woman'
  const me = { id: `player:${playerId() ?? ''}`, gender: woman ? 'female' : 'male', age: 27 }
  const who = { ...me, voice: voiceFor(me) } as unknown as LifePerson
  playerTalk = new Promise<void>((done) => {
    void speak(ja, who, () => done(), { huh: true, me: true })
    // Never hold their answer up for long.
    window.setTimeout(done, 6000)
  })
  return playerTalk
}

export function Approach({
  near,
  dict,
  furigana,
  english,
  muted,
  place,
  onWord,
  onTalked,
  onAiSettings,
  onSignIn,
  onCharge,
  quiet = false,
  compact = false,
}: {
  near: Approachable | null
  dict: Dict | null
  furigana: boolean
  english: boolean
  /** Sound off: no voices either. */
  muted: boolean
  /** Where and when, for the AI: e.g. "Roppongi", "9:40 pm, light rain". */
  place: { where: string; time: string }
  onWord: (w: WordPick) => void
  /** A conversation ended in which the player said something. */
  onTalked: () => void
  /** Open the AI settings window. */
  onAiSettings: () => void
  /** Open the account window (for more free replies and card payment). */
  onSignIn: () => void
  /** Open the card window, to charge it. */
  onCharge: () => void
  /** No "Space: join" prompt: the bubble over their heads is the invite
   *  (the clean screen). Space and the bubble still start a chat. */
  quiet?: boolean
  /** Fewer controls while talking (the clean screen): no explainer, the
   *  AI button only once it's connected, three replies until you ask for
   *  more. */
  compact?: boolean
}) {
  const [more, setMore] = useState(false)
  const romajiOn = usePrefs((s) => s.reading === 'romaji')
  const chat = useChat((s) => s.chat)
  const canSwap = useBag((s) => !!s.items.phone)
  const ai = useTalkSettings((s) => s.ownKey)
  const payCard = useTalkSettings((s) => s.payByCard)
  // The game's own AI, for players without one of their own.
  const allowance = useAllowance()
  const gameOn = !ai && !!allowance?.on
  const gameLive = gameOn && (allowance!.left > 0 || payCard)
  const live = !!ai || gameLive
  const game = useMutation(gameReplyMutation)
  // Signing in only helps where accounts are switched on.
  const canSignIn = useAccount().status === 'guest'
  const [typed, setTyped] = useState('')
  const reply = useMutation(npcReplyMutation)
  // The chat boxes' top edge, so the camera frames faces above them.
  const box = useRef<HTMLDivElement>(null)
  useEffect(() => {
    const el = box.current
    if (!el || !chat) return
    const measure = () => {
      const r = el.getBoundingClientRect()
      chatView.uiTop = Math.min(1, Math.max(0, r.top / Math.max(1, window.innerHeight)))
      chatView.uiLeft = r.left / Math.max(1, window.innerWidth)
      chatView.uiRight = r.right / Math.max(1, window.innerWidth)
    }
    measure()
    const ro = new ResizeObserver(measure)
    ro.observe(el)
    // It also moves without changing size (docked to the other side).
    const timer = window.setInterval(measure, 300)
    window.addEventListener('resize', measure)
    return () => {
      ro.disconnect()
      window.clearInterval(timer)
      window.removeEventListener('resize', measure)
      chatView.uiTop = 1
      chatView.uiLeft = 0
      chatView.uiRight = 1
    }
  }, [!!chat]) // eslint-disable-line react-hooks/exhaustive-deps

  const start = () => startChat(near)
  const end = () => {
    // A conversation happened (App asks guests to save after each one).
    if (endChat()) onTalked()
  }

  /** The player says something: out loud, typed, or a stock reply. */
  const say = async (ja: string, stock?: Step, spoken = false) => {
    const c = useChat.getState().chat
    if (!c || c.thinking || !ja.trim()) return
    if (!spoken && !muted) void sayAsPlayer(ja)
    const log: Turn[] = [...c.log, { who: 'player', ja }]
    const turn = c.turn + 1
    // Swapping numbers is the game's call, not the AI's (numberAnswer).
    if (stock === 'number') {
      const { yes, line } = numberAnswer(c)
      setChat({ ...c, step: 'number', line, turn, log: [...log, { who: 'npc', ja: line.ja }], heard: { ja }, thinking: false, error: null, suggest: '', contact: c.contact || yes })
      return
    }
    // Scripted: the nearest stock reply gets their line for it.
    const scripted = (now: Chat, out: Out | null = now.out): Chat => {
      const intent = stock ?? matchIntent(ja)
      const step: Step = intent ?? 'again'
      const line = lineFor(now.person, step, turn)
      return { ...now, step, line, turn, log: [...log, { who: 'npc', ja: line.ja }], heard: { ja, as: stock ? undefined : intent ? AS[intent] : undefined }, thinking: false, error: null, suggest: '', replies: undefined, out }
    }
    if (ai || gameLive) {
      setChat({ ...c, log, heard: { ja }, thinking: true, error: null })
      try {
        // In a story beat, the AI steers it and says which ending it reached.
        const beat = c.story && storyChoices(c)
        // Said in their own words: the ideas move along the beat anyway, so
        // they don't sit on the opening lines.
        if (beat && c.story && !beat.choices.some((ch) => ch.ja === ja)) {
          const on = beat.choices.find((ch) => beat.beat.nodes[ch.to])
          if (on) setChat((now) => (now?.story ? { ...now, story: { ...now.story, node: on.to } } : now))
        }
        const ctx = { place: place.where, time: place.time, story: beat ? storyBrief(beat.arc, beat.beat) : undefined, simple: c.slow }
        const r = ai
          ? await reply.mutateAsync({ ai, person: c.person, group: c.group, turns: log, ctx })
          : await game.mutateAsync({ person: c.person, group: c.group, turns: log, ctx, pay: payCard })
        // The ending is the game's to check: only one of the beat's own.
        const ended = beat && r.ending && beat.beat.outcomes[r.ending] ? r.ending : null
        if (beat && ended) {
          const p = c.person
          const tone = (useChat.getState().chat?.story?.tone ?? 0) + TONE[r.tone]
          finishBeat(beat.arc, beat.beat, ended, tone, { name: `${p.family}${p.name}`, nameEn: p.nameEn, job: p.occupation, age: p.age })
        }
        setChat((now) =>
          now && now.person.id === c.person.id
            ? {
                ...now,
                ...(beat && now.story && { story: ended ? undefined : { ...now.story, tone: now.story.tone + TONE[r.tone] }, storyDone: now.storyDone || !!ended }),
                step: r.end || ended ? 'bye' : 'live',
                line: { ja: r.ja, en: r.en, romaji: r.romaji || undefined },
                turn,
                log: [...log, { who: 'npc', ja: r.ja }],
                heard: { ja, en: r.heardEn, tip: r.tip, register: r.heardRegister || undefined },
                thinking: false,
                warmth: now.warmth + TONE[r.tone],
                facts: [...now.facts, ...r.facts],
                suggest: r.suggest,
                suggestHelp: r.suggest ? { romaji: r.suggestRomaji, en: r.suggestEn } : undefined,
                replies: r.replies.length ? r.replies : undefined,
                easy: r.easy ? { of: r.ja, ja: r.easy, en: r.easyEn, romaji: r.easyRomaji || undefined, sig: r.easySig } : undefined,
                out: null,
                live: true,
              }
            : now,
        )
      } catch (e) {
        // The game's AI has stopped for now: they answer from the script,
        // and the box says why and what the player can do.
        if (e instanceof GameAiError && e.out) {
          const out = e.out
          setChat((now) => (now && now.person.id === c.person.id ? scripted(now, out) : now))
          return
        }
        const msg = e instanceof Error ? e.message : String(e)
        // No answer, so the line wasn't said: take it back out of the talk.
        // Left in, the screen showed it under their previous answer (as if
        // that answered it), and the next reply answered it instead of the
        // newest line: the talk ran one step behind.
        setChat((now) => (now && now.person.id === c.person.id ? { ...now, log: c.log, heard: c.heard, thinking: false, error: msg, retry: ja } : now))
      }
      return
    }
    setChat(scripted(c))
  }

  const mic = useListen((text) => void say(text, undefined, true))
  /** The mic button: press and hold to speak, let go to say it. */
  const holdToTalk = {
    onPointerDown: (e: React.PointerEvent<HTMLButtonElement>) => {
      if (e.button !== 0) return
      // Keep the pointer, so letting go anywhere ends the turn.
      e.currentTarget.setPointerCapture(e.pointerId)
      hush()
      mic.start()
    },
    onPointerUp: () => mic.stop(),
    onPointerCancel: () => mic.stop(),
    onContextMenu: (e: React.MouseEvent) => e.preventDefault(),
    onKeyDown: (e: React.KeyboardEvent) => {
      // Enter on the focused button: toggle, for keyboards without Space.
      if (e.key !== 'Enter' || e.repeat) return
      e.preventDefault()
      if (mic.listening) mic.stop()
      else {
        hush()
        mic.start()
      }
    },
  }

  /** With live replies, a story choice is just something to say: the AI
   *  answers it, and the choices move on to ideas for the next turn. */
  const sayChoice = async (i: number) => {
    const c = useChat.getState().chat
    const s = c && storyChoices(c)
    const ch = s?.choices[i]
    if (!c?.story || !s || !ch) return
    if (s.beat.nodes[ch.to]) setChat({ ...c, story: { ...c.story, node: ch.to } })
    await say(ch.ja)
  }

  // Space to join; in a chat, hold Space (or V) to speak and let go to say
  // it; hold it again for another turn. Escape to leave.
  useEffect(() => {
    const talkKey = (e: KeyboardEvent) => e.code === 'Space' || e.code === 'KeyV' 
    const typing = (e: KeyboardEvent) => e.target instanceof HTMLInputElement || e.target instanceof HTMLTextAreaElement
    const onKey = (e: KeyboardEvent) => {
      if (typing(e)) return
      if (!chat && near && e.code === 'Space' && !e.repeat) {
        e.preventDefault()
        start()
      } else if (chat && (e.key === 'Escape' || (chat.step === 'bye' && (e.code === 'Space' || e.key === 'Enter')))) {
        e.preventDefault()
        end()
      } else if (chat && e.key === '?' && !e.repeat) {
        e.preventDefault()
        huh(muted)
      } else if (chat && chat.step !== 'bye' && talkKey(e) && mic.supported) {
        // Before the reply list sees it (Space there picks a reply).
        e.preventDefault()
        e.stopPropagation()
        if (e.repeat || chat.thinking) return
        hush()
        mic.start()
      }
    }
    const onUp = (e: KeyboardEvent) => {
      if (chat && talkKey(e) && !typing(e)) mic.stop()
    }
    // Capture: ahead of the focused reply list.
    window.addEventListener('keydown', onKey, true)
    window.addEventListener('keyup', onUp, true)
    return () => {
      window.removeEventListener('keydown', onKey, true)
      window.removeEventListener('keyup', onUp, true)
    }
  })

  // While talking: they stand still facing you, you stand still, and the
  // one answering gestures.
  useEffect(() => {
    if (!chat) return
    const ids = chat.group.map((p) => p.id)
    const from = Date.now()
    for (const id of ids) lifeLive.paused.add(id)
    inputLock.on = true
    // The camera comes down over your shoulder (Player.tsx).
    chatView.people = chat.spots
    chatView.speaker = Math.max(0, chat.group.indexOf(chat.person))
    chatView.on = true
    return () => {
      chatView.on = false
      // They walk on from where they stopped, not from where their day
      // says they'd be by now.
      for (const id of ids) {
        lifeLive.paused.delete(id)
        holdUp(id, (Date.now() - from) / 1000)
      }
      inputLock.on = false
      if (lifeLive.speaking?.outing === 'player') lifeLive.speaking = null
    }
  }, [chat?.person.id]) // eslint-disable-line react-hooks/exhaustive-deps
  useEffect(() => {
    if (chat) lifeLive.speaking = { outing: 'player', person: chat.person.id }
  }, [chat])
  // Their face follows what they say (modeled people, people3d/); a
  // puzzled look while they think about what you said.
  useEffect(() => {
    if (!chat) {
      chatFace.id = ''
      return
    }
    chatFace.id = chat.person.id
    chatFace.expression = chat.thinking ? 'thinking' : expressionFor(chat.line.ja, chat.line.en)
  }, [chat])

  // They say each line out loud, after the player's own line; slowly once
  // the player has said "Huh?".
  const said = chat && !chat.thinking ? chat.line.ja : null
  useEffect(() => {
    const c = useChat.getState().chat
    if (!said || muted || !c) return
    let off = false
    void playerTalk.then(() => {
      const now = useChat.getState().chat
      if (!off && now?.line.ja === said) void speak(said, now.person, undefined, now.slow ? { huh: true, slow: true } : {})
    })
    return () => {
      off = true
    }
  }, [said, muted])
  useEffect(() => hush, [])

  if (!chat) {
    if (!near || quiet) return null
    const p = near.person
    const group = near.group.length > 1
    const level = levelOf(bondOf(p.id))
    return (
      <button
        type="button"
        onClick={start}
        className="corner pointer-events-auto flex items-center gap-3 bg-ink/90 px-4 py-2 text-left text-paper frame drop-hard-sm"
      >
        <Kbd className="text-[0.8em]">Space</Kbd>
        <span className="flex flex-col leading-tight">
          <span className="text-[1.05em]">{group ? '会話に入る' : '話しかける'}</span>
          <span className="text-[0.8em] text-paper-dim">
            {group ? `Join the conversation · ${near.group.map((g) => g.name).join('、')}` : `Talk to ${p.family}${p.name} · ${p.age}, ${p.occupation}`}
          </span>
          {level > 0 && (
            <span className="text-[0.8em] text-kin">
              {LEVEL_NAME[level].ja} · {group ? `${p.name}: ` : ''}
              {LEVEL_NAME[level].en}, met {bondOf(p.id)!.met}× · {ENGLISH_BADGE[englishOf(p).english]}
            </span>
          )}
        </span>
      </button>
    )
  }

  const p = chat.person
  const bye = chat.step === 'bye'
  // With a phone, ask to swap numbers (until you have, or they've said no).
  const replies = canSwap && !chat.contact && !bondOf(chat.person.id)?.contact && !chat.log.some((t) => t.who === 'player' && t.ja === NUMBER_ASK.ja) ? [...REPLIES, NUMBER_ASK] : REPLIES
  const choose = (i: number) => void say(replies[i].ja, replies[i].step)
  const send = () => {
    const t = typed.trim()
    if (!t) return
    setTyped('')
    void say(t)
  }
  const h = chat.heard
  // Compact: ask for a tip, ask how they are, or say goodbye; "more" for the rest.
  const story = chat.story ? storyChoices(chat) : null
  // Live replies come with a few fitting things to say (plus swapping
  // numbers, when that's on offer); scripted chats use the stock list.
  const fitting: { ja: string; en: string; romaji?: string }[] | null = live && chat.replies?.length ? [...chat.replies, ...(replies.length > REPLIES.length ? [NUMBER_ASK] : [])] : null
  const shown = compact && !more ? [0, 2, 4, ...(replies.length > REPLIES.length ? [REPLIES.length] : [])] : replies.map((_, i) => i)
  // Already used up when the chat starts: say so up front.
  const out = chat.out ?? (gameOn && !gameLive && !chat.quiet ? 'free-used' : null)
  // "Huh?": said again (with furigana), then its English.
  const asked = huhCount(chat)
  const now = shownLine(chat, dict)
  // Romaji under what they say, and on the replies, for players who can't
  // read kana yet (the reading switch, F).
  const helped = romajiOn || !!chat.slow
  const hint = (r: { ja: string; en: string; romaji?: string }) => [helped && (r.romaji || toRomaji(r.ja, dict)), (english || chat.slow) && r.en].filter(Boolean).join(' · ') || undefined
  const tryRomaji = chat.suggest ? chat.suggestHelp?.romaji || toRomaji(chat.suggest, dict) : null
  const huhButton = !chat.thinking && asked < (english ? 1 : 2) && (
    <HuhButton asked={asked} compact={compact} onClick={() => huh(muted)} />
  )
  return (
    <div ref={box} className="pointer-events-auto flex w-full flex-col gap-2">
      {/* What you said, as the game heard it. */}
      {(h || mic.listening) && (
        <div className="corner-sm self-end max-w-[90%] bg-paper px-3 py-1.5 text-ink drop-hard-sm [&_rt]:text-ink/60">
          <div className="flex items-baseline gap-2">
            <span className="shrink-0 font-pixel text-[0.75em] text-shu">{mic.listening ? '🎤 …' : 'あなた'}</span>
            {!mic.listening && h?.register && <span className="shrink-0 rounded-full border border-ink/30 px-1.5 text-[0.7em] text-ink/70">{REGISTER_TAG[h.register]}</span>}
            <span className="text-[1.1em] leading-[1.8]">
              {mic.listening ? (
                mic.interim || <span className="text-ink/50">聞いています… Listening</span>
              ) : (
                <Furigana text={jaSegments(h!.ja, dict)} furigana={furigana} onWord={pickWord(onWord)} />
              )}
            </span>
          </div>
          {!mic.listening && h?.en && english && <p className="text-[0.85em] text-ink/70">“{h.en}”</p>}
          {!mic.listening && h?.as && <p className="text-[0.8em] text-ink/60">Heard as {h.as}.</p>}
          {!mic.listening && h?.tip && <p className="mt-0.5 border-l-4 border-kin pl-2 text-[0.85em] text-ink/80">💡 {h.tip}</p>}
        </div>
      )}
      {compact ? (
        <Subtitle
          speaker={`${p.family}${p.name}`}
          speakerIndex={1}
          text={chat.thinking ? '……' : jaSegments(now.ja, dict)}
          english={chat.thinking ? undefined : now.en}
          showEnglish={english || asked >= 2}
          furigana={(furigana || asked > 0 || !!chat.slow) && !romajiOn}
          romaji={romajiOn && !chat.thinking ? now.romaji : null}
          onWord={pickWord(onWord)}
        >
          {huhButton}
          {bye && (
            <button type="button" onClick={end} className="mt-2 rounded-full bg-black/30 px-4 py-1 text-[0.85em] text-white/80 backdrop-blur-sm hover:bg-black/50 hover:text-white">
              またね · Walk on ▸
            </button>
          )}
        </Subtitle>
      ) : (
        <DialogueBox
          className="w-full"
          mode="talk"
          speaker={`${p.family}${p.name}`}
          speakerIndex={1}
          text={chat.thinking ? '……' : jaSegments(now.ja, dict)}
          english={chat.thinking ? undefined : now.en}
          showEnglish={english || asked >= 2}
          furigana={furigana || asked > 0}
          typeSpeed={chat.thinking ? 6 : 28}
          more={bye}
          onNext={bye ? end : undefined}
          onWord={pickWord(onWord)}
        />
      )}
      {!compact && huhButton}
      {chat.suggest && !bye && !chat.thinking && (
        <button
          type="button"
          onClick={() => void say(chat.suggest)}
          className={cn('self-start px-3 py-1.5 text-left', compact ? 'mx-auto rounded-full bg-black/35 text-white/90 backdrop-blur-sm hover:bg-black/50' : 'corner-sm bg-kin text-sumi drop-hard-sm')}
          title="Say this"
        >
          <span className="font-pixel text-[0.75em]">Try saying</span>{' '}
          <span className="text-[1.05em]">
            <Furigana text={jaSegments(chat.suggest, dict)} furigana={furigana} />
          </span>
          {/* How to say it and what it means, for players who can't read it yet. */}
          {(tryRomaji || chat.suggestHelp?.en) && (
            <span className="block text-[0.8em] leading-snug opacity-80">
              {tryRomaji && <i>{tryRomaji}</i>}
              {tryRomaji && chat.suggestHelp?.en && ' · '}
              {chat.suggestHelp?.en}
            </span>
          )}
        </button>
      )}
      {chat.error &&
        (chat.retry && !chat.thinking ? (
          <button type="button" onClick={() => void say(chat.retry!)} className="corner-sm bg-shu px-3 py-1.5 text-left text-sm text-white" title="Say it again">
            {chat.error} <span className="font-bold underline">Say 「{chat.retry}」 again</span>
          </button>
        ) : (
          <div className="corner-sm bg-shu px-3 py-1.5 text-sm text-white">{chat.error}</div>
        ))}
      {out && !bye && !ai && allowance && (
        <OutOfFree
          out={out}
          signedIn={allowance.signedIn}
          canSignIn={canSignIn}
          paused={allowance.paused}
          held={allowance.held ?? null}
          price={allowance.yen}
          balance={allowance.balance}
          onPay={() => {
            useTalkSettings.getState().setPayByCard(true)
            setChat((now) => (now ? { ...now, out: null, quiet: true } : now))
          }}
          onSignIn={onSignIn}
          onCharge={onCharge}
          onOwnAi={onAiSettings}
          onDismiss={() => setChat((now) => (now ? { ...now, out: null, quiet: true } : now))}
        />
      )}
      {mic.error && !mic.listening && <div className="corner-sm bg-ink-3 px-3 py-1.5 text-sm text-paper">🎤 {mic.error}</div>}
      {!bye && (
        <div className={cn('flex flex-col gap-2 p-2', compact ? 'mx-auto w-[min(30rem,100%)] rounded-2xl bg-black/30 backdrop-blur-sm' : 'corner bg-ink/95 frame')}>
          <div className="flex items-center gap-2">
            {mic.supported &&
              (compact ? (
                <button
                  type="button"
                  aria-pressed={mic.listening}
                  disabled={chat.thinking}
                  {...holdToTalk}
                  title="Hold to speak Japanese, let go to say it (or hold Space)"
                  aria-label="Hold to speak Japanese"
                  className={cn(
                    'grid size-9 shrink-0 touch-none place-items-center rounded-full text-[1em] transition-colors select-none disabled:opacity-40',
                    mic.listening ? 'animate-pulse bg-shu/80 text-white' : 'bg-white/10 text-white/80 hover:bg-white/20 hover:text-white',
                  )}
                >
                  🎤
                </button>
              ) : (
                <Button
                  size="md"
                  variant={mic.listening ? 'primary' : 'gold'}
                  aria-pressed={mic.listening}
                  disabled={chat.thinking}
                  {...holdToTalk}
                  className="touch-none select-none"
                  title="Hold to speak Japanese, let go to say it (or hold Space)"
                >
                  🎤 <span className="hidden sm:inline">{mic.listening ? '話し中… let go to say it' : '押して話す'}</span>
                  {!mic.listening && <Kbd className="hidden text-[0.7em] sm:inline-flex">Space</Kbd>}
                </Button>
              ))}
            <input
              className={cn(
                'h-10 min-w-0 flex-1 px-3 outline-none',
                compact
                  ? 'rounded-full bg-white/8 text-white placeholder:text-white/45 focus:bg-white/12'
                  : 'corner-sm bg-ink-3 text-paper placeholder:text-paper-dim/70 focus:shadow-[inset_0_0_0_2px_var(--color-kin)]',
              )}
              value={typed}
              lang="ja"
              placeholder={mic.supported ? 'または日本語で入力… or type' : '日本語で入力… type in Japanese'}
              disabled={chat.thinking}
              onChange={(e) => setTyped(e.target.value)}
              onKeyDown={(e) => {
                // Not while the IME is still choosing kanji.
                if (e.key === 'Enter' && !e.nativeEvent.isComposing) send()
                if (e.key === 'Escape') (e.target as HTMLInputElement).blur()
                e.stopPropagation()
              }}
            />
            {(!compact || ai) && <button
              type="button"
              onClick={onAiSettings}
              className={cn('h-10 shrink-0 px-2 text-[0.75em] leading-tight', compact ? 'rounded-full bg-white/8 text-white/70 hover:text-white' : cn('corner-sm', ai ? 'bg-matcha text-sumi' : 'bg-ink-3 text-paper-dim hover:text-paper'))}
              title={ai ? 'Talking through your own key. Click for settings.' : 'Use your own key, or change how you pay for conversations.'}
            >
              🔑 Own key
            </button>}
          </div>
          {!live && !out && !compact && chat.log.length <= 3 && (
            <p className="px-1 text-[0.75em] text-paper-dim">
              Say or type anything. For now they understand the questions below; with your own key they answer whatever you say.
            </p>
          )}
          {story && live && <p className="px-1 text-[0.75em] text-paper-dim">Ideas: pick one, or say anything.</p>}
          {story ? (
            <ChoiceList
              key={`story:${chat.story!.node}:${chat.turn}`}
              autoFocus={!typed}
              numbered
              subtle={compact}
              items={story.choices.map((r) => ({ label: r.ja, hint: hint(r), disabled: chat.thinking }))}
              onChoose={(i) => (live ? void sayChoice(i) : storyChoose(i))}
            />
          ) : fitting ? (
            // Live: a few things to say that fit what they just said.
            <ChoiceList
              key={`fit:${chat.turn}`}
              autoFocus={!typed}
              numbered
              subtle={compact}
              items={fitting.map((r) => ({ label: r.ja, hint: hint(r), disabled: chat.thinking }))}
              onChoose={(i) => void say(fitting[i].ja, 'step' in fitting[i] ? (fitting[i] as typeof NUMBER_ASK).step : undefined)}
            />
          ) : (
            <ChoiceList
              key={`${chat.step}:${chat.turn}`}
              autoFocus={!typed}
              numbered
              subtle={compact}
              items={shown.map((i) => replies[i]).map((r) => ({ label: r.ja, hint: hint(r), disabled: chat.thinking }))}
              onChoose={(i) => choose(shown[i])}
            />
          )}
          {compact && !more && !story && !fitting && (
            <button type="button" onClick={() => setMore(true)} className="self-start px-2 text-[0.8em] text-white/50 hover:text-white">
              もっと · more replies
            </button>
          )}
        </div>
      )}
    </div>
  )
}

/** "Huh?" under their line: small, so it's there when you need it and easy
 *  to ignore when you don't. Asked once already, it offers the English. */
function HuhButton({ asked, compact, onClick }: { asked: number; compact: boolean; onClick: () => void }) {
  return (
    <button
      type="button"
      onClick={onClick}
      title={asked ? 'Still lost? Show the English (?)' : 'Didn’t catch that? Ask them to say it again, slowly (?)'}
      className={cn(
        'mt-1.5 inline-flex items-baseline gap-1.5 rounded-full px-3 py-0.5 text-[0.85em] transition-colors',
        compact ? 'bg-black/25 text-white/70 backdrop-blur-sm hover:bg-black/45 hover:text-white' : 'corner-sm self-start bg-ink/80 text-paper-dim hover:text-paper',
      )}
    >
      {asked ? (
        <>
          <span lang="ja">英語で？</span>
          <span className="text-[0.85em] opacity-75">English</span>
        </>
      ) : (
        <>
          <span lang="ja">え？</span>
          <span className="text-[0.85em] opacity-75">Huh?</span>
        </>
      )}
    </button>
  )
}

/** Why free replies are held back (worker/abuse.ts), in the player's words. */
const HELD: Record<NonNullable<AiAllowance['held']>, { ja: string; en: string }> = {
  email: { ja: 'いつものメールアドレスでどうぞ', en: 'Free conversations need an account with your usual email address, not a throwaway one.' },
  network: { ja: '今週の無料分は終わりました', en: 'Accounts on this network have had their free conversations this week.' },
  busy: { ja: 'ただいま混み合っています', en: 'Lots of people are talking right now; free conversations are back within the hour.' },
  blocked: { ja: '明日までお休みです', en: 'Conversations are off from this network until tomorrow.' },
}

/** Shown when the game's AI stops answering mid-chat: what happened, and
 *  the ways to keep going (pay from the card, sign in, own AI). */
function OutOfFree({
  out,
  signedIn,
  canSignIn,
  paused,
  held,
  price,
  balance,
  onPay,
  onSignIn,
  onCharge,
  onOwnAi,
  onDismiss,
}: {
  out: Out
  signedIn: boolean
  canSignIn: boolean
  paused: boolean
  held: AiAllowance['held']
  price: number
  balance: number | null
  onPay: () => void
  onSignIn: () => void
  onCharge: () => void
  onOwnAi: () => void
  onDismiss: () => void
}) {
  const low = out === 'low' || (balance ?? 0) < price
  const title =
    out === 'low'
      ? { ja: 'カードの残高が足りません', en: `Your card is low. A reply costs ${yen(price)}.` }
      : paused
        ? { ja: '無料の会話は明日まで休み', en: 'Free conversations are paused until tomorrow.' }
        : held
          ? HELD[held]
          : { ja: '無料の会話はここまで', en: 'That’s all your free conversations.' }
  return (
    <div className="corner-sm flex flex-col gap-2 bg-paper px-3 py-2 text-ink drop-hard-sm">
      <div className="flex items-start justify-between gap-2">
        <div>
          <p className="text-[1.05em]">{title.ja}</p>
          <p className="text-[0.85em] text-ink/70">
            {title.en} {paused && out !== 'low' ? 'Until midnight Tokyo time t' : 'For now t'}hey answer the questions below. To keep talking freely:
          </p>
        </div>
        <button type="button" onClick={onDismiss} className="shrink-0 px-1 text-ink/50 hover:text-ink" aria-label="Close" title="Keep to the questions below">
          ✕
        </button>
      </div>
      <div className="flex flex-wrap gap-2">
        {!signedIn ? (
          canSignIn && (
            <Button size="sm" variant="gold" onClick={onSignIn}>
              Create an account to keep talking
            </Button>
          )
        ) : low ? (
          <Button size="sm" variant="gold" onClick={onCharge}>
            🐸 Charge card{balance !== null ? ` (${yen(balance)})` : ''}
          </Button>
        ) : (
          <Button size="sm" variant="gold" onClick={onPay}>
            🐸 Pay {yen(price)} a reply from card ({yen(balance ?? 0)})
          </Button>
        )}
        <Button size="sm" variant="secondary" onClick={onOwnAi}>
          🔑 Use your own key
        </Button>
      </div>
    </div>
  )
}
