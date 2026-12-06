import { create } from 'zustand'
import type { Chat } from '../game/Approach'

// The conversation the player is in, if any (Approach.tsx runs it). The
// HUD reads useChat(s => !!s.chat) to know a chat is on; the bubble over
// someone's head starts one with startChat (Approach.tsx).
interface ChatState {
  chat: Chat | null
  /** Which shoulder the chat camera looks over: 1 right (5 o'clock), -1
   *  left. Player.tsx sets it when the camera has to switch sides. */
  side: 1 | -1
}

export const useChat = create<ChatState>(() => ({ chat: null, side: 1 }))

/** Like a useState setter, for the chat. */
export const setChat = (next: Chat | null | ((now: Chat | null) => Chat | null)) =>
  useChat.setState((s) => ({ chat: typeof next === 'function' ? next(s.chat) : next }))
