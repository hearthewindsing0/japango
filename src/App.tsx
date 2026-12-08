import { PerformanceMonitor, SoftShadows } from '@react-three/drei'
import { QUALITY } from './game/quality'
import { Canvas } from '@react-three/fiber'
import * as THREE from 'three'
import { useEffect, useMemo, useRef, useState } from 'react'
import { AREA_ID } from './game/area'
import { hoursToday, isOpen, tokyoWeekMinute } from './game/hours'
import { autopilot, chatView, input, turnView, view } from './game/input'
import { LabelLayerSync, Labels } from './game/Labels'
import { discoveryNear, gameMap, nearestPoi, poisNear, slopeNear, streetNear, type GameMap } from './game/map'
import { Discoveries } from './game/Discoveries'
import { useAmbience, useSoundCredits } from './game/ambience'
import { ControlsHelp, DPad, FadeTip, PullTab, PlaceTitle, DiscoveryCard, Hotbar, Panel, PanelTitle, PlaceCard, SignCard, Toaster, UiRoot, Window, cn, toast } from './ui'
import { JaText, WordPopup, jaSegments, pickWord, type WordPick } from './game/JaText'
import { Minimap } from './game/Minimap'
import { isHoliday } from './game/people-flow'
import { useHudScale } from './game/hud'
import { LENS, Player } from './game/Player'
import { Toy } from './game/Toy'
import { World, type Focus } from './game/World'
import { loadAround, useTileStream } from './game/stream'
import { discover, syncProgress, useProgress } from './game/progress'
import type { Dict } from './game/dict'
import { useQuery } from '@tanstack/react-query'
import { dictQuery, lifeQuery, manifestQuery, talkQuery, weatherQuery } from './query/queries'
import { syncBonds } from './game/bonds'
import { Underground, type Station } from './game/station'
import { Stations, boardRows, liveNote } from './game/Stations'
import { useLiveTrains, useTimetable, type Timetable } from './game/trains'
import { useRiders } from './game/riders'
import { buildInteriors, type InteriorPlace } from './game/interior'
import { donkiDoor } from './game/landmarks/DonQuijote'
import { nactDoor } from './game/landmarks/Nact'
import { starbucksDoor } from './game/landmarks/Midtown'
import { Interiors, type Glass } from './game/Interiors'
import { BarMenu } from './game/BarMenu'
import { HumanCheck } from './game/HumanCheck'
import { CardPanel, TapReader } from './game/CardWindow'
import { chargeReturn, finishCharge, loadCard, tapGate, useCard } from './game/card'
import { STARTER_YEN, yen } from './game/shop'
import { ORDER_SPOT, toLocal } from './game/interiors/antnbee'
import { Talkers } from './game/Talkers'
import { LifePeople } from './game/LifePeople'
import { streetLive, useApproachable, useLifeTalk } from './game/life'
import { Approach, startChat } from './game/Approach'
import { ApproachMarker } from './game/ApproachMarker'
import { VOICES, credit } from './game/voices'
import { AiSettingsPanel } from './game/AiSettings'
import { AccountPanel, type SaveReason } from './game/AccountWindow'
import { accountState, knownAccounts, markAsked, refresh as refreshAccount, resumeAccount, saveAvatarEverywhere, shouldAsk, shouldAskAfterTalk, useAccount } from './game/account'
import { finishSignIn } from './game/ai'
import { useTalkSettings } from './state/talk'
import { TalkCaption } from './game/TalkCaption'
import { useCleanUi, useStill } from './game/clean'
import { Compass } from './game/Compass'
import { PhoneMenu } from './game/PhoneMenu'
import { PeoplePanel } from './game/PeopleWindow'
import { PHONE_SHOP, PhoneShopPanel } from './game/PhoneShop'
import { unreadTotal, usePhone } from './state/phone'
import { Thumbstick } from './game/Thumbstick'
import { talkLive, useTalk, type Talk } from './game/talk'
import { DEFAULT_AVATAR, loadAvatar, useAvatar, type Avatar } from './game/avatar'
import { useChat } from './state/chat'
import { setEnglish, setHelp, setMuted, usePrefs, wordHintSeen } from './state/prefs'
import { Creator } from './onboarding/Creator'
import { Title } from './onboarding/Title'
import { TitleCamera } from './onboarding/TitleCamera'
import { arrivalPath } from './onboarding/arrival'
import { WEATHER_WORDS, japaneseTime, skyState, tokyoClock, tokyoTimeToday, weatherKind, type Weather, type WeatherKind } from './game/sky'

const MIN_DIST = 10
const MAX_DIST = 160
/** Camera distance (for tiles and fog) while the title circles the city. */
const TITLE_DIST = 90

/** How an account on this device signs in, for the title. */
const VIA = { google: 'Google', apple: 'Apple', email: 'email link', passkey: 'passkey' } as const

/** Onboarding, then the game: the title over the turning city, the
 *  character creator, walking up out of the station, then playing. */
type Phase = 'title' | 'create' | 'arrive' | 'play'

