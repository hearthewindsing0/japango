import { describe, expect, test } from 'bun:test'
import { parseReply, persona } from '../src/game/npc-prompt'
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
})
