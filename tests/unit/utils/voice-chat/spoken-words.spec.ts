import { afterEach, describe, expect, it, vi } from 'vitest'
import {
  countSpokenWords,
  isStopRequest,
  listSpokenWords,
} from '~/utils/voice-chat/spoken-words'

describe('spoken words', () => {
  afterEach(() => {
    vi.unstubAllGlobals()
  })

  it.each([
    ['', 0],
    [' ... ', 0],
    ['Okay.', 1],
    ['Uh-huh.', 1],
    ['Don\'t!', 1],
    ['так, звісно', 2],
    ['हाँ', 1],
    ['네', 1],
    ['好的。', 1],
    ['はい。', 1],
    ['ครับ', 1],
  ])('counts "%s" as %i', (text, count) => {
    expect(countSpokenWords(text)).toBe(count)
  })

  it.each([
    '意大利的首都是哪里？',
    'イタリアの首都はどこですか',
    'เมืองหลวงของอิตาลีคืออะไร',
  ])('counts more than two words in "%s"', (text) => {
    expect(countSpokenWords(text)).toBeGreaterThan(2)

    vi.stubGlobal('Intl', {})

    expect(countSpokenWords(text)).toBeGreaterThan(2)
  })

  it('lists the words without the punctuation', () => {
    expect(listSpokenWords('Hello, WORLD! 你好。'))
      .toEqual(['hello', 'world', '你好'])
  })

  it.each([
    'Stop.', 'stop, stop!', 'Please stop.', 'That’s enough', 'Досить!',
    'Hör auf.', 'Ça suffit !', 'Basta', 'Cállate', 'Chega.', 'Przestań',
    '停。', '别说了', 'やめて。',
  ])('knows that "%s" ends the reading', (text) => {
    expect(isStopRequest(text)).toBe(true)
  })

  it.each([
    '', 'Yes.', 'Stop the timer in the kitchen', 'Where is the bus stop?',
    '好的', 'Para qué sirve',
  ])('takes "%s" for no such wish', (text) => {
    expect(isStopRequest(text)).toBe(false)
  })
})