export default function App() {
  const [map, setMap] = useState<GameMap | null>(null)
  // Device pixel ratio range for the 3D view (lowered on phones, and when
  // the frame rate drops).
  const [dpr, setDpr] = useState<number | [number, number]>([1, QUALITY.maxDpr])
  const [tileError, setError] = useState<string | null>(null)
  const [pos, setPos] = useState<{ x: number; y: number } | null>(null)
  // Down in a station (off the street).
  const [under, setUnder] = useState(false)
  // ?dist=m sets the camera distance (handy for screenshots).
  const [playDistance, setDistance] = useState(() => {
    const d = Number(new URLSearchParams(location.search).get('dist'))
    return d >= MIN_DIST && d <= MAX_DIST ? d : 32
  })
  // The player's character, made in the creator and kept in this browser.
  const avatar = useAvatar((s) => s.avatar)
  // ?play (or ?at=) skips the title, for testing and screenshots; with no
  // saved character the default one plays.
  const [phase, setPhase] = useState<Phase>(() => {
    const q = new URLSearchParams(location.search)
    // Back from paying for an IC card charge: straight back into play.
    return q.has('play') || q.has('at') || (chargeReturn() != null && loadAvatar()) ? 'play' : 'title'
  })
  const phaseRef = useRef(phase)
  phaseRef.current = phase
  const onboarding = phase === 'title' || phase === 'create'
  // Closer in for the walk up out of the station.
  const distance = phase === 'title' ? TITLE_DIST : phase === 'arrive' ? Math.min(playDistance, 22) : playDistance
  const focus = useRef<Focus>({ x: 0, y: 0 })
  // In development, expose where you are for testing (screenshots, scripts).
  if (import.meta.env.DEV) (window as unknown as { __focus: typeof focus }).__focus = focus
  // For poking at the player from the console while developing.
  if (import.meta.env.DEV) Object.assign(((window as unknown as { japango: object }).japango ??= {}), { focus, chatView, streetLive })
  const [bigMap, setBigMap] = useState(false)
  const labelLayer = useRef<HTMLDivElement>(null)

  // Places found (progress.ts).
  const found = useProgress((s) => s.found)
  // The account (account.ts): who's signed in, and after a sign-in, this
  // guest saved into it. Then the account's player and character come in
  // (state/player.ts, avatar.ts), and what's kept per player follows.
  const account = useAccount()
  const [accountOpen, setAccountOpen] = useState(false)
  const [saveReason, setSaveReason] = useState<SaveReason>(null)
  // At start: who's signed in, and what this player has saved elsewhere
  // (found places, who they've met). Signing in syncs them again.
  useEffect(() => {
    void refreshAccount()
    void syncProgress()
    void syncBonds()
  }, [])
  /** A new player who's just walked up into the city is asked, once, to
   *  save to an account (after the welcome has sunk in). */
  const askAfterArriving = () =>
    setTimeout(() => {
      if (!shouldAsk('arrived')) return
      markAsked('arrived')
      setSaveReason('arrived')
      setAccountOpen(true)
    }, 4000)
  /** And after every conversation, until they have an account (a moment
   *  after it ends, once the camera has swung back). */
  const askTimer = useRef<ReturnType<typeof setTimeout>>(undefined)
  const askAfterTalking = () => {
    clearTimeout(askTimer.current)
    askTimer.current = setTimeout(() => {
      if (!shouldAskAfterTalk()) return
      setSaveReason('talked')
      setAccountOpen(true)
    }, 1200)
  }
  /** Charging the card needs an account: a guest signs in first. */
  const askSaveBeforeCharge = () => {
    if (accountState().status !== 'guest') return false
    setCardOpen(false)
    setSaveReason('topup')
    setAccountOpen(true)
    return true
  }
  // The KAERU IC card window.
  const [cardOpen, setCardOpen] = useState(false)
  const [peopleOpen, setPeopleOpen] = useState(false)
  // The phone shop's counter (buying a Japanese phone).
  const [shopOpen, setShopOpen] = useState(false)
  const shopRef = useRef(false)
  const unread = usePhone(unreadTotal)
  // The clean screen (clean.ts, ?ui=clean): one phone menu instead of the
  // hotbar, and the sign or discovery you've chosen to read.
  const [clean, setClean] = useCleanUi()
  const cleanRef = useRef(clean)
  cleanRef.current = clean
  const [phoneOpen, setPhoneOpen] = useState(false)
  const [reading, setReading] = useState<string | null>(null)
  // What's readable where you stand, and whether anyone's near to talk to
  // (Space talks first), for the key handler below.
  const readRef = useRef<{ key: string | null; near: boolean }>({ key: null, near: false })
  const [credits, setCredits] = useState(false)
  // Controls list, opened with the Controls button or H; remembered.
  const help = usePrefs((s) => s.help)
  // Beers you've ordered at the bar, until you pay.
  const [glasses, setGlasses] = useState<Glass[]>([])
  // The bar's menu is open (it takes the bottom of the screen).
  const [barOpen, setBarOpen] = useState(false)
  // Dictionary for furigana and tap-for-meaning.
  const dict = useQuery(dictQuery(AREA_ID)).data ?? null
  const [furigana, setFurigana] = useState(false)
  const [word, setWord] = useState<WordPick | null>(null)
  // A hint about word cards until the player opens their first one.
  const wordHint = usePrefs((s) => s.wordHint)
  const showWord = (w: WordPick) => {
    wordHintSeen()
    setWord(w)
  }
  // People talking at the talking spots, and English under what they say.
  const talk = useQuery(talkQuery(AREA_ID)).data ?? null
  // The people of the area going about their day.
  const life = useQuery(lifeQuery(AREA_ID)).data ?? null
  const english = usePrefs((s) => s.english)
  // Background sound, on unless the player turned it off.
  const muted = usePrefs((s) => s.muted)
  const soundCredits = useSoundCredits()
  // Touch screens get the D-pad instead of the keyboard list.
  const coarse = useMemo(() => matchMedia('(pointer: coarse)').matches, [])
  const hud = useHudScale()
  const hudStep = useRef(hud.step)
  hudStep.current = hud.step

  // Tokyo time and weather, live. ?time=21:30 and ?weather=rain (or a WMO
  // code) override them for testing.
  const params = useMemo(() => new URLSearchParams(location.search), [])
  const [now, setNow] = useState(() => new Date())
  // How far the game clock runs from the real one (0 unless ?time=).
  const clockOffset = useMemo(() => {
    const fixed = params.get('time')
    const start = fixed ? tokyoTimeToday(fixed) : null
    return start ? start.getTime() - Date.now() : 0
  }, [params])
  useEffect(() => {
    const offset = clockOffset
    const tick = () => setNow(new Date(Date.now() + offset))
    tick()
    const id = setInterval(tick, 30000)
    return () => clearInterval(id)
  }, [clockOffset])
  const forcedWeather = useMemo((): Weather | null => {
    const forced = params.get('weather')
    const kind = (forced && Number.isFinite(Number(forced)) ? weatherKind(Number(forced)) : forced) as WeatherKind | null
    return kind && WEATHER_WORDS[kind] ? { kind, cloud: kind === 'clear' ? 0.1 : 0.9 } : null
  }, [params])
  const liveWeather = useQuery({ ...weatherQuery(), enabled: !params.has('weather') }).data
  const weather = forcedWeather ?? liveWeather ?? CLEAR

  // The map's manifest; then the tiles around the start, before the
  // player appears.
  const manifest = useQuery(manifestQuery(AREA_ID))
  useEffect(() => {
    if (!manifest.data) return
    let alive = true
    Promise.resolve(gameMap(manifest.data))
      .then((m) => {
        // ?at=x,y starts somewhere else (map meters), handy for testing.
        // (Or wherever the player was before charging their IC card.)
        const at = (new URLSearchParams(location.search).get('at') ?? chargeReturn())?.split(',').map(Number)
        const start = at && at.length >= 2 && at.every(Number.isFinite) ? { x: at[0], y: at[1] } : m.spawn
        focus.current = { ...start }
        // Roppongi starts on the pavement in front of ALMOND; turn the camera
        // round to the Roppongi-dori side so its storefront is the first
        // thing you see (Q/E or R turn it back to north-up).
        if (start === m.spawn && AREA_ID === 'roppongi') view.yaw = view.target = Math.PI
        // ?yaw=degrees turns the camera (0 = north-up), for screenshots.
        const yaw = Number(new URLSearchParams(location.search).get('yaw'))
        if (Number.isFinite(yaw) && new URLSearchParams(location.search).has('yaw')) view.yaw = view.target = (yaw * Math.PI) / 180
        // ?at=x,y,z starts underground at height z (in a station).
        if (at?.length === 3 && Number.isFinite(at[2])) focus.current = { ...start, z: at[2], under: true }
        // The tiles around the start, before the player appears.
        return loadAround(m, start.x, start.y, 32).then(() => {
          if (!alive) return
          setMap(m)
          setPos({ ...start })
        })
      })
      .catch((e: Error) => alive && setError(e.message))
    return () => void (alive = false)
  }, [manifest.data])

  useEffect(() => {
    const zoomBy = (f: number) => setDistance((d) => Math.min(MAX_DIST, Math.max(MIN_DIST, d * f)))
    const onKey = (e: KeyboardEvent) => {
      // Typing a name, or still on the title or in the creator.
      if (e.target instanceof HTMLInputElement || e.target instanceof HTMLTextAreaElement) return
      if (phaseRef.current === 'title' || phaseRef.current === 'create') return
      // Ctrl/Cmd +/− would zoom the whole page (and shrink the map and info
      // boxes with it); zoom the camera instead.
      const zoomKey = ['+', '=', '-', '_', '0'].includes(e.key)
      if ((e.ctrlKey || e.metaKey) && zoomKey) e.preventDefault()
      if (e.key === '+' || e.key === '=') zoomBy(1 / 1.25)
      if (e.key === '-' || e.key === '_') zoomBy(1.25)
      if (e.ctrlKey || e.metaKey) return
      if (e.key === 'm' || e.key === 'M') setBigMap((b) => !b)
      if (e.key === 'f' || e.key === 'F') setFurigana((f) => !f)
      if (e.key === 'n' || e.key === 'N') setMuted((m) => !m)
      if (e.key === 't' || e.key === 'T') setEnglish((v) => !v)
      if (e.key === 'h' || e.key === 'H') setHelp((h) => !h)
      // (C swaps shoulders while talking: see input.ts.)
      if ((e.key === 'c' || e.key === 'C') && !chatView.on) setCardOpen((o) => !o)
      if (e.key === ']') hudStep.current(1)
      if (e.key === '[') hudStep.current(-1)
      if (e.key === 'Escape') setWord(null)
      if (cleanRef.current && !e.shiftKey && (e.key === 'p' || e.key === 'P')) setPhoneOpen((o) => !o)
      // Clean screen: read the sign or discovery you're at (Enter, or Space
      // when there's nobody to talk to).
      const r = readRef.current
      if (cleanRef.current && r.key && !chatView.on && !e.repeat && (e.key === 'Enter' || (e.code === 'Space' && !r.near))) {
        e.preventDefault()
        const k = r.key
        setReading((cur) => (cur === k ? null : k))
      } else if (shopRef.current && !r.key && !chatView.on && !e.repeat && (e.key === 'Enter' || (e.code === 'Space' && !r.near))) {
        e.preventDefault()
        setShopOpen(true)
      }
    }
    // Scrolling and trackpad pinches zoom the camera, never the page. A
    // pinch arrives as a wheel event with ctrlKey set; it has to be stopped
    // in a non-passive listener or the browser zooms the page out.
    const onWheel = (e: WheelEvent) => {
      if (phaseRef.current === 'title' || phaseRef.current === 'create') {
        if (e.ctrlKey) e.preventDefault()
        return
      }
      if ((e.target as HTMLElement | null)?.closest?.('.hud-scroll, [role=dialog]')) {
        if (e.ctrlKey) e.preventDefault()
        else return
      }
      e.preventDefault()
      zoomBy(Math.exp(e.deltaY * (e.ctrlKey ? 0.01 : 0.0015)))
    }
    // Safari's own pinch gesture.
    let gestureScale = 1
    const onGestureStart = (e: Event) => {
      e.preventDefault()
      gestureScale = 1
    }
    const onGestureChange = (e: Event) => {
      e.preventDefault()
      const scale = (e as unknown as { scale: number }).scale
      zoomBy(gestureScale / scale)
      gestureScale = scale
    }
    // Two fingers on touch screens: pinch to zoom, twist to turn the view
    // (the street turns with your fingers, like a map app).
    let pinch = 0
    let twist = 0
    const spread = (t: TouchList) => Math.hypot(t[0].clientX - t[1].clientX, t[0].clientY - t[1].clientY)
    const angle = (t: TouchList) => Math.atan2(t[1].clientY - t[0].clientY, t[1].clientX - t[0].clientX)
    const onTouchStart = (e: TouchEvent) => {
      if (e.touches.length === 2) {
        pinch = spread(e.touches)
        twist = angle(e.touches)
      }
    }
    const onTouchMove = (e: TouchEvent) => {
      if (e.touches.length !== 2 || !pinch) return
      e.preventDefault()
      const now = spread(e.touches)
      zoomBy(pinch / now)
      pinch = now
      const a = angle(e.touches)
      const d = Math.atan2(Math.sin(a - twist), Math.cos(a - twist))
      twist = a
      // Not while talking: the camera is framing a face then.
      if (!chatView.on) view.target += d
    }
    const onTouchEnd = (e: TouchEvent) => {
      if (e.touches.length < 2) pinch = 0
    }
    window.addEventListener('keydown', onKey)
    window.addEventListener('wheel', onWheel, { passive: false })
    window.addEventListener('gesturestart', onGestureStart)
    window.addEventListener('gesturechange', onGestureChange)
    window.addEventListener('touchstart', onTouchStart, { passive: true })
    window.addEventListener('touchmove', onTouchMove, { passive: false })
    window.addEventListener('touchend', onTouchEnd)
    return () => {
      window.removeEventListener('keydown', onKey)
      window.removeEventListener('wheel', onWheel)
      window.removeEventListener('gesturestart', onGestureStart)
      window.removeEventListener('gesturechange', onGestureChange)
      window.removeEventListener('touchstart', onTouchStart)
      window.removeEventListener('touchmove', onTouchMove)
      window.removeEventListener('touchend', onTouchEnd)
    }
  }, [])

  // On the street by a phone carrier's shop (ソフトバンク, ドコモ...).
  const phoneShop = useMemo(
    () => (!under && map && pos ? (poisNear(map, pos.x, pos.y, 9, 40).find((p) => p.kind === 'shop' && PHONE_SHOP.test(`${p.name} ${p.nameEn ?? ''}`)) ?? null) : null),
    // Re-checked as you move a meter, not every frame.
    // eslint-disable-next-line react-hooks/exhaustive-deps
    [map, under, pos && Math.round(pos.x), pos && Math.round(pos.y)],
  )
  // The discovery the player is standing at, if any (found as they walk up).
  const here = map && pos ? discoveryNear(map, pos.x, pos.y) : null

  const sky = useMemo(() => skyState(now, weather, map?.rotationDeg ?? 0), [now, weather, map])
  const tiles = useTileStream(map, focus, distance)
  const clock = tokyoClock(now)
  const hour = clock.h + clock.m / 60
  const week = tokyoWeekMinute(now)
  // Live delays only while the game clock is the real one.
  const live = useLiveTrains(map?.id, clockOffset === 0)
  const timetable = useTimetable(map?.id, live)
  const trainClock = useMemo(() => ({ timetable, offset: clockOffset }), [timetable, clockOffset])
  const month = tokyoMonth(now)
  const holiday = isHoliday(now)
  const when = useMemo(() => ({ month, holiday, hour }), [month, holiday, hour])
  // Walk-in landmarks found in the loaded tiles (not the map build), such
  // as Don Quijote's ground floor. Kept as a string so the underground is
  // only rebuilt when one appears or changes.
  const landmarkDoors = useMemo(() => {
    return JSON.stringify([donkiDoor(map, tiles), nactDoor(map, tiles), starbucksDoor(map, tiles)].filter(Boolean))
  }, [map, tiles])
  const ug = useMemo(() => {
    const interiors = buildInteriors([...(map?.interiors ?? []), ...(JSON.parse(landmarkDoors) as InteriorPlace[])])
    const u = map?.stations?.length || interiors.length ? new Underground(map?.stations ?? [], interiors) : null
    // The ticket gates read the IC card (card.ts).
    if (u) u.onGate = tapGate
    return u
  }, [map, landmarkDoors])
  // In development, the walk-in places and stations too (for test scripts).
  useEffect(() => {
    if (import.meta.env.DEV) Object.assign(((window as unknown as { japango: object }).japango ??= {}), { ug })
  }, [ug])
  useAmbience({ map, focus, under, when, night: sky.night, rain: sky.rain, muted, credits: soundCredits })
  // Walking up to someone to talk (Space), which pauses listening in.
  const chatting = useChat((s) => !!s.chat)
  // Which shoulder the chat camera looks over: 1 right (5 o'clock), -1 left.
  const chatSide = useChat((s) => s.side)
  // Bring-your-own-AI settings (ai.ts), and finishing an OpenRouter sign-in
  // when the page comes back from one.
  const [aiOpen, setAiOpen] = useState(false)
  // The KAERU card (card.ts): found or made at the start, and charged when
  // the page comes back from Stripe Checkout.
  const cardSt = useCard()
  useEffect(() => {
    loadCard()
      .then(async (fresh) => {
        if (fresh) toast({ title: 'カエルカードをもらいました', body: `You got a KAERU IC card with ${yen(STARTER_YEN)} on it. Tap it at the station gates; C opens it.`, duration: 7000 })
        const r = await finishCharge()
        if (r === 'cancelled') toast({ title: 'チャージをキャンセルしました', body: 'Charge cancelled. Nothing was paid.' })
        else if (r === 'pending') toast({ title: 'チャージ中…', body: 'Your payment is still going through; the yen will show up on the card soon.' })
        else if (r) {
          toast({ kind: 'celebrate', title: 'チャージしました！', body: `${yen(r.added)} is on your card now.`, duration: 6000 })
          setCardOpen(true)
        }
      })
      .catch(() => {})
  }, [])
  const aiOn = useTalkSettings((s) => !!s.ownKey)
  useEffect(() => {
    finishSignIn().then((r) => {
      if (r === 'connected') toast({ title: 'Key connected', body: 'Walk up to anyone and talk: they’ll answer whatever you say.' })
      else if (r === 'failed') toast({ title: 'OpenRouter sign-in failed', body: 'Try again from 🔑 Own key, or paste a key.' })
    })
  }, [])
  const spotCaption = useTalk({ map, talk, focus, hour, rain: sky.rain, muted: muted || chatting })
  // A group meeting nearby, when no talking spot is.
  const approachable = useApproachable(life, focus, chatting)
  // A tip about talking to people until the player first does.
  const talkHint = usePrefs((s) => s.talkHint)
  const lifeCaption = useLifeTalk(life, focus, !spotCaption && !chatting)
  // On the clean screen, overheard talk shows once you stop to listen.
  const still = useStill(focus, 1200, clean)
  const caption = chatting || (clean && !still) ? null : (spotCaption ?? lifeCaption)
  // Each spot's people look like the voices of their latest conversation.
  const [voices, setVoices] = useState<Record<string, [string, string]>>({})
  const talkingConv = spotCaption?.conv
  useEffect(() => {
    if (!talkingConv) return
    talkLive.names.set(talkingConv.spot, [talkingConv.speakers[0]?.name ?? '', talkingConv.speakers[1]?.name ?? ''])
    talkLive.styles.set(talkingConv.spot, [talkingConv.speakers[0]?.style, talkingConv.speakers[1]?.style])
    const v: [string, string] = [talkingConv.speakers[0]?.voice ?? '', talkingConv.speakers[1]?.voice ?? '']
    setVoices((old) => (old[talkingConv.spot]?.join() === v.join() ? old : { ...old, [talkingConv.spot]: v }))
  }, [talkingConv])
  // The people who ride the trains, on the platforms.
  const riders = useRiders(map?.id, ug?.stations ?? NO_STATIONS)

  const error = manifest.error?.message ?? tileError
  if (error)
    return (
      <div className="center-msg">
        <h1>Map not found</h1>
        <p>{error}</p>
        <p>
          Generate it with <code>npm run map:fetch &amp;&amp; npm run map:build</code>.
        </p>
      </div>
    )
  if (!map || !pos) return <div className="center-msg">読み込み中… Loading</div>

  const words = WEATHER_WORDS[weather.kind]
  const player = avatar ?? DEFAULT_AVATAR

  /** Into the game at the start, for a returning player. */
  const play = () => {
    focus.current = { ...map.spawn }
    if (AREA_ID === 'roppongi') view.yaw = view.target = Math.PI
    setPos({ ...map.spawn })
    setUnder(false)
    setPhase('play')
  }
  /** A new character: save it, and walk up out of the station. */
  const arrive = (a: Avatar) => {
    saveAvatarEverywhere(a)
    const scene = arrivalPath(map, ug)
    if (!scene) return play()
    focus.current = { x: scene.start.x, y: scene.start.y, z: scene.start.z, under: true }
    // Camera behind the player, looking up the stairs.
    view.yaw = view.target = Math.atan2(-scene.ux, -scene.uy)
    autopilot.heading = Math.atan2(scene.ux, scene.uy)
    autopilot.path = scene.path
    autopilot.done = () => {
      autopilot.done = undefined
      // Turn round to the usual first view (ALMOND, in Roppongi).
      if (AREA_ID === 'roppongi') view.target = Math.PI
      setPhase('play')
      askAfterArriving()
      toast({ kind: 'celebrate', title: 'ようこそ、六本木へ！', body: `Welcome to Roppongi, ${a.kana}さん (${a.name}-san)`, duration: 6000 })
    }
    setPos({ x: scene.start.x, y: scene.start.y })
    setUnder(true)
    setPhase('arrive')
  }
  const skipArrival = () => {
    const end = autopilot.path[autopilot.path.length - 1]
    if (end) {
      focus.current = { x: end[0], y: end[1] }
      setPos({ x: end[0], y: end[1] })
      setUnder(false)
    }
    autopilot.path = []
    autopilot.done?.()
  }
  const street = under ? null : streetNear(map, pos.x, pos.y)
  const place = under ? null : nearestPoi(map, pos.x, pos.y)
  const slope = under ? null : slopeNear(map, pos.x, pos.y)
  const z = focus.current.z ?? 0
  const inside = under && ug ? ug.interiorAt(pos.x, pos.y, z) : null
  const station = under && ug && !inside ? ug.stationAt(pos.x, pos.y, z) : null
  // Local spot in the bar, to tell if you're at the counter.
  const barAt = inside?.id === 'antnbee' ? toLocal(inside.place, pos.x, pos.y) : null
  const atCounter = !!barAt && barAt[0] < ORDER_SPOT.a && barAt[1] > ORDER_SPOT.b0 && barAt[1] < ORDER_SPOT.b1
  // On the street, right by a walk-in place's door.
  const door = !under && ug ? ug.interiors.find((it) => Math.hypot(it.place.x - pos.x, it.place.y - pos.y) < 7) : null
  const sign = under && ug ? ug.signNear(pos.x, pos.y, z) : null
  shopRef.current = !!phoneShop && !door && !sign && !here
  // A departure board's card reads out its next trains.
  const board = sign?.s.k === 'board' ? boardRows(sign.st as Station, sign.s.p ?? 0, trainClock, Date.now() + clockOffset) : null
  const boardNote = sign?.s.k === 'board' ? liveNote(sign.st as Station, sign.s.p ?? 0, trainClock) : null
  const bg = under ? UNDERGROUND_BG : sky.background
  // Clean screen: signs and discoveries wait to be read (Enter, Space or a
  // tap), and only the one you're at can be.
  const readable = !clean
    ? null
    : here
      ? { key: `d:${here.id}`, icon: '✨', ja: here.ja, en: here.en }
      : sign
        ? { key: `s:${sign.s.t}`, icon: '🚉', ja: sign.s.t, en: sign.s.en }
        : door
          ? { key: `door:${door.name}`, icon: '🚪', ja: door.name, en: door.nameEn }
          : slope
            ? { key: `sl:${slope.slope.name}`, icon: '⛰', ja: slope.slope.name, en: slope.slope.en ?? 'slope' }
            : null
  readRef.current = { key: readable?.key ?? null, near: !!approachable }
  const shows = (key: string) => !clean || reading === key
  const tipDone = (k: string) => {
    try {
      return localStorage.getItem(k) === 'done'
    } catch {
      return false
    }
  }
  // The one tip on the clean screen right now (each shows once, then fades).
  const tipId =
    talkHint && approachable
      ? 'talk'
      : wordHint && dict && caption
        ? 'word'
        : readable && !reading && !tipDone('nakanaka.readHint')
          ? 'read'
          : coarse && !tipDone('nakanaka.turnHint')
            ? 'turn'
            : null

  // Clean screen: the banner says where you are as you get somewhere new.
  const banner = !clean
    ? null
    : inside
      ? { id: `in:${inside.name}`, kind: 'inside' as const, title: inside.name, subtitle: `${inside.nameEn} · ${inside.floorEn}` }
      : station
        ? { id: `st:${station.name}:${station.line.ref}`, kind: 'station' as const, line: station.line.colour, title: `${station.name}駅`, subtitle: `${station.nameEn} Station · ${station.line.en}` }
        : street
          ? { id: `rd:${street.name}`, kind: 'street' as const, title: street.name, subtitle: street.nameEn }
          : { id: `area:${map.name}`, kind: 'street' as const, title: map.name, subtitle: map.nameEn }
  const ja = (t: string) => <JaText text={t} dict={dict} furigana={furigana} onWord={showWord} />
  const seg = (t: string) => jaSegments(t, dict)
  const tap = pickWord(showWord)
  // Room for the credits in the bottom-left corner, beside the hotbar.
  const wide = hud.width >= 700
  // Something is showing in the bottom-middle stack (talk, a sign, a
  // discovery). On a short screen the "nearby" card steps aside for it, so
  // the left column and the bottom stack never grow into each other.
  const bottomBusy = !!(caption || here || sign || door || approachable || chatting)
  const tight = hud.height < 640 || hud.width < 520
  // The chat boxes go to the side away from your back (see Player.tsx).
  const chatDock = chatting && hud.width >= 900 && hud.width / hud.height >= 1.25 ? (chatSide === 1 ? 'right' : 'left') : null
  // While talking, the place card and map step out of the way: the chat
  // boxes and their faces get the whole screen. (You can't walk while
  // talking, so the d-pad goes too.)
  const chatClear = chatting
  const creditsBox = credits ? (
            <Panel size="sm" className="hud-scroll pointer-events-auto max-h-[calc(var(--hud-h)*0.5)] w-[min(32rem,calc(var(--hud-w)-24px))] overflow-y-auto px-3 py-2.5 text-xs leading-relaxed [&_a]:text-sora [&_a]:underline">
              <PanelTitle
                className="mb-2"
                aside={
                  <button className="corner-sm grid size-6 place-items-center bg-ink-3 hover:bg-shu" onClick={() => setCredits(false)} aria-label="Hide credits">
                    ✕
                  </button>
                }
              >
                Credits
              </PanelTitle>
              <Credits map={map} dict={dict} talk={talk} soundCredits={soundCredits} liveWeather={!params.get('weather')} timetable={timetable} />
            </Panel>
          ) : (
            <div className="corner-sm pointer-events-auto bg-ink/80 px-2 py-0.5 text-[11px] text-paper-dim">
              ©{' '}
              <a href="https://www.openstreetmap.org/copyright" target="_blank" rel="noreferrer" className="underline">
                OpenStreetMap
              </a>{' '}
              ·{' '}
              <button
                className="underline"
                onClick={() => {
                  setCredits(true)
                  setHelp(false)
                }}
              >
                Credits
              </button>
            </div>
          )

  return (
    <div
      className="game"
      onContextMenu={(e) => e.preventDefault()}
      onClick={() => setWord(null)}
      onPointerMove={(e) => {
        // Right-drag (or Ctrl-drag) turns the view freely.
        if (e.buttons === 2 || (e.buttons === 1 && e.ctrlKey)) {
          view.target += e.movementX * 0.006
          view.yaw = view.target
        }
      }}
    >
      <Canvas
        // Paused behind the creator (it has its own small scene).
        frameloop={phase === 'create' ? 'never' : 'always'}
        shadows
        camera={{ fov: 38, near: 0.5, far: 2000 }}
        gl={{ antialias: true, localClippingEnabled: true }}
        dpr={dpr}
      >
        {/* Drops the resolution when the frame rate sags (and back up when
            it recovers). */}
        <PerformanceMonitor onDecline={() => setDpr(1)} onIncline={() => setDpr([1, QUALITY.maxDpr])} flipflops={3} onFallback={() => setDpr(1)} />
        <color attach="background" args={[bg]} />
        <fog attach="fog" args={[bg, under ? distance * 2 : distance * LENS * 2.2 * sky.fogScale, under ? distance * 4 : distance * LENS * 5 * sky.fogScale]} />
        {/* Soft-edged shadows, for the diorama's gentle light. */}
        {QUALITY.softShadows && <SoftShadows size={14} samples={10} focus={0.5} />}
        <World map={map} tiles={tiles} focus={focus} sky={sky} when={when} day={week.day} minute={week.minute} surface={!under} distance={distance} />
        {!under && <Discoveries map={map} tiles={tiles} found={found} />}
        <Toy>
          {ug && <Stations ug={ug} focus={focus} under={under} clock={trainClock} riders={riders} />}
          {ug && ug.interiors.length > 0 && <Interiors interiors={ug.interiors} focus={focus} under={under} night={sky.night > 0.5} glasses={glasses} />}
        </Toy>
        {talk && !under && <Talkers talk={talk} voices={voices} rain={sky.rain > 0.2} />}
        {life && map && !under && <LifePeople life={life} map={map} focus={focus} rain={sky.rain > 0.2} />}
        {!onboarding && !chatting && (
          <ApproachMarker near={approachable} map={map} onTap={() => startChat(approachable)} hint={clean && !coarse ? 'Space' : undefined} />
        )}
        {onboarding && <TitleCamera map={map} at={map.spawn} distance={TITLE_DIST * LENS} />}
        {!onboarding && (
          <Player
            avatar={player}
            map={map}
            ug={ug}
            focus={focus}
            distance={distance}
            onMove={(x, y, u) => {
              setPos({ x, y })
              setUnder(u)
              // Walking up to a discovery finds it.
              const d = discoveryNear(map, x, y)
              if (d) discover(d.id)
            }}
          />
        )}
        <LabelLayerSync layer={labelLayer} />
      </Canvas>

      {!under && phase === 'play' && !chatting && <Labels scale={hud.labelScale} map={map} tiles={tiles} x={pos.x} y={pos.y} distance={distance} layer={labelLayer} />}

      {phase === 'title' && (
        <Title
          saved={avatar}
          scale={hud.scale}
          width={hud.width}
          height={hud.height}
          onStart={() => setPhase('create')}
          onContinue={play}
          signIn={account.status === 'guest' && !avatar ? <AccountPanel reason="returning" /> : null}
          accounts={account.status === 'guest' ? knownAccounts().map((a) => ({ email: a.email, via: VIA[a.method] })) : []}
          onResume={async (email) => {
            const a = knownAccounts().find((k) => k.email === email)
            if (!a) return null
            const r = await resumeAccount(a)
            return r === 'sent' ? `📬 We emailed a sign-in link to ${email}. Open it on this device.` : r
          }}
        />
      )}
      {phase === 'create' && <Creator initial={avatar ?? DEFAULT_AVATAR} scale={hud.scale} width={hud.width} height={hud.height} onDone={arrive} onBack={() => setPhase('title')} />}
      {phase === 'arrive' && (
        <UiRoot scale={hud.scale} className="pointer-events-none absolute top-0 left-0" style={{ width: hud.width, height: hud.height }}>
          <div className="absolute inset-x-0 bottom-6 flex justify-center px-3">
            <Panel className="pointer-events-auto flex items-center gap-4 px-5 py-3">
              <div className="text-center">
                <div className="font-pixel text-2xl leading-tight" lang="ja">
                  六本木駅
                </div>
                <div className="text-sm text-paper-dim">Roppongi Station · heading up to the street</div>
              </div>
              <button className="corner-sm bg-ink-3 px-3 py-1.5 text-sm hover:bg-ink-4" onClick={skipArrival}>
                Skip ▸
              </button>
            </Panel>
          </div>
        </UiRoot>
      )}
      {phase === 'play' && (
        <UiRoot
          scale={hud.scale}
          className="pointer-events-none absolute top-0 left-0"
          style={{ width: hud.width, height: hud.height, '--hud-w': `${hud.width}px`, '--hud-h': `${hud.height}px` } as React.CSSProperties}
        >
          {/* Top left: where you are, and the place you're next to. */}
          <div className={cn('absolute top-3 left-3 flex w-[min(22rem,calc(100%-220px))] min-w-[150px] flex-col gap-2', (chatClear || clean) && 'hidden')}>
            <Panel size="sm" className="pointer-events-auto px-3.5 py-2.5">
              <div className="flex flex-wrap items-baseline gap-x-2">
                <span className="font-pixel text-2xl leading-tight">{ja(map.name)}</span>
                <span className="text-sm text-paper-dim">{map.nameEn}</span>
              </div>
              <div className="mt-0.5 flex flex-wrap items-center gap-x-2">
                <span className="font-pixel text-gold">{japaneseTime(now)}</span>
                <span>
                  {words.icon} {ja(words.ja)}
                </span>
                <span className="text-[0.85em] text-paper-dim">
                  {words.kana} ({words.en}){weather.tempC != null && `, ${Math.round(weather.tempC)}°C`}
                </span>
              </div>
              {street && (
                <div className="mt-1 border-t border-paper/15 pt-1">
                  {ja(street.name)} {street.nameEn && <span className="text-[0.85em] text-paper-dim">{street.nameEn}</span>}
                </div>
              )}
              {station && (
                <div className="mt-1 flex flex-wrap items-center gap-x-1.5 border-t border-paper/15 pt-1">
                  <Chip color={station.line.colour}>{station.line.ref}</Chip>
                  {ja(`${station.name}駅`)} {ja(station.line.ja)}
                  <span className="text-[0.85em] text-paper-dim">
                    {station.nameEn} Station, {station.line.en}
                  </span>
                </div>
              )}
              {inside && (
                <div className="mt-1 flex flex-wrap items-center gap-x-1.5 border-t border-paper/15 pt-1">
                  <Chip color="var(--color-kin)">
                    {inside.chip}
                  </Chip>
                  {ja(inside.name)} {ja(inside.kind)}
                  <span className="text-[0.85em] text-paper-dim">
                    {inside.nameEn}, {inside.kindEn} ({inside.floor}, {inside.floorEn})
                  </span>
                </div>
              )}
            </Panel>
            {place && !(tight && bottomBusy) && (
              <PlaceCard
                className="pointer-events-auto w-full p-3"
                name={seg(place.name)}
                nameEn={place.nameEn}
                status={place.gone ? 'gone' : place.oh ? (isOpen(place.oh, week.day, week.minute) ? 'open' : 'closed') : undefined}
                cuisine={place.cu ? seg(place.cu) : undefined}
                cuisineEn={place.cuEn}
                hours={place.oh ? hoursToday(place.oh, week.day) : undefined}
                furigana={furigana}
                onWord={tap}
              />
            )}
          </div>
  
          {/* Top right: the map, with the A−/A+ buttons under it. */}
          <div className={cn('absolute top-3 right-3 max-w-[calc(100%-24px)]', bigMap && 'z-[5]', (chatClear || (clean && !bigMap)) && 'hidden')} onClick={(e) => e.stopPropagation()}>
            <Minimap
              map={map}
              tiles={tiles}
              x={pos.x}
              y={pos.y}
              big={bigMap}
              label={bigMap ? (under ? '地下 · underground' : (street?.nameEn ?? map.nameEn)) : null}
              actions={
                <>
                  <SizeButton onClick={() => hud.step(-1)} disabled={hud.size <= 1} label="Smaller map and boxes ([)">
                    A−
                  </SizeButton>
                  <SizeButton onClick={() => hud.step(1)} disabled={hud.size >= 4} label="Bigger map and boxes (])">
                    A+
                  </SizeButton>
                </>
              }
              onToggleBig={() => setBigMap((b) => !b)}
            />
            {/* On a narrow screen the credits go under the map, out of the way of
                the info boxes on the left, and only while nothing is showing below. */}
            {!wide && !clean && (credits || !bottomBusy) && <div className="mt-2 flex flex-col items-end">{creditsBox}</div>}
          </div>
  
          {/* Bottom middle: overheard talk, a discovery, a sign. Stacked so
              they never overlap, above the hotbar. */}
          <div
            className={cn(
              'absolute flex flex-col gap-3',
              clean ? 'bottom-4' : coarse && hud.width < 680 && !chatting ? 'bottom-[228px]' : 'bottom-[76px]',
              // Talking to someone on a wide screen: off to the side, so
              // their face has the middle (the camera is over your
              // shoulder, and your back takes the other side).
              clean
                ? 'left-1/2 w-[min(46rem,calc(100%-24px))] -translate-x-1/2 items-center'
                : chatDock
                ? cn('w-[min(30rem,40%)] items-stretch', chatDock === 'right' ? 'right-3' : 'left-3')
                : // On a short screen, beside the map instead of under it.
                  hud.height < 430
                  ? 'left-3 w-[min(34rem,calc(100%-220px))] items-start'
                  : 'left-1/2 w-[min(34rem,calc(100%-24px))] -translate-x-1/2 items-center',
            )}
          >
            {!clean && wordHint && dict && (caption || approachable || chatting) && (
              <div className="corner-sm w-full animate-pulse bg-kin px-3 py-1.5 text-sm text-sumi drop-hard-sm motion-reduce:animate-none">
                👆 Tap an <u>underlined</u> Japanese word for its word card: meaning, kanji and an example.
              </div>
            )}
            {!clean && talkHint && !onboarding && !under && !chatting && !caption && !here && !sign && !door && (
              <div className="corner-sm pointer-events-auto w-full bg-kin px-3 py-1.5 text-sm text-sumi drop-hard-sm">
                💬 Anyone on the street will talk to you. Walk right up to someone, then press <b>Space</b> or tap the bubble over their head.
              </div>
            )}
            {!(barOpen && inside) && (approachable || chatting) && (
              <Approach
                near={approachable}
                dict={dict}
                furigana={furigana}
                english={english}
                muted={muted}
                place={{ where: inside ? `${inside.nameEn} (${inside.kindEn}, ${inside.floorEn}) in Roppongi` : station ? `${station.nameEn} Station (${station.line.en}, underground) in Roppongi` : 'Roppongi', time: `${japaneseTime(now)} (${WEATHER_WORDS[weather.kind].en})` }}
                onWord={showWord}
                onTalked={askAfterTalking}
                onAiSettings={() => setAiOpen(true)}
                onSignIn={() => {
                  setSaveReason('ai')
                  setAccountOpen(true)
                }}
                onCharge={() => setCardOpen(true)}
                quiet={clean}
                compact={clean}
              />
            )}
            {caption && !(barOpen && inside) && (
              <TalkCaption subtitles={clean} caption={caption} dict={dict} furigana={furigana} english={english} onWord={showWord} onEnglish={() => setEnglish((v) => !v)} />
            )}
            {readable && reading !== readable.key && !chatting && (
              <button
                type="button"
                onClick={() => setReading(readable.key)}
                className="corner pointer-events-auto flex max-w-full items-center gap-2.5 self-center bg-ink/75 px-3.5 py-2 text-left text-paper backdrop-blur-sm drop-hard-sm hover:bg-ink/90"
              >
                <span className="text-[1.3em] leading-none" aria-hidden>
                  {readable.icon}
                </span>
                <span className="flex min-w-0 flex-col leading-tight">
                  <span className="truncate text-[1.05em]" lang="ja">
                    {readable.ja}
                  </span>
                  <span className="truncate text-[0.8em] text-paper-dim">{readable.en}</span>
                </span>
                <span className="ml-1 shrink-0 rounded-md border border-paper/40 px-1.5 py-0.5 text-[0.75em] text-paper-dim">{coarse ? 'Tap to read' : approachable ? 'Enter · read' : 'Space · read'}</span>
              </button>
            )}
            {phoneShop && shopRef.current && !shopOpen && !chatting && (
              <button
                type="button"
                onClick={() => setShopOpen(true)}
                className="corner pointer-events-auto flex max-w-full items-center gap-2.5 self-center bg-ink/75 px-3.5 py-2 text-left text-paper backdrop-blur-sm drop-hard-sm hover:bg-ink/90"
              >
                <span className="text-[1.3em] leading-none" aria-hidden>
                  📱
                </span>
                <span className="flex min-w-0 flex-col leading-tight">
                  <span className="truncate text-[1.05em]" lang="ja">
                    {phoneShop.name}
                  </span>
                  <span className="truncate text-[0.8em] text-paper-dim">{phoneShop.nameEn && phoneShop.nameEn !== phoneShop.name ? `${phoneShop.nameEn} · ` : ''}phone shop</span>
                </span>
                <span className="ml-1 shrink-0 rounded-md border border-paper/40 px-1.5 py-0.5 text-[0.75em] text-paper-dim">{coarse ? 'Tap to go in' : approachable ? 'Enter · go in' : 'Space · go in'}</span>
              </button>
            )}
            {here && !(barOpen && inside) && shows(`d:${here.id}`) && (
              <DiscoveryCard
                className="pointer-events-auto w-full"
                name={seg(here.ja)}
                nameEn={here.en}
                textJa={here.jt ? seg(here.jt) : undefined}
                textEn={here.et}
                links={[
                  { label: `Wikipedia 日本語${here.ew ? '' : ' (CC BY-SA)'}`, href: `https://ja.wikipedia.org/wiki/${encodeURIComponent(here.jw)}` },
                  ...(here.ew ? [{ label: 'English (CC BY-SA)', href: `https://en.wikipedia.org/wiki/${encodeURIComponent(here.ew)}` }] : []),
                ]}
                furigana={furigana}
                onWord={tap}
              />
            )}
            {sign && !chatting && !(barOpen && inside) && shows(`s:${sign.s.t}`) && (
              <SignCard
                className="pointer-events-auto w-[min(26rem,100%)]"
                kind="station"
                title={seg(board?.[0] ? (board[0].done ? `本日の運転は終了しました　始発 ${board[0].time} ${board[0].to}` : `先発 ${board[0].time} ${board[0].to}`) : sign.s.t)}
                english={
                  board?.[0]
                    ? (board[0].done
                        ? `No more trains tonight. First train (始発): ${board[0].time} for ${board[0].toEn || board[0].to}`
                        : `Next train: ${board[0].time} for ${board[0].toEn || board[0].to}` +
                          (board[1] ? `. After that (次発): ${board[1].time} for ${board[1].toEn || board[1].to}` : '')) +
                      (board[0].approx ? ' (approximate times)' : '') +
                      (boardNote ? `. Live: ${boardNote.en} (${boardNote.ja})` : '')
                    : sign.s.en
                }
                note={sign.s.n ?? SIGN_NOTES[sign.s.k]}
                furigana={furigana}
                onWord={tap}
              />
            )}
            {door && !sign && shows(`door:${door.name}`) && (
              <SignCard
                className="pointer-events-auto w-[min(26rem,100%)]"
                kind="door"
                title={[...seg(door.name), [' '], ...seg(door.door.t)]}
                english={`${door.nameEn}: ${door.door.en}. ${door.enter}`}
                note={door.door.n}
                furigana={furigana}
                onWord={tap}
              />
            )}
            {slope && !here && !door && !caption && shows(`sl:${slope.slope.name}`) && (
              <SignCard
                className="pointer-events-auto w-[min(26rem,100%)]"
                kind="slope"
                title={seg(slope.slope.name)}
                kana={slope.slope.kana}
                english={slope.slope.en && `${slope.slope.en}: “${slope.slope.gloss}”`}
                note={`坂 (さか) means slope.${slope.slope.rise >= 2 ? ` It ${slope.top ? 'drops' : 'climbs'} about ${Math.round(slope.slope.rise)} m from here.` : ''}`}
                furigana={furigana}
                onWord={tap}
              />
            )}
          </div>
  
          {inside?.id === 'antnbee' && (!clean || atCounter || barOpen) && (
            <BarMenu
              open={barOpen}
              onOpenChange={setBarOpen}
              atCounter={atCounter}
              dict={dict}
              furigana={furigana}
              onWord={showWord}
              onServe={(color) => setGlasses((g) => [...g.slice(-8), { b: barAt ? Math.min(ORDER_SPOT.b1 - 1, Math.max(ORDER_SPOT.b0 + 0.3, barAt[1])) : 7, color }])}
              onPaid={() => setGlasses([])}
              onCharge={() => setCardOpen(true)}
            />
          )}
  
          {wide && (!clean || credits) && (
            <div className="absolute bottom-3 left-3 flex flex-col items-start" onClick={(e) => e.stopPropagation()}>
              {creditsBox}
            </div>
          )}
  
          {/* Bottom: the hotbar, and the D-pad on touch screens. */}
          <div className={cn('absolute bottom-3 left-1/2 -translate-x-1/2', clean && 'hidden')} onClick={(e) => e.stopPropagation()}>
            <Hotbar
              compact
              className="pointer-events-auto"
              slots={[
                { id: 'map', icon: '🗺', label: 'Map', shortcut: 'M', active: bigMap, onClick: () => setBigMap((b) => !b) },
                { id: 'furigana', icon: 'あ', label: 'ふりがな', shortcut: 'F', active: furigana, onClick: () => setFurigana((f) => !f) },
                { id: 'english', icon: 'EN', label: 'English', shortcut: 'T', active: english, onClick: () => setEnglish((v) => !v) },
                {
                  id: 'card',
                  icon: '🐸',
                  label: cardSt.status === 'ready' ? yen(cardSt.card.balance) : 'IC card',
                  shortcut: 'C',
                  active: cardOpen,
                  onClick: () => setCardOpen((o) => !o),
                },
                ...(account.status === 'guest' || account.status === 'signed'
                  ? [
                      {
                        id: 'account',
                        icon: account.status === 'signed' ? '☁' : '💾',
                        label: account.status === 'signed' ? 'Saved' : 'Save',
                        active: accountOpen,
                        onClick: () => {
                          setSaveReason(null)
                          setAccountOpen((o) => !o)
                        },
                      },
                    ]
                  : []),
                { id: 'ai', icon: '🔑', label: aiOn ? 'Key on' : 'Own key', active: aiOn || aiOpen, onClick: () => setAiOpen((o) => !o) },
                { id: 'sound', icon: muted ? '🔇' : '🔊', label: muted ? 'Muted' : 'Sound', shortcut: 'N', active: !muted, onClick: () => setMuted((m) => !m) },
                ...(coarse
                  ? []
                  : [
                      {
                        id: 'keys',
                        icon: '⌨',
                        label: 'Keys',
                        shortcut: 'H',
                        active: help,
                        onClick: () => {
                          setHelp((h) => !h)
                          setCredits(false)
                        },
                      },
                    ]),
              ]}
            />
          </div>
          {coarse && !chatting && !clean && (
            <div className={`pointer-events-auto absolute right-3 ${hud.width >= 680 ? 'bottom-3' : 'bottom-[76px]'}`} onClick={(e) => e.stopPropagation()}>
              <DPad size={140} onPress={input.press} onRelease={input.release} onTurn={turnView} />
            </div>
          )}
  
          {word && dict && <WordPopup key={word.key} pick={word} dict={dict} furigana={furigana} onWord={showWord} onClose={() => setWord(null)} />}
  
          <Window open={shopOpen} onOpenChange={setShopOpen} width={480} title="携帯ショップ" subtitle="Phone shop">
            {shopOpen && <PhoneShopPanel shop={phoneShop?.name ?? '携帯ショップ'} dict={dict} furigana={furigana} english={english} muted={muted} onWord={showWord} onDone={() => setShopOpen(false)} />}
          </Window>
          <Window open={peopleOpen} onOpenChange={setPeopleOpen} width={480} title="トーク" subtitle="People you know · texts">
            <PeoplePanel dict={dict} furigana={furigana} english={english} onWord={showWord} />
          </Window>
          <Window open={cardOpen} onOpenChange={setCardOpen} width={520} title="カエルカード" subtitle="KAERU IC card · C closes">
            <CardPanel askSave={askSaveBeforeCharge} where={() => [focus.current.x, focus.current.y, ...(focus.current.under ? [focus.current.z ?? 0] : [])].map((n) => n.toFixed(2)).join(',')} />
          </Window>
          <TapReader onCharge={() => setCardOpen(true)} />
          <Window open={accountOpen} onOpenChange={setAccountOpen} width={460} title="アカウント" subtitle="Account · save your game">
            <AccountPanel
              reason={saveReason}
              onGuest={
                saveReason
                  ? () => {
                      setAccountOpen(false)
                      if (saveReason === 'topup') setCardOpen(true)
                    }
                  : undefined
              }
            />
          </Window>
          <Window open={aiOpen} onOpenChange={setAiOpen} width={480} title="会話の設定" subtitle="Conversations">
            <AiSettingsPanel />
          </Window>
          <Window open={help && !coarse} onOpenChange={setHelp} width={440} title="操作" subtitle="Controls · H closes">
            <ControlsHelp controls={HELP} />
          </Window>
          {clean && !chatting && banner && (
            <div className="pointer-events-none absolute top-3 left-3">
              <PlaceTitle id={banner.id} kind={banner.kind} line={'line' in banner ? banner.line : undefined} title={ja(banner.title)} subtitle={banner.subtitle} />
            </div>
          )}
          {clean && !chatting && (
            <div className="pointer-events-none absolute inset-x-0 top-7 flex flex-col items-center gap-2 px-16">
              <Compass focus={focus} marks={(map.discoveries ?? []).filter((d) => !found.has(d.id))} visible={!still && !under && !bigMap} />
              <FadeTip
                id={tipId}
                onDone={(id) => {
                  try {
                    localStorage.setItem(id === 'talk' ? 'japango.talkHint' : id === 'word' ? 'japango.wordHint' : id === 'turn' ? 'nakanaka.turnHint' : 'nakanaka.readHint', 'done')
                  } catch {
                    // Shown again next visit; fine.
                  }
                }}
              >
                {tipId === 'talk'
                  ? coarse
                    ? 'Tap the 💬 bubble to talk to them.'
                    : 'Press Space (or click the 💬 bubble) to talk to them.'
                  : tipId === 'word'
                    ? 'Tap an underlined word for its meaning.'
                    : tipId === 'turn'
                      ? 'Pinch to zoom · twist to look around'
                      : coarse
                        ? 'Tap the card at the bottom to read it.'
                        : 'Press Space to read it.'}
              </FadeTip>
            </div>
          )}
          {clean && !wide && credits && (
            <div className="absolute top-3 right-3 left-3" onClick={(e) => e.stopPropagation()}>
              {creditsBox}
            </div>
          )}
          {clean && !bigMap && !phoneOpen && (
            // Tokyo time and the card balance, faint in the top-right corner.
            <div
              className="pointer-events-auto absolute top-2.5 right-3 flex items-center gap-2.5 text-[0.8em] text-white/75 tabular-nums [text-shadow:0_0_2px_rgb(0_0_0/0.9),0_1px_3px_rgb(0_0_0/0.7)]"
              onClick={(e) => e.stopPropagation()}
            >
              <span title="Tokyo time">
                {String(clock.h).padStart(2, '0')}:{String(clock.m).padStart(2, '0')}
                <span className="ml-1 text-[0.8em] text-white/55">東京</span>
              </span>
              {cardSt.status === 'ready' && (
                <button type="button" className="hover:text-white" title="KAERU card balance (C)" onClick={() => setCardOpen(true)}>
                  🐸 {yen(cardSt.card.balance)}
                </button>
              )}
            </div>
          )}
          {clean && !chatting && (
            <div className={cn('absolute top-0 left-1/2 -translate-x-1/2', bigMap && 'hidden')} onClick={(e) => e.stopPropagation()}>
              <PullTab label="Menu (P)" hint={coarse ? 'メニュー' : 'メニュー · P'} onOpen={() => setPhoneOpen(true)} />
            </div>
          )}
          {clean && (
            <PhoneMenu
              open={phoneOpen}
              onOpenChange={setPhoneOpen}
              lock={
                <div className="flex flex-col gap-0.5">
                  <div className="font-pixel text-[2.2em] leading-none text-gold">{japaneseTime(now)}</div>
                  <div>
                    {words.icon} {ja(words.ja)}{' '}
                    <span className="text-[0.85em] text-paper-dim">
                      {words.kana} ({words.en}){weather.tempC != null && `, ${Math.round(weather.tempC)}°C`}
                    </span>
                  </div>
                  <div className="mt-1 border-t border-paper/15 pt-1">
                    {ja(map.name)} <span className="text-[0.85em] text-paper-dim">{map.nameEn}</span>
                    {banner && banner.title !== map.name && (
                      <>
                        {' · '}
                        {ja(banner.title)} <span className="text-[0.85em] text-paper-dim">{banner.subtitle}</span>
                      </>
                    )}
                  </div>
                  {place && (
                    <div className="text-[0.9em]">
                      <span className="text-paper-dim">近く · nearby:</span> {ja(place.name)} {place.nameEn && <span className="text-[0.85em] text-paper-dim">{place.nameEn}</span>}
                    </div>
                  )}
                </div>
              }
              apps={[
                { id: 'map', icon: '🗺', label: 'Map', shortcut: 'M', onClick: () => { setPhoneOpen(false); setBigMap(true) } },
                { id: 'people', icon: '💬', label: 'Talk', note: unread ? `${unread} new` : undefined, onClick: () => { setPhoneOpen(false); setPeopleOpen(true) } },
                { id: 'card', icon: '🐸', label: 'IC card', shortcut: 'C', note: cardSt.status === 'ready' ? yen(cardSt.card.balance) : undefined, onClick: () => { setPhoneOpen(false); setCardOpen(true) } },
                ...(account.status === 'guest' || account.status === 'signed'
                  ? [{ id: 'account', icon: account.status === 'signed' ? '☁' : '💾', label: account.status === 'signed' ? 'Saved' : 'Save game', onClick: () => { setPhoneOpen(false); setSaveReason(null); setAccountOpen(true) } }]
                  : []),
                { id: 'ai', icon: '🔑', label: 'Own key', note: aiOn ? 'on' : 'off', onClick: () => { setPhoneOpen(false); setAiOpen(true) } },
                ...(coarse ? [] : [{ id: 'keys', icon: '⌨', label: 'Keys', shortcut: 'H', onClick: () => { setPhoneOpen(false); setHelp(true) } }]),
              ]}
              switches={[
                { id: 'furigana', icon: 'あ', label: 'ふりがな', shortcut: 'F', on: furigana, onClick: () => setFurigana((f) => !f) },
                { id: 'english', icon: 'EN', label: 'English', shortcut: 'T', on: english, onClick: () => setEnglish((v) => !v) },
                { id: 'sound', icon: muted ? '🔇' : '🔊', label: 'Sound', shortcut: 'N', on: !muted, onClick: () => setMuted((m) => !m) },
                { id: 'smaller', icon: 'A−', label: 'Smaller', shortcut: '[', onClick: () => hud.step(-1) },
                { id: 'bigger', icon: 'A+', label: 'Bigger', shortcut: ']', onClick: () => hud.step(1) },
                { id: 'credits', icon: '©', label: 'Credits', onClick: () => { setPhoneOpen(false); setCredits(true) } },
              ]}
              footer={
                <button type="button" className="self-center text-[0.85em] text-paper-dim underline hover:text-paper" onClick={() => { setPhoneOpen(false); setClean(false) }}>
                  Back to the classic screen (hotbar, minimap, info boxes)
                </button>
              }
            />
          )}
          <HumanCheck />
          <Toaster />
        </UiRoot>
      )}
      {phase === 'play' && <Thumbstick enabled={coarse && clean && !chatting && !phoneOpen} />}
    </div>
  )
}

