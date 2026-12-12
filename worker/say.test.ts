import { describe, expect, it } from 'bun:test'
import { HUH_PREFACE } from '../src/game/huh'
import { elevenClipPath } from '../src/game/voices'
import { mayVoice, signLine } from './say'
import type { AiEnv } from './npc-reply'

const env = (clips: string[] = []) =>
  ({
    BETTER_AUTH_SECRET: 'test-secret-test-secret-test-secret',
    DATA: { head: async (k: string) => (clips.includes(k) ? {} : null) },
  }) as unknown as AiEnv

describe('Huh? voicing', () => {
  it('signs a line the same way every time, and only that line', async () => {
    const e = env()
    const sig = await signLine(e, 'ゆっくりでいいですよ。')
    expect(sig).toMatch(/^[A-Za-z0-9_-]{22}$/)
    expect(await signLine(e, 'ゆっくりでいいですよ。')).toBe(sig)
    expect(await signLine(e, '別の文です。')).not.toBe(sig)
  })
  it('voices the Huh lines, signed lines and lines the game already said, nothing else', async () => {
    const e = env()
    expect(await mayVoice(e, 'f1', HUH_PREFACE.polite.ja, '')).toBe(true)
    const sig = await signLine(e, 'こっちです。')
    expect(await mayVoice(e, 'f1', 'こっちです。', sig)).toBe(true)
    expect(await mayVoice(e, 'f1', 'なんでも言わせる', sig)).toBe(false)
    expect(await mayVoice(e, 'f1', 'なんでも言わせる', '')).toBe(false)
    expect(await mayVoice(env([elevenClipPath('f1', 'いらっしゃいませ。')]), 'f1', 'いらっしゃいませ。', '')).toBe(true)
  })
  it('signs nothing without a secret', async () => {
    expect(await signLine({} as AiEnv, 'こっちです。')).toBe('')
  })
})
