import { describe, expect, test } from 'bun:test'
import { parseReply, persona, replySchema } from '../src/game/npc-prompt'
import { cleanRequest } from './npc-reply'

const person = { id: 'story:linh', name: 'リン', family: '', nameEn: 'Linh', age: 22, gender: 'female', occupation: 'konbini clerk', personality: 'blunt', mood: 'tired' }
const story = { goal: 'Invite them to study.', points: ['Mention Hanoi'], endings: [{ key: 'date', when: 'they agreed' }, { key: 'BAD KEY', when: 'x' }] }

describe('story beats in live replies', () => {
  test('the worker keeps a clean story brief', () => {
    const r = cleanRequest({ person, others: [], turns: [{ who: 'player', ja: 'こんにちは' }], place: 'Roppongi', time: '8 pm', story })
    expect(r?.story?.goal).toBe('Invite them to study.')
    expect(r?.story?.endings.map((e) => e.key)).toEqual(['date'])
  })
  test('no story, no story text', () => {
    const r = cleanRequest({ person, others: [], turns: [{ who: 'player', ja: 'こんにちは' }] })
    expect(r?.story).toBeUndefined()
    expect(persona(r!)).not.toContain('ongoing story')
    expect(persona(r!)).not.toContain('"ending"')
  })
  test('the prompt lists points and endings, and asks for "ending"', () => {
    const r = cleanRequest({ person, others: [], turns: [{ who: 'player', ja: 'こんにちは' }], story })!
    const p = persona(r)
    expect(p).toContain('Mention Hanoi')
    expect(p).toContain('"date": they agreed')
    expect(p).toContain('"ending": the story ending')
  })
  test('the reply carries the ending', () => {
    expect(parseReply('{"ja":"またね","ending":"date"}').ending).toBe('date')
    expect(parseReply('{"ja":"うん"}').ending).toBe('')
  })
  test('the reply schema holds every field, and "ending" only in a story', () => {
    const plain = replySchema()
    expect(plain.required).toEqual(['ja', 'en', 'heard_en', 'heard_register', 'tip', 'end', 'tone', 'facts', 'suggest', 'easy', 'easy_en', 'romaji', 'easy_romaji', 'suggest_romaji', 'suggest_en', 'replies'])
    expect(plain.additionalProperties).toBe(false)
    expect(replySchema(story).required).toContain('ending')
  })
  test('a plain-text answer: lost on the game AI, kept from your own AI', () => {
    expect(() => parseReply('ありがとう！気をつけてね。')).toThrow()
    expect(parseReply('ありがとう！気をつけてね。', true).ja).toBe('ありがとう！気をつけてね。')
    // Broken JSON is still broken, even from your own AI.
    expect(() => parseReply('{"ja": "あ', true)).toThrow()
  })
})