/** A station number like the ones on Tokyo Metro signs (H04): the line's
 *  color as a ring on white. */
function Chip({ color, children }: { color: string; children: React.ReactNode }) {
  return (
    <span
      className="corner-sm inline-block bg-white px-1.5 py-1 font-arcade text-[0.55em] leading-none text-[#1d1a24]"
      style={{ boxShadow: `inset 0 0 0 2px ${color}` }}
    >
      {children}
    </span>
  )
}

/** A− / A+ in the map's bottom row. */
function SizeButton({ onClick, disabled, label, children }: { onClick: () => void; disabled: boolean; label: string; children: React.ReactNode }) {
  return (
    <button
      className="corner-sm grid h-6 min-w-8 place-items-center bg-ink-3 px-1.5 text-[0.85em] font-bold text-paper hover:bg-paper hover:text-ink disabled:opacity-35 disabled:hover:bg-ink-3 disabled:hover:text-paper"
      onClick={onClick}
      disabled={disabled}
      aria-label={label}
      title={label}
    >
      {children}
    </button>
  )
}

/** Everything the game is built from, with links and licenses. */
function Credits({
  map,
  dict,
  talk,
  soundCredits,
  liveWeather,
  timetable,
}: {
  map: GameMap
  dict: Dict | null
  talk: Talk | null
  soundCredits: ReturnType<typeof useSoundCredits>
  liveWeather: boolean
  timetable: Timetable | null
}) {
  return (
    <>
      Map data ©{' '}
      <a href="https://www.openstreetmap.org/copyright" target="_blank" rel="noreferrer">
        OpenStreetMap contributors
      </a>
      {map.credits?.some((c) => c.includes('Mapillary')) && (
        <>
          {' · '}Street-level data ©{' '}
          <a href="https://www.mapillary.com" target="_blank" rel="noreferrer">
            Mapillary
          </a>{' '}
          contributors,{' '}
          <a href="https://creativecommons.org/licenses/by-sa/4.0/" target="_blank" rel="noreferrer">
            CC BY-SA
          </a>
        </>
      )}
      {timetable?.sources.map((src) => (
        <span key={src.feed}>
          {' · '}Train timetables: {src.credit} ({src.creditEn}),{' '}
          <a href={src.licenseUrl} target="_blank" rel="noreferrer">
            {src.license}
          </a>
        </span>
      ))}
      {timetable && (
        <>
          {' · '}Live train status: 公共交通オープンデータセンター (
          <a href="https://developer.odpt.org/" target="_blank" rel="noreferrer">
            ODPT
          </a>
          )
        </>
      )}
      {liveWeather && (
        <>
          {' · '}
          <a href="https://open-meteo.com/" target="_blank" rel="noreferrer">
            Weather data by Open-Meteo.com
          </a>
        </>
      )}
      {dict && (
        <>
          {' · '}Dictionary:{' '}
          <a href="https://www.edrdg.org/edrdg/licence.html" target="_blank" rel="noreferrer">
            JMdict and KANJIDIC2 (EDRDG, CC BY-SA)
          </a>
          {', '}
          <a href="https://tatoeba.org/" target="_blank" rel="noreferrer">
            Tatoeba
          </a>{' '}
          (CC BY 2.0 FR),{' '}
          <a href="https://kanjivg.tagaini.net/" target="_blank" rel="noreferrer">
            KanjiVG
          </a>{' '}
          (CC BY-SA)
        </>
      )}
      {map.credits?.some((c) => c.includes('国土地理院')) && (
        <>
          {' · '}Roof colors:{' '}
          <a href="https://maps.gsi.go.jp/development/ichiran.html" target="_blank" rel="noreferrer">
            出典：国土地理院ウェブサイト
          </a>
        </>
      )}
      {Object.keys(soundCredits).length > 0 && (
        <>
          {' · '}Sounds from Freesound:{' '}
          {Object.values(soundCredits).map((c, i) => (
            <span key={c.url}>
              {i > 0 && ', '}
              <a href={c.url} target="_blank" rel="noreferrer">
                {c.name}
              </a>{' '}
              by {c.author} (
              <a href={c.licenseUrl} target="_blank" rel="noreferrer">
                {c.license}
              </a>
              )
            </span>
          ))}
        </>
      )}
      {talk && (
        <>
          {' · '}
          {talk.attribution}
        </>
      )}
      {/* Everyone on the street speaks in these (scripts/voice-lines.mjs). */}
      {' · Voices: '}
      <a href="https://voicevox.hiroshiba.jp/" target="_blank" rel="noreferrer">
        {Object.keys(VOICES).map(credit).join(', ')}
      </a>
      {map.peopleFlow && (
        <>
          {' · '}How many people are out:{' '}
          <a href={map.peopleFlow.url} target="_blank" rel="noreferrer">
            {map.peopleFlow.attribution}
          </a>{' '}
          (
          <a href="https://creativecommons.org/licenses/by/4.0/" target="_blank" rel="noreferrer">
            CC BY 4.0
          </a>
          )
        </>
      )}
      {map.credits?.some((c) => c.includes('PLATEAU')) && (
        <>
          {' · '}Buildings and terrain:{' '}
          <a href="https://www.mlit.go.jp/plateau/" target="_blank" rel="noreferrer">
            3D都市モデル（Project PLATEAU）国土交通省
          </a>
        </>
      )}
    </>
  )
}

