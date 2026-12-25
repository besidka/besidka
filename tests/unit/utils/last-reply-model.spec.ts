import { describe, expect, it } from 'vitest'
import { getLastReplyModelSelection } from '../../../app/utils/last-reply-model'

const TOKENS = { inputTokens: 10, outputTokens: 5, totalTokens: 15 }

function createReply(model?: string, provider: string = 'anthropic') {
  return {
    role: 'assistant',
    usage: model ? { model, provider, ...TOKENS } : null,
  }
}

describe('getLastReplyModelSelection', () => {
  it('reads the model of the last reply', () => {
    expect(getLastReplyModelSelection([
      { role: 'user' },
      createReply('gpt-5.4', 'openai'),
      { role: 'user' },
      createReply('claude-haiku-4-5'),
    ])).toEqual({ source: 'provider', modelId: 'claude-haiku-4-5' })
  })

  it('does not guess from an older reply when the newest message is an '
    + 'unanswered question or a stopped reply', () => {
    const answered = createReply('gpt-5.4', 'openai')

    expect(getLastReplyModelSelection([answered, { role: 'user' }])).toBeNull()
    expect(getLastReplyModelSelection([answered, createReply()])).toBeNull()
  })

  it('skips what the voice of a call answered itself', () => {
    const spoken = [
      { role: 'user', voiceCallId: 'call' },
      { role: 'assistant', usage: null, voiceCallId: 'call' },
    ]
    const question = { role: 'user', voiceCallId: 'call' }

    expect(getLastReplyModelSelection([
      question,
      createReply('gpt-5.4', 'openai'),
      ...spoken,
      ...spoken,
    ])).toEqual({ source: 'provider', modelId: 'gpt-5.4' })
    expect(getLastReplyModelSelection(spoken)).toBeNull()
    expect(getLastReplyModelSelection([question, ...spoken])).toBeNull()
  })

  it('gives the successor of a retired model', () => {
    expect(getLastReplyModelSelection([
      createReply('gemini-3.7-flash', 'google'),
    ])).toEqual({
      source: 'provider',
      modelId: 'gemini-3.8-flash',
    })
  })

  it('returns null for a retired model without a successor', () => {
    expect(getLastReplyModelSelection([
      createReply('o3-mini', 'openai'),
    ])).toBeNull()
  })

  it('reads a gateway reply as a selection of that gateway', () => {
    expect(getLastReplyModelSelection([
      createReply('openai/gpt-5', 'vercel-gateway'),
    ])).toEqual({
      source: 'gateway',
      gatewayId: 'vercel',
      modelId: 'openai/gpt-5',
    })
  })

  it.each([
    ['deep-research-preview-04-2026', 'google'],
    ['perplexity/sonar-deep-research', 'openrouter'],
    ['no-such-model', 'openai'],
  ])('returns null for %s of %s', (model, provider) => {
    expect(getLastReplyModelSelection([
      createReply(model, provider),
    ])).toBeNull()
  })

  it('returns null for a chat without a reply', () => {
    expect(getLastReplyModelSelection([{ role: 'user' }])).toBeNull()
    expect(getLastReplyModelSelection([])).toBeNull()
  })
})
