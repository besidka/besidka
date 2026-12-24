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
      { role: 'user' },
    ])).toEqual({ source: 'provider', modelId: 'claude-haiku-4-5' })
  })

  it('goes back past a reply without usage, such as a stopped one', () => {
    expect(getLastReplyModelSelection([
      createReply('gpt-5.4', 'openai'),
      createReply(),
    ])).toEqual({ source: 'provider', modelId: 'gpt-5.4' })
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

  it('skips a deep research model and a model that left the catalog', () => {
    expect(getLastReplyModelSelection([
      createReply('gpt-5.4', 'openai'),
      createReply('deep-research-preview-04-2026', 'google'),
      createReply('no-such-model', 'openai'),
    ])).toEqual({ source: 'provider', modelId: 'gpt-5.4' })
  })

  it('returns null for a chat without a reply', () => {
    expect(getLastReplyModelSelection([{ role: 'user' }])).toBeNull()
    expect(getLastReplyModelSelection([])).toBeNull()
  })
})
