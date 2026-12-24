import type { UIMessage } from 'ai'
import { describe, expect, it } from 'vitest'
import {
  fitHistoryToContextWindow,
  OMITTED_HISTORY_NOTE,
} from '~~/server/utils/chats/history-budget'

const TURN_TOKENS = 100

function createChat(turnCount: number): UIMessage[] {
  return Array.from({ length: turnCount }, (_turn, index) => {
    return [
      {
        id: `user-${index}`,
        role: 'user' as const,
        parts: [{ type: 'text' as const, text: `Question ${index}` }],
      },
      {
        id: `assistant-${index}`,
        role: 'assistant' as const,
        parts: [{ type: 'text' as const, text: `Answer ${index}` }],
      },
    ]
  }).flat().slice(0, -1)
}

function fit(
  messages: UIMessage[],
  contextWindow: number | null | undefined,
  options: { reservedOutputTokens?: number, otherTokens?: number } = {},
) {
  return fitHistoryToContextWindow({
    messages,
    contextWindow,
    reservedOutputTokens: options.reservedOutputTokens ?? 0,
    otherTokens: options.otherTokens ?? 0,
    estimateTokens: () => TURN_TOKENS,
  })
}

describe('fitHistoryToContextWindow', () => {
  it('returns the same array when the chat fits or the window is unknown', () => {
    const messages = createChat(10)

    expect(fit(messages, 1000).messages).toBe(messages)
    expect(fit(messages, undefined).messages).toBe(messages)
    expect(fit(messages, 0).messages).toBe(messages)
  })

  it('leaves out whole turns from the start and tells the model', () => {
    const messages = createChat(11)
    const result = fit(messages, 1000)

    expect(result.omittedMessages).toBe(6)
    expect(result.omittedTokens).toBe(300)
    expect(result.messages[0]).toEqual({
      ...messages[6],
      parts: [
        { type: 'text', text: OMITTED_HISTORY_NOTE },
        { type: 'text', text: 'Question 3' },
      ],
    })
    expect(result.messages.slice(1)).toEqual(messages.slice(7))
    expect(messages[6]!.parts).toHaveLength(1)
  })

  it('keeps the cut in place until the freed room is used up', () => {
    const firstIds = [11, 12, 13].map((turnCount) => {
      return fit(createChat(turnCount), 1000).messages[0]!.id
    })

    expect(firstIds).toEqual(['user-3', 'user-3', 'user-5'])
  })

  it('counts the reply reserve, up to a quarter of the window', () => {
    expect(fit(createChat(8), 1000, { reservedOutputTokens: 100 })
      .omittedMessages).toBe(0)
    expect(fit(createChat(8), 1000, { reservedOutputTokens: 900 })
      .omittedMessages).toBeGreaterThan(0)
    expect(fit(createChat(7), 1000, { reservedOutputTokens: 900 })
      .omittedMessages).toBe(0)
  })

  it('always keeps the newest turn', () => {
    const messages = createChat(5)
    const result = fit(messages, 1000, { otherTokens: 5000 })

    expect(result.messages.map(message => message.id)).toEqual(['user-4'])
    expect(fit(createChat(1), 50).messages).toHaveLength(1)
  })
})
