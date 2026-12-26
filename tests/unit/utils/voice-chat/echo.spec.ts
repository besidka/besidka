import { describe, expect, it } from 'vitest'
import { isEchoOfVoice } from '~/utils/voice-chat/echo'

const SPOKEN = 'Besidka is a chat app. You bring your own keys, and you pay '
  + 'the provider for what you use.'

describe('isEchoOfVoice', () => {
  it.each([
    'you bring your own keys',
    'Bring your own keys and you pay the provider',
    'is a chat app you bring your on keys',
  ])('knows its own words: %s', (text) => {
    expect(isEchoOfVoice(text, SPOKEN)).toBe(true)
  })

  it.each([
    'Which provider do I pay?',
    'Can you use my own app keys?',
    'Stop',
    '',
  ])('lets the user speak: %s', (text) => {
    expect(isEchoOfVoice(text, SPOKEN)).toBe(false)
  })

  it('reads other alphabets', () => {
    expect(isEchoOfVoice('додай свої ключі', 'Спершу додай свої ключі.'))
      .toBe(true)
    expect(isEchoOfVoice('意大利的首都是罗马', '你好，意大利的首都是罗马。'))
      .toBe(true)
    expect(isEchoOfVoice('法国有多少人口', '你好，意大利的首都是罗马。'))
      .toBe(false)
  })
})