/** The controls, as [keys, what they do]. */
const HELP: [string, string][] = [
  ['↑↓←→ / WASD', 'Move'],
  ['Shift', 'Run'],
  ['+ / −, mouse wheel', 'Zoom'],
  ['Q / E, right-drag', 'Turn'],
  ['M', 'Big map'],
  ['C', 'KAERU IC card'],
  ['F', 'Furigana'],
  ['N', 'Sound on/off'],
  ['T', 'English under talk'],
  ['Space', 'Talk to someone nearby'],
  ['V (hold)', 'Speak Japanese while talking'],
  ['[ / ]', 'Smaller / bigger'],
  ['H', 'This list'],
  ['Tap a word', 'Word card'],
]

const NO_STATIONS: Station[] = []
/** Until the real weather is in. */
const CLEAR: Weather = { kind: 'clear', cloud: 0.1 }

const UNDERGROUND_BG = new THREE.Color('#15171c')

/** A word or two of Japanese for each kind of station sign. */
const SIGN_NOTES: Record<string, string> = {
  exit: '出口 (でぐち) means exit. Exits are numbered; the number tells you which street corner you come up on.',
  gate: '改札口 (かいさつぐち): the ticket gates. Walk through a lane to tap your IC card on the blue reader: ¥178 going in. Real ones are called Suica or PASMO; yours is a カエルカード (C).',
  platform: '番線 (ばんせん) is the track number, and 方面 (ほうめん) means "toward": trains here head for that end of the line.',
  name: '次 (つぎ) means next. The board shows this station and the next one down the line.',
  board: '発車案内 (はっしゃあんない): departures. 先発 (せんぱつ) is the next train to leave, 次発 (じはつ) the one after, 〜行 (ゆき) means "bound for", and 始発 (しはつ) is the first train of the day. 遅れ (おくれ) means late: 約3分遅れ, about 3 minutes late.',
}

function tokyoMonth(date: Date) {
  return Number(new Intl.DateTimeFormat('en-GB', { timeZone: 'Asia/Tokyo', month: 'numeric' }).format(date))
}

