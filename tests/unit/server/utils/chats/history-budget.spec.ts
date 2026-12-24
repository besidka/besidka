import type { UIMessage } from 'ai'
import { describe, expect, it } from 'vitest'
import {
  fitHistoryToContextWindow,
  listFilesOfOmittedHistory,
  OMITTED_HISTORY_NOTE,
  resolvePlanningWindow,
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
  options: {
    reservedOutputTokens?: number
    otherTokens?: number
    extraTokens?: number
  } = {},
) {
  return fitHistoryToContextWindow({
    messages,
    contextWindow,
    reservedOutputTokens: options.reservedOutputTokens ?? 0,
    otherTokens: options.otherTokens ?? 0,
    extraTokens: options.extraTokens,
    estimateTokens: () => TURN_TOKENS,
  })
}

/** A tenth of the window is kept free, so this one has room for 10 turns. */
const TEN_TURNS_WINDOW = 1112

describe('resolvePlanningWindow', () => {
  it('adds the reply reserve to an input limit below the window', () => {
    expect(resolvePlanningWindow({
      contextWindow: 400_000,
      maxInputTokens: 272_000,
      reservedOutputTokens: 32_768,
    })).toBe(304_768)
  })

  it('keeps the window without a lower input limit', () => {
    const input = { contextWindow: 200_000, reservedOutputTokens: 32_768 }

    expect(resolvePlanningWindow({ ...input, maxInputTokens: undefined }))
      .toBe(200_000)
    expect(resolvePlanningWindow({ ...input, maxInputTokens: 199_000 }))
      .toBe(200_000)
    expect(resolvePlanningWindow({
      ...input,
      contextWindow: undefined,
      maxInputTokens: 199_000,
    })).toBeUndefined()
  })
})

describe('fitHistoryToContextWindow', () => {
  it('returns the same array when the chat fits or the window is unknown', () => {
    const messages = createChat(10)

    expect(fit(messages, TEN_TURNS_WINDOW).messages).toBe(messages)
    expect(fit(messages, undefined).messages).toBe(messages)
    expect(fit(messages, 0).messages).toBe(messages)
  })

  it('leaves out whole turns from the start and tells the model', () => {
    const messages = createChat(11)
    const result = fit(messages, TEN_TURNS_WINDOW)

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
      return fit(createChat(turnCount), TEN_TURNS_WINDOW).messages[0]!.id
    })

    expect(firstIds).toEqual(['user-3', 'user-3', 'user-6'])
  })

  it('keeps the cut in place with a constant artifact in every send', () => {
    const firstIds = [33, 34, 35, 36, 37, 38, 39, 40].map((turnCount) => {
      return fit(createChat(turnCount), TEN_TURNS_WINDOW * 4, {
        otherTokens: 800,
      }).messages[0]!.id
    })

    expect(new Set(firstIds)).toEqual(new Set(['user-9']))
  })

  it('counts the reply reserve, up to a quarter of the window', () => {
    expect(fit(createChat(8), TEN_TURNS_WINDOW, { reservedOutputTokens: 100 })
      .omittedMessages).toBe(0)
    expect(fit(createChat(8), TEN_TURNS_WINDOW, { reservedOutputTokens: 900 })
      .omittedMessages).toBeGreaterThan(0)
    expect(fit(createChat(7), TEN_TURNS_WINDOW, { reservedOutputTokens: 900 })
      .omittedMessages).toBe(0)
  })

  it('does not move the cut for a paused reply that still fits', () => {
    const messages = createChat(12)
    const regular = fit(messages, TEN_TURNS_WINDOW)

    expect(regular.messages[0]!.id).toBe('user-3')
    expect(fit(messages, TEN_TURNS_WINDOW, { extraTokens: 100 }))
      .toEqual(regular)
  })

  it('leaves out only as many more turns as a paused reply needs', () => {
    expect(fit(createChat(12), TEN_TURNS_WINDOW, { extraTokens: 250 })
      .messages[0]!.id).toBe('user-5')
    expect(fit(createChat(8), TEN_TURNS_WINDOW, { extraTokens: 250 })
      .messages[0]!.id).toBe('user-1')
  })

  it('always keeps the newest turn', () => {
    const messages = createChat(5)
    const result = fit(messages, TEN_TURNS_WINDOW, { otherTokens: 5000 })

    expect(result.messages.map(message => message.id)).toEqual(['user-4'])
    expect(fit(createChat(1), 50).messages).toHaveLength(1)
  })
})

describe('listFilesOfOmittedHistory', () => {
  it('names only the files of the turns that were left out', () => {
    const messages = createChat(12)
    const withFiles = messages.map((message) => {
      return message.role === 'user'
        ? {
          ...message,
          parts: [...message.parts, {
            type: 'file' as const,
            mediaType: 'application/pdf',
            filename: `${message.id}.pdf`,
            url: `/files/${message.id}.pdf`,
          }],
        }
        : message
    })

    expect(listFilesOfOmittedHistory({
      modelContextMessages: withFiles,
      messagesForAI: messages,
      historyForModel: fit(messages, TEN_TURNS_WINDOW).messages,
    }).map(file => file.filename)).toEqual([
      'user-0.pdf',
      'user-1.pdf',
      'user-2.pdf',
    ])
  })

  it('names nothing for a message the file conversion dropped', () => {
    const messages = createChat(2)

    expect(listFilesOfOmittedHistory({
      modelContextMessages: [{
        id: 'dropped',
        role: 'user',
        parts: [{
          type: 'file',
          mediaType: 'application/pdf',
          url: '/files/a.pdf',
        }],
      }, ...messages],
      messagesForAI: messages,
      historyForModel: messages,
    })).toEqual([])
  })
})
