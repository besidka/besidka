import type { UIMessage } from 'ai'
import { describe, expect, it } from 'vitest'
import {
  countFreeTextTokens,
  countFreeTurnTokens,
  toFreeSendModel,
} from '~~/server/utils/site/free-send'

const MODEL = {
  providerId: 'anthropic',
  modelId: 'claude-haiku-5-5',
  gateway: false,
  contextWindow: 1_000_000,
  maxOutputTokens: 64_000,
  inputModalities: ['text', 'image', 'pdf'],
}

describe('a long chat on a free model', () => {
  it('has the window of the limit and gets a PDF as text', () => {
    expect(toFreeSendModel(MODEL)).toMatchObject({
      contextWindow: 25_000, inputModalities: ['text', 'image'],
    })
    expect(toFreeSendModel({ ...MODEL, contextWindow: 8000 }).contextWindow)
      .toBe(8000)
    expect(toFreeSendModel({
      ...MODEL, contextWindow: undefined, inputModalities: null,
    })).toMatchObject({ contextWindow: 25_000, inputModalities: null })
  })

  it('measures text in bytes, like the limit', () => {
    expect(countFreeTextTokens('abcd')).toBe(1)
    expect(countFreeTextTokens('жжжж')).toBe(2)
  })

  it('counts what other counts leave out, and an image by its limit', () => {
    const turn = [{
      id: '1',
      role: 'assistant',
      parts: [
        { type: 'reasoning', text: 'x'.repeat(4000) },
        { type: 'file', mediaType: 'image/png', url: 'data:' },
      ],
    }] as UIMessage[]

    expect(countFreeTurnTokens(turn, MODEL)).toBeGreaterThan(1000 + 3000)
    expect(countFreeTurnTokens(turn, MODEL)).toBeLessThan(1000 + 3000 + 50)
    expect(countFreeTurnTokens(turn, { ...MODEL, gateway: true }))
      .toBeGreaterThan(1000 + 9000)
  })
})
