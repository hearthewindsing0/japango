// The free live AI replies: how many each player gets a day on the game's
// own key, before they pay from the KAERU card or bring their own AI.
// Shared by the game (what to show) and the Worker (what it allows,
// worker/npc-reply.ts). Henry, 2026-12-05: free tier first; once it's used
// up, pay from the card or use your own key.
//
// The day starts at midnight in Tokyo.

/** Free replies a day for a guest (per player id in the browser). */
export const FREE_GUEST = 10
/** ...and for a signed-in player (per account, on every device). */
export const FREE_ACCOUNT = 30
/** Free guest replies a day from one network, so clearing the browser's
 *  data doesn't start the day over. */
export const FREE_PER_IP = 30
/** Replies a minute from one player, free or paid: a person talking can't
 *  go faster than this, a script can. */
export const PER_MINUTE = 10

/** What /api/ai tells the game. */
export interface AiAllowance {
  /** The game has an AI of its own on this server. */
  on: boolean
  /** Free replies left today, and how many there were. */
  left: number
  of: number
  signedIn: boolean
  /** The free ones are paused for everyone until tomorrow (the day's
   *  budget is spent); paying by card still works. */
  paused: boolean
  /** Yen a reply costs from the card after the free ones. */
  yen: number
  /** The card's balance, when signed in and they have one. */
  balance: number | null
}
