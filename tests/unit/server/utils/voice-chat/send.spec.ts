import type { ModelMessage } from 'ai'
import { describe, expect, it } from 'vitest'
import {
  SPOKEN_REPLY_REMINDER,
  withSpokenReplyReminder,
} from '~~/server/utils/voice-chat/send'

describe('withSpokenReplyReminder', () => {
  it('adds the reminder to the last question only', () => {
    const reminder = { type: 'text', text: SPOKEN_REPLY_REMINDER }
    const messages: ModelMessage[] = [
      { role: 'user', content: 'Hello' },
      { role: 'assistant', content: 'Hi' },
      { role: 'user', content: [{ type: 'text', text: 'What is new?' }] },
      { role: 'assistant', content: 'One moment' },
    ]
    const result = withSpokenReplyReminder(messages)

    expect(result).toEqual([
      messages[0],
      messages[1],
      { role: 'user', content: [{ type: 'text', text: 'What is new?' }, reminder] },
      messages[3],
    ])
    expect(withSpokenReplyReminder([{ role: 'user', content: 'Hello' }]))
      .toEqual([{
        role: 'user',
        content: [{ type: 'text', text: 'Hello' }, reminder],
      }])
    expect(messages[2]!.content).toHaveLength(1)
  })
})
