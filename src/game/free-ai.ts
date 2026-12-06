// The free live AI replies on the game's own key, before players pay from
// the KAERU card or bring their own AI. Shared by the game (what to show)
// and the Worker (what it allows, worker/npc-reply.ts). Henry, 2026-12-06:
// 30 free to start, 250 more once you make an account, then pay as you go
// (about 15¢ of AI in all, Henry 2026-12-06).
// Not a daily allowance: each is given once.

/** Free replies for a guest, once (per player id in the browser). */
export const FREE_GUEST = 30
/** More free replies for making an account, once (per account). */
export const FREE_ACCOUNT = 250
/** Free guest replies a day from one network (Tokyo day), so clearing the
 *  browser's data for a new guest only goes so far. */
export const FREE_PER_IP = 60
/** Replies a minute from one player, free or paid: a person talking can't
 *  go faster than this, a script can. */
export const PER_MINUTE = 10

/** What /api/ai tells the game. */
export interface AiAllowance {
  /** The game has an AI of its own on this server. */
  on: boolean
  /** Free replies left, and how many there were (guest: FREE_GUEST;
   *  account: FREE_ACCOUNT). */
  left: number
  of: number
  signedIn: boolean
  /** The free ones are paused for everyone until tomorrow, Tokyo time
   *  (the day's budget is spent); paying by card still works. */
  paused: boolean
  /** Yen a reply costs from the card after the free ones. */
  yen: number
  /** The card's balance, when signed in and they have one. */
  balance: number | null
  /** Turnstile's site key when free replies need a quick human check
   *  (worker/abuse.ts), and whether this browser has passed one lately. */
  turnstile: string | null
  human: boolean
  /** Why free replies are held back for this player, when they are:
   *  'email'   a throwaway email address (no free account replies)
   *  'network' enough accounts from this network got theirs this week
   *  'busy'    the free ones are being used fast; back within the hour
   *  'blocked' this network kept pushing the AI off its job; back tomorrow */
  held: 'email' | 'network' | 'busy' | 'blocked' | null
}
