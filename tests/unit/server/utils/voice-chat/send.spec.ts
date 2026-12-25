import type { UIMessage } from 'ai'
import { describe, expect, it } from 'vitest'
import {
  listSpokenQuestionIds,
  SPOKEN_REPLY_REMINDER,
  withSpokenReplyReminders,
} from '~~/server/utils/voice-chat/send'

function text(id: string, role: 'user' | 'assistant', value: string) {
  return { id, role, parts: [{ type: 'text', text: value }] } as UIMessage
}

const reminder = { type: 'text', text: SPOKEN_REPLY_REMINDER }

describe('listSpokenQuestionIds', () => {
  it('lists the user messages of calls and the new spoken one', () => {
    const stored = [
      { id: '1', publicId: 'a', role: 'user', voiceCallId: 'call' },
      { id: '2', publicId: 'b', role: 'assistant', voiceCallId: 'call' },
      { id: '3', publicId: null, role: 'user', voiceCallId: 'call' },
      { id: '4', publicId: 'd', role: 'user', voiceCallId: null },
    ]

    expect([...listSpokenQuestionIds({
      messages: stored,
      spokenMessageId: 'new',
    })]).toEqual(['a', '3', 'new'])
    expect([...listSpokenQuestionIds({
      messages: stored,
      spokenMessageId: null,
    })]).toEqual(['a', '3'])
  })
})

describe('withSpokenReplyReminders', () => {
  const first = [text('q1', 'user', 'Hello')]
  const second = [
    ...first,
    text('a1', 'assistant', 'Hi'),
    text('typed', 'user', 'Typed'),
    text('a2', 'assistant', 'Yes'),
    text('q2', 'user', 'What is new?'),
  ]

  it('marks every spoken question and nothing else', () => {
    const result = withSpokenReplyReminders(second, new Set(['q1', 'q2']))

    expect(result.map(({ parts }) => parts.length)).toEqual([2, 1, 1, 1, 2])
    expect(result[4]!.parts[1]).toEqual(reminder)
    expect(second[4]!.parts).toHaveLength(1)
  })

  it('sends an earlier question unchanged in the next request', () => {
    const before = withSpokenReplyReminders(first, new Set(['q1']))
    const after = withSpokenReplyReminders(second, new Set(['q1', 'q2']))

    expect(after.slice(0, 1)).toEqual(before)
  })

  it('returns the same messages in a typed chat', () => {
    expect(withSpokenReplyReminders(second, new Set())).toBe(second)
  })
})
