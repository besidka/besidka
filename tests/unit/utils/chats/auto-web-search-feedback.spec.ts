import { describe, expect, it } from 'vitest'
import {
  buildAutoWebSearchFeedbackRow,
} from '~~/server/utils/chats/auto-web-search-feedback'

function usage(extra: Record<string, unknown> = {}) {
  return {
    model: 'deepseek-v4.1-flash',
    provider: 'deepseek',
    inputTokens: 1,
    outputTokens: 1,
    totalTokens: 2,
    autoWebSearch: 'searched',
    autoWebSearchScore: 0.42,
    searchProvider: 'exa',
    ...extra,
  } as any
}

const base = {
  userId: 7,
  chatId: 'chat-1',
  messageId: 'message-1',
  verdict: 'should-search' as const,
}

describe('buildAutoWebSearchFeedbackRow', () => {
  it('builds the row from the stored usage and no text', () => {
    expect(buildAutoWebSearchFeedbackRow({
      ...base,
      message: {
        parts: [{ type: 'text', text: 'secret answer' }],
        usage: usage(),
      },
    })).toEqual({
      userId: 7,
      chatId: 'chat-1',
      messageId: 'message-1',
      verdict: 'should-search',
      outcome: 'searched',
      searched: 'false',
      score: 0.42,
      provider: 'deepseek',
      model: 'deepseek-v4.1-flash',
      searchProvider: 'exa',
    })
  })

  it('marks a search that ran and an unobservable provider', () => {
    expect(buildAutoWebSearchFeedbackRow({
      ...base,
      message: { parts: [], usage: usage({ searchUnits: 1 }) },
    })?.searched).toBe('true')
    expect(buildAutoWebSearchFeedbackRow({
      ...base,
      message: { parts: [], usage: usage({ provider: 'openrouter' }) },
    })?.searched).toBe('unknown')
  })

  it('falls back to the offered search tool when none ran', () => {
    expect(buildAutoWebSearchFeedbackRow({
      ...base,
      message: {
        parts: [],
        usage: usage({
          searchProvider: undefined,
          autoWebSearchProvider: 'brave',
        }),
      },
    })?.searchProvider).toBe('brave')
    expect(buildAutoWebSearchFeedbackRow({
      ...base,
      message: { parts: [], usage: usage({ searchProvider: undefined }) },
    })?.searchProvider).toBeNull()
  })

  it('refuses a reply without an Auto outcome', () => {
    expect(buildAutoWebSearchFeedbackRow({
      ...base,
      message: { parts: [], usage: usage({ autoWebSearch: undefined }) },
    })).toBeNull()
    expect(buildAutoWebSearchFeedbackRow({
      ...base,
      message: { parts: [], usage: null },
    })).toBeNull()
  })
})
