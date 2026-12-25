import type { UIMessage } from 'ai'
import { describe, expect, it } from 'vitest'
import { describeVoiceReply } from '../../../../app/utils/voice-chat/reply'

function message(role: 'user' | 'assistant', ...texts: string[]) {
  return {
    id: `${role}-${texts.join('-')}`,
    role,
    parts: texts.map(text => ({ type: 'text', text })),
  } as UIMessage
}

function describeReply(
  messages: UIMessage[],
  state: { isActive?: boolean, hasPendingApproval?: boolean } = {},
) {
  return describeVoiceReply({
    messages,
    isActive: state.isActive ?? false,
    hasPendingApproval: state.hasPendingApproval ?? false,
    isErrorPart: (_message, part) => {
      return part.type === 'text' && part.text === 'error'
    },
  })
}

describe('describeVoiceReply', () => {
  const question = message('user', 'What is new?')

  it('does not take a question that is not sent yet for an answer', () => {
    expect(describeReply([question])).toEqual({ phase: 'running', text: '' })
  })

  it('gives the text after the last question', () => {
    const messages = [
      question,
      message('assistant', 'Old.'),
      message('user', 'And now?'),
      message('assistant', 'First.', 'Second.'),
    ]

    expect(describeReply(messages, { isActive: true }))
      .toEqual({ phase: 'running', text: 'First.\n\nSecond.' })
    expect(describeReply(messages, { hasPendingApproval: true }).phase)
      .toBe('approval')
    expect(describeReply(messages).phase).toBe('done')
  })

  it('reports a failure without its text', () => {
    expect(describeReply([question, message('assistant', 'Half', 'error')]))
      .toEqual({ phase: 'failed', text: '' })
  })
})
