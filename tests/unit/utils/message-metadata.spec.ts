import { describe, expect, it } from 'vitest'
import {
  addVoiceChatCost,
  getChatTotalCost,
  getMessageMetadata,
  getMessageUsedTools,
  hasVisibleTextPart,
  hydrateMessageUsage,
  isExternalWebSearchTool,
  isWebSearchTool,
  resolveMessageMenuInfo,
  hasArtifactPart,
  hasDocumentPart,
} from '../../../shared/utils/message-metadata'

describe('getMessageMetadata', () => {
  it('returns usage and createdAt from message metadata', () => {
    const usage = {
      model: 'gpt-5.4',
      provider: 'openai',
      inputTokens: 100,
      outputTokens: 200,
      totalTokens: 300,
    }

    const result = getMessageMetadata({
      metadata: { usage, createdAt: 'x' },
    })

    expect(result).toEqual({ usage, createdAt: 'x' })
  })

  it('falls back to the top-level createdAt when no metadata', () => {
    const result = getMessageMetadata({ createdAt: 'top-level' })

    expect(result).toEqual({
      usage: undefined,
      createdAt: 'top-level',
    })
  })

  it('returns undefined usage and createdAt for an empty message', () => {
    const result = getMessageMetadata({})

    expect(result).toEqual({ usage: undefined, createdAt: undefined })
  })
})

describe('hydrateMessageUsage', () => {
  it('wraps a raw persisted message\'s flat usage column into metadata', () => {
    const usage = {
      model: 'o4-mini-deep-research',
      provider: 'openai',
      inputTokens: 49052,
      outputTokens: 35610,
      totalTokens: 84662,
      inputCost: 0.098104,
      outputCost: 0.28488,
    }

    const result = hydrateMessageUsage({
      id: 'a1',
      role: 'assistant',
      parts: [],
      usage,
      createdAt: '2026-07-01T00:00:00.000Z',
    })

    expect(result.metadata).toEqual({
      usage,
      createdAt: '2026-07-01T00:00:00.000Z',
    })
    expect(result.id).toBe('a1')
  })

  it('produces undefined metadata fields for a message with no usage', () => {
    const result = hydrateMessageUsage({ id: 'u1', role: 'user' })

    expect(result.metadata).toEqual({
      usage: undefined,
      createdAt: undefined,
    })
  })

  it('treats a null usage column the same as a missing one', () => {
    const result = hydrateMessageUsage({
      id: 'u1',
      role: 'user',
      usage: null,
    })

    expect(result.metadata.usage).toBeUndefined()
  })
})

describe('getMessageUsedTools', () => {
  it('returns web_search when a source-url part is present', () => {
    const result = getMessageUsedTools({
      parts: [
        { type: 'text', text: 'hello' },
        { type: 'source-url' },
      ],
    })

    expect(result).toEqual(['web_search'])
  })

  it('returns web_search when a source-document part is present', () => {
    const result = getMessageUsedTools({
      parts: [{ type: 'source-document' }],
    })

    expect(result).toEqual(['web_search'])
  })

  it('returns image_generation when its tool part is present', () => {
    const result = getMessageUsedTools({
      parts: [{ type: 'tool-generate_image' }],
    })

    expect(result).toEqual(['image_generation'])
  })

  it('returns persisted image generation after tool parts are normalized', () => {
    const result = getMessageUsedTools({
      parts: [{ type: 'file', url: '/files/generated.webp' }],
      tools: ['image_generation'],
    })

    expect(result).toEqual(['image_generation'])
  })

  it('allowlists and deduplicates persisted tools with live parts', () => {
    const result = getMessageUsedTools({
      parts: [
        { type: 'source-url' },
        { type: 'tool-generate_image' },
      ],
      tools: ['image_generation', 'unknown', 'image_generation'],
    })

    expect(result).toEqual(['web_search', 'image_generation'])
  })

  it('returns every tool represented in the message', () => {
    const result = getMessageUsedTools({
      parts: [
        { type: 'source-url' },
        { type: 'tool-generate_image' },
      ],
    })

    expect(result).toEqual(['web_search', 'image_generation'])
  })

  it('returns an empty array for text-only parts', () => {
    const result = getMessageUsedTools({
      parts: [{ type: 'text', text: 'hello' }],
    })

    expect(result).toEqual([])
  })

  it('returns an empty array when parts is missing', () => {
    expect(getMessageUsedTools({})).toEqual([])
  })

  it('reads persisted tools when parts is missing', () => {
    expect(getMessageUsedTools({ tools: ['image_generation'] }))
      .toEqual(['image_generation'])
  })

  it('returns an empty array when parts is not an array', () => {
    expect(getMessageUsedTools({ parts: 'not-an-array' })).toEqual([])
  })

  it('returns deep_research when a data-research part is present', () => {
    const result = getMessageUsedTools({
      parts: [
        { type: 'text', text: 'Report' },
        { type: 'data-research', data: {} },
      ],
    })

    expect(result).toEqual(['deep_research'])
  })

  it('prefers deep_research over web_search when both parts are present', () => {
    const result = getMessageUsedTools({
      parts: [
        { type: 'data-research', data: {} },
        { type: 'source-url' },
      ],
    })

    expect(result).toEqual(['deep_research'])
  })

  it('reads persisted web_search_brave when parts is missing', () => {
    expect(getMessageUsedTools({ tools: ['web_search_brave'] }))
      .toEqual(['web_search_brave'])
  })

  it('reads persisted web_search_exa when parts is missing', () => {
    expect(getMessageUsedTools({ tools: ['web_search_exa'] }))
      .toEqual(['web_search_exa'])
  })

  it('does not double-label a Brave turn as web_search when its source-url parts are present', () => {
    const result = getMessageUsedTools({
      parts: [
        { type: 'text', text: 'hello' },
        { type: 'source-url' },
      ],
      tools: ['web_search_brave'],
    })

    expect(result).toEqual(['web_search_brave'])
  })

  it('does not double-label an Exa turn as web_search when its source-url parts are present', () => {
    const result = getMessageUsedTools({
      parts: [
        { type: 'text', text: 'hello' },
        { type: 'source-url' },
      ],
      tools: ['web_search_exa'],
    })

    expect(result).toEqual(['web_search_exa'])
  })

  // Real persisted assistant rows never carry `tools` themselves — only the
  // paired user message does (see persist-user-message.ts) — so `tools` is
  // always `[]` here in production. This is the shape a real DB row has,
  // confirmed live: id 1917 on besidka-preview persisted
  // tools: "[]" alongside a tool-web_search_brave part.
  it('attributes a Brave turn correctly even though the assistant row has no stored tools', () => {
    const result = getMessageUsedTools({
      parts: [
        { type: 'text', text: 'hello' },
        { type: 'tool-web_search_brave', toolCallId: 'call-1' },
        { type: 'source-url' },
      ],
      tools: [],
    })

    expect(result).toEqual(['web_search_brave'])
  })

  it('attributes an Exa turn correctly even though the assistant row has no stored tools', () => {
    const result = getMessageUsedTools({
      parts: [
        { type: 'text', text: 'hello' },
        { type: 'tool-web_search_exa', toolCallId: 'call-1' },
        { type: 'source-url' },
      ],
      tools: [],
    })

    expect(result).toEqual(['web_search_exa'])
  })
})

describe('resolveMessageMenuInfo', () => {
  const assistantUsage = {
    model: 'gpt-5.4',
    provider: 'openai',
    inputTokens: 5240,
    outputTokens: 1180,
    reasoningTokens: 320,
    totalTokens: 6420,
    inputCost: 0.0131,
    outputCost: 0.0177,
  }

  it('returns null when no message is selected', () => {
    expect(resolveMessageMenuInfo([], null)).toBeNull()
  })

  it('returns null when the selected message is not found', () => {
    const messages = [{ id: 'a1', role: 'assistant' }]

    expect(resolveMessageMenuInfo(messages, 'missing')).toBeNull()
  })

  it('resolves assistant info from its own usage', () => {
    const messages = [{
      id: 'a1',
      role: 'assistant',
      metadata: { usage: assistantUsage, createdAt: 'when' },
      parts: [{ type: 'source-url' }],
    }]

    expect(resolveMessageMenuInfo(messages, 'a1')).toEqual({
      role: 'assistant',
      createdAt: 'when',
      model: 'gpt-5.4',
      providerId: 'openai',
      providerLabel: 'OpenAI',
      providerKind: 'provider',
      usedTools: ['web_search'],
      tokens: 1180,
      reasoningTokens: 320,
      cost: 0.0177,
      costToMessage: 0.0177,
      chatTotalCost: 0.0177,
    })
  })

  it('resolves deep_research usedTools for a research report message', () => {
    const messages = [{
      id: 'a1',
      role: 'assistant',
      metadata: { usage: assistantUsage, createdAt: 'when' },
      parts: [
        { type: 'data-research', data: { provider: 'openai' } },
        { type: 'source-url' },
      ],
    }]

    expect(resolveMessageMenuInfo(messages, 'a1')?.usedTools).toEqual(
      ['deep_research'],
    )
  })

  it('exposes the stored reasoning level for assistant messages', () => {
    const messages = [{
      id: 'a1',
      role: 'assistant',
      metadata: { usage: assistantUsage },
      reasoning: 'medium' as const,
    }]

    expect(resolveMessageMenuInfo(messages, 'a1')?.reasoning).toBe('medium')
  })

  it('attributes the input side of the next reply to a user message', () => {
    const messages = [
      { id: 'u1', role: 'user', metadata: { createdAt: 'sent' } },
      { id: 'a1', role: 'assistant', metadata: { usage: assistantUsage } },
    ]

    expect(resolveMessageMenuInfo(messages, 'u1')).toEqual({
      role: 'user',
      createdAt: 'sent',
      tokens: 5240,
      cost: 0.0131,
      costToMessage: 0.0131,
      chatTotalCost: 0.0131 + 0.0177,
    })
  })

  it('does not borrow usage across an intervening user message', () => {
    const messages = [
      { id: 'u1', role: 'user', metadata: { createdAt: 'first' } },
      { id: 'u2', role: 'user', metadata: { createdAt: 'second' } },
      { id: 'a1', role: 'assistant', metadata: { usage: assistantUsage } },
    ]

    expect(resolveMessageMenuInfo(messages, 'u1')).toEqual({
      role: 'user',
      createdAt: 'first',
      tokens: undefined,
      cost: undefined,
      costToMessage: undefined,
      chatTotalCost: 0.0131 + 0.0177,
    })
  })

  it('leaves a trailing user message without token or cost data', () => {
    const messages = [
      { id: 'a1', role: 'assistant', metadata: { usage: assistantUsage } },
      { id: 'u1', role: 'user', metadata: { createdAt: 'last' } },
    ]

    const info = resolveMessageMenuInfo(messages, 'u1')

    expect(info).toEqual({
      role: 'user',
      createdAt: 'last',
      tokens: undefined,
      cost: undefined,
      costToMessage: 0.0177,
      chatTotalCost: 0.0177,
    })
    expect(info?.costToMessage).toBe(info?.chatTotalCost)
  })

  it('renders model, tokens, and price for a research message (OpenAI)', () => {
    const researchUsage = {
      model: 'o4-mini-deep-research',
      provider: 'openai',
      inputTokens: 49052,
      outputTokens: 35610,
      totalTokens: 84662,
      inputCost: 0.098104,
      outputCost: 0.28488,
    }
    const messages = [{
      id: 'a1',
      role: 'assistant',
      metadata: { usage: researchUsage, createdAt: 'when' },
      parts: [
        { type: 'data-research', data: { provider: 'openai' } },
      ],
    }]

    expect(resolveMessageMenuInfo(messages, 'a1')).toEqual({
      role: 'assistant',
      createdAt: 'when',
      model: 'o4-mini-deep-research',
      providerId: 'openai',
      providerLabel: 'OpenAI',
      providerKind: 'provider',
      usedTools: ['deep_research'],
      tokens: 35610,
      reasoningTokens: undefined,
      cost: 0.28488,
      costToMessage: 0.28488,
      chatTotalCost: 0.28488,
    })
  })

  it('renders total tokens without a price row when the split is unknown (Google)', () => {
    const googleUsage = {
      model: 'gemini-3-pro-deep-research',
      provider: 'google',
      inputTokens: 0,
      outputTokens: 0,
      totalTokens: 84662,
      inputCost: 0,
      outputCost: 0,
    }
    const messages = [{
      id: 'a1',
      role: 'assistant',
      metadata: { usage: googleUsage, createdAt: 'when' },
      parts: [
        { type: 'data-research', data: { provider: 'google' } },
      ],
    }]

    const info = resolveMessageMenuInfo(messages, 'a1')

    expect(info?.tokens).toBe(84662)
    expect(info?.cost).toBeUndefined()
    expect(info?.costToMessage).toBeUndefined()
    expect(info?.chatTotalCost).toBeUndefined()
  })

  it('marks an estimated deep-research cost with the isEstimated flags', () => {
    const researchUsage = {
      model: 'deep-research-preview-04-2026',
      provider: 'google',
      inputTokens: 0,
      outputTokens: 0,
      totalTokens: 1130546,
      outputCost: 2,
      costEstimated: true,
    }
    const messages = [{
      id: 'a1',
      role: 'assistant',
      metadata: { usage: researchUsage, createdAt: 'when' },
      parts: [
        { type: 'data-research', data: { provider: 'google' } },
      ],
    }]

    expect(resolveMessageMenuInfo(messages, 'a1')).toEqual({
      role: 'assistant',
      createdAt: 'when',
      model: 'deep-research-preview-04-2026',
      providerId: 'google',
      providerLabel: 'Google AI Studio',
      providerKind: 'provider',
      usedTools: ['deep_research'],
      tokens: 1130546,
      reasoningTokens: undefined,
      cost: 2,
      costIsEstimated: true,
      costToMessage: 2,
      costToMessageIsEstimated: true,
      chatTotalCost: 2,
      chatTotalCostIsEstimated: true,
    })
  })

  it('mixes an estimated research cost into a real chat total and still flags it as estimated', () => {
    const researchUsage = {
      model: 'deep-research-preview-04-2026',
      provider: 'google',
      inputTokens: 0,
      outputTokens: 0,
      totalTokens: 1130546,
      outputCost: 2,
      costEstimated: true,
    }
    const followUpUsage = {
      model: 'gemini-2.5-flash-lite',
      provider: 'google',
      inputTokens: 5000,
      outputTokens: 3000,
      totalTokens: 8000,
      inputCost: 0.0012251,
      outputCost: 0.0079328,
    }
    const messages = [
      { id: 'a1', role: 'assistant', metadata: { usage: researchUsage } },
      { id: 'u1', role: 'user', metadata: { createdAt: 'follow-up' } },
      { id: 'a2', role: 'assistant', metadata: { usage: followUpUsage } },
    ]

    const info = resolveMessageMenuInfo(messages, 'a2')

    expect(info?.chatTotalCost).toBeCloseTo(2 + 0.0012251 + 0.0079328)
    expect(info?.chatTotalCostIsEstimated).toBe(true)
  })

  it('does not mark chatTotalCost as estimated for a chat with only real costs', () => {
    const messages = [{
      id: 'a1',
      role: 'assistant',
      metadata: { usage: assistantUsage, createdAt: 'when' },
    }]

    const info = resolveMessageMenuInfo(messages, 'a1')

    expect(info?.chatTotalCost).toBe(0.0177)
    expect(info?.chatTotalCostIsEstimated).toBeFalsy()
  })

  it('still reports a genuine zero-token assistant reply without a fallback', () => {
    const usage = {
      model: 'gpt-5.4',
      provider: 'openai',
      inputTokens: 100,
      outputTokens: 0,
      totalTokens: 0,
    }
    const messages = [{
      id: 'a1',
      role: 'assistant',
      metadata: { usage, createdAt: 'when' },
    }]

    expect(resolveMessageMenuInfo(messages, 'a1')?.tokens).toBe(0)
  })
})

describe('resolveMessageMenuInfo blended totalCost', () => {
  const legacyUsage = {
    model: 'openai/gpt-5.4',
    provider: 'legacy-blended',
    inputTokens: 5240,
    outputTokens: 1180,
    totalTokens: 6420,
    totalCost: 0.021,
  }

  it('displays the blended totalCost on the assistant row', () => {
    const messages = [{
      id: 'a1',
      role: 'assistant',
      metadata: { usage: legacyUsage, createdAt: 'when' },
    }]

    const info = resolveMessageMenuInfo(messages, 'a1')

    expect(info?.cost).toBe(0.021)
    expect(info?.costToMessage).toBe(0.021)
    expect(info?.chatTotalCost).toBe(0.021)
  })

  it('does not attribute a separate cost to the paired user message', () => {
    const messages = [
      { id: 'u1', role: 'user', metadata: { createdAt: 'sent' } },
      { id: 'a1', role: 'assistant', metadata: { usage: legacyUsage } },
    ]

    const info = resolveMessageMenuInfo(messages, 'u1')

    expect(info?.cost).toBeUndefined()
    expect(info?.costToMessage).toBeUndefined()
    expect(info?.chatTotalCost).toBe(0.021)
  })

  it('prefers totalCost over an inputCost/outputCost split reported '
    + 'alongside it on the same gateway usage', () => {
    const gatewayUsage = {
      model: 'openai/gpt-5',
      provider: 'openrouter',
      inputTokens: 100,
      outputTokens: 100,
      totalTokens: 200,
      inputCost: 0.01,
      outputCost: 0.02,
      totalCost: 0.05,
    }
    const messages = [{
      id: 'a1',
      role: 'assistant',
      metadata: { usage: gatewayUsage, createdAt: 'when' },
    }]

    const info = resolveMessageMenuInfo(messages, 'a1')

    expect(info?.cost).toBe(0.05)
    expect(info?.costToMessage).toBe(0.05)
    expect(info?.chatTotalCost).toBe(0.05)
  })

  it('sums a blended totalCost alongside a direct-provider outputCost/inputCost turn', () => {
    const directUsage = {
      model: 'gpt-5.4',
      provider: 'openai',
      inputTokens: 100,
      outputTokens: 100,
      totalTokens: 200,
      inputCost: 0.01,
      outputCost: 0.02,
    }
    const messages = [
      { id: 'u1', role: 'user', metadata: { createdAt: 'turn-1-user' } },
      { id: 'a1', role: 'assistant', metadata: { usage: directUsage } },
      { id: 'u2', role: 'user', metadata: { createdAt: 'turn-2-user' } },
      { id: 'a2', role: 'assistant', metadata: { usage: legacyUsage } },
    ]

    const info = resolveMessageMenuInfo(messages, 'a2')

    expect(info?.chatTotalCost).toBeCloseTo(0.01 + 0.02 + 0.021)
  })

  it('leaves inputCost/outputCost-only usage unaffected by the totalCost branch', () => {
    const directUsage = {
      model: 'gpt-5.4',
      provider: 'openai',
      inputTokens: 5240,
      outputTokens: 1180,
      totalTokens: 6420,
      inputCost: 0.0131,
      outputCost: 0.0177,
    }
    const messages = [{
      id: 'a1',
      role: 'assistant',
      metadata: { usage: directUsage, createdAt: 'when' },
    }]

    const info = resolveMessageMenuInfo(messages, 'a1')

    expect(info?.cost).toBe(0.0177)
    expect(info?.costToMessage).toBe(0.0177)
    expect(info?.chatTotalCost).toBe(0.0177)
  })
})

describe('resolveMessageMenuInfo provider display', () => {
  it('resolves a direct-provider message as a provider kind', () => {
    const usage = {
      model: 'gpt-5.4',
      provider: 'openai',
      inputTokens: 100,
      outputTokens: 100,
      totalTokens: 200,
      inputCost: 0.01,
      outputCost: 0.02,
    }
    const messages = [{
      id: 'a1',
      role: 'assistant',
      metadata: { usage, createdAt: 'when' },
    }]

    const info = resolveMessageMenuInfo(messages, 'a1')

    expect(info?.providerId).toBe('openai')
    expect(info?.providerLabel).toBe('OpenAI')
    expect(info?.providerKind).toBe('provider')
  })

  it('does not attribute a provider to a user message', () => {
    const usage = {
      model: 'gpt-5.4',
      provider: 'openai',
      inputTokens: 100,
      outputTokens: 100,
      totalTokens: 200,
      inputCost: 0.01,
      outputCost: 0.02,
    }
    const messages = [
      { id: 'u1', role: 'user', metadata: { createdAt: 'sent' } },
      { id: 'a1', role: 'assistant', metadata: { usage } },
    ]

    const info = resolveMessageMenuInfo(messages, 'u1')

    expect(info?.providerId).toBeUndefined()
    expect(info?.providerLabel).toBeUndefined()
    expect(info?.providerKind).toBeUndefined()
  })

  it('resolves an openrouter-provider message to a real gateway provider '
    + 'row and still reports its cost', () => {
    const usage = {
      model: 'openai/gpt-5',
      provider: 'openrouter',
      inputTokens: 100,
      outputTokens: 100,
      totalTokens: 200,
      totalCost: 0.05,
    }
    const messages = [{
      id: 'a1',
      role: 'assistant',
      metadata: { usage, createdAt: 'when' },
    }]

    const info = resolveMessageMenuInfo(messages, 'a1')

    expect(info?.providerId).toBe('openrouter')
    expect(info?.providerLabel).toBe('OpenRouter')
    expect(info?.providerKind).toBe('gateway')
    expect(info?.cost).toBe(0.05)
  })

  it('degrades an assistant message with a genuinely unrecognizable '
    + 'provider id to no provider row, instead of throwing', () => {
    const usage = {
      model: 'openai/gpt-5',
      provider: 'not-a-real-provider',
      inputTokens: 100,
      outputTokens: 100,
      totalTokens: 200,
      totalCost: 0.05,
    }
    const messages = [{
      id: 'a1',
      role: 'assistant',
      metadata: { usage, createdAt: 'when' },
    }]

    const info = resolveMessageMenuInfo(messages, 'a1')

    expect(info?.providerId).toBeUndefined()
    expect(info?.providerLabel).toBeUndefined()
    expect(info?.providerKind).toBeUndefined()
    expect(info?.cost).toBe(0.05)
  })
})

describe('resolveMessageMenuInfo cumulative cost totals', () => {
  function buildUsage(inputCost: number, outputCost: number) {
    return {
      model: 'gpt-5.4',
      provider: 'openai',
      inputTokens: 100,
      outputTokens: 100,
      totalTokens: 200,
      inputCost,
      outputCost,
    }
  }

  const usage1 = buildUsage(0.01, 0.02)
  const usage2 = buildUsage(0.03, 0.04)
  const usage3 = buildUsage(0.05, 0.06)

  const messages = [
    { id: 'u1', role: 'user', metadata: { createdAt: 'turn-1-user' } },
    { id: 'a1', role: 'assistant', metadata: { usage: usage1 } },
    { id: 'u2', role: 'user', metadata: { createdAt: 'turn-2-user' } },
    { id: 'a2', role: 'assistant', metadata: { usage: usage2 } },
    { id: 'u3', role: 'user', metadata: { createdAt: 'turn-3-user' } },
    { id: 'a3', role: 'assistant', metadata: { usage: usage3 } },
  ]

  const chatTotal = 0.01 + 0.02 + 0.03 + 0.04 + 0.05 + 0.06

  it('accumulates a running total up to each assistant message', () => {
    expect(resolveMessageMenuInfo(messages, 'a1')?.costToMessage)
      .toBe(0.01 + 0.02)
    expect(resolveMessageMenuInfo(messages, 'a2')?.costToMessage)
      .toBe(0.01 + 0.02 + 0.03 + 0.04)
    expect(resolveMessageMenuInfo(messages, 'a3')?.costToMessage)
      .toBe(chatTotal)
  })

  it('includes a user message\'s own turn input in its cumulative total', () => {
    const info = resolveMessageMenuInfo(messages, 'u2')

    expect(info?.cost).toBe(0.03)
    expect(info?.costToMessage).toBe(0.01 + 0.02 + 0.03)
  })

  it('reports the same chat total regardless of the selected message', () => {
    expect(resolveMessageMenuInfo(messages, 'u1')?.chatTotalCost)
      .toBe(chatTotal)
    expect(resolveMessageMenuInfo(messages, 'a2')?.chatTotalCost)
      .toBe(chatTotal)
    expect(resolveMessageMenuInfo(messages, 'u3')?.chatTotalCost)
      .toBe(chatTotal)
  })

  it('makes the last message\'s cumulative total equal the chat total', () => {
    const info = resolveMessageMenuInfo(messages, 'a3')

    expect(info?.costToMessage).toBe(info?.chatTotalCost)
    expect(info?.costToMessage).toBe(chatTotal)
  })
})

describe('addVoiceChatCost', () => {
  it('adds an estimate, and changes nothing without calls', () => {
    const cost = { amount: 0.5, isEstimated: false }

    expect(addVoiceChatCost(cost, 0)).toEqual(cost)
    expect(addVoiceChatCost(null, 0)).toBeUndefined()
    expect(addVoiceChatCost(cost, 0.25))
      .toEqual({ amount: 0.75, isEstimated: true })
    expect(addVoiceChatCost(undefined, 0.25))
      .toEqual({ amount: 0.25, isEstimated: true })
  })

  it('is in the chat total of the message menu only', () => {
    const messages = [
      { id: 'u1', role: 'user', parts: [], metadata: { voiceInput: [] } },
    ] as unknown as Parameters<typeof resolveMessageMenuInfo>[0]
    const info = resolveMessageMenuInfo(messages, 'u1', 0.05)

    expect(info?.chatTotalCost).toBe(0.05)
    expect(info?.chatTotalCostIsEstimated).toBe(true)
    expect(info?.costToMessage).toBeUndefined()
  })
})

describe('getChatTotalCost', () => {
  function buildUsage(overrides: Record<string, unknown> = {}) {
    return {
      model: 'gpt-5.4',
      provider: 'openai',
      inputTokens: 100,
      outputTokens: 100,
      totalTokens: 200,
      inputCost: 0.01,
      outputCost: 0.02,
      ...overrides,
    }
  }

  it('returns undefined for an empty chat', () => {
    expect(getChatTotalCost([])).toBeUndefined()
  })

  it('returns undefined when no message carries usage', () => {
    const messages = [
      { id: 'u1', role: 'user', metadata: { createdAt: 'sent' } },
      { id: 'a1', role: 'assistant', metadata: {} },
    ]

    expect(getChatTotalCost(messages)).toBeUndefined()
  })

  it('sums every turn and is not estimated when all costs are exact', () => {
    const messages = [
      { id: 'u1', role: 'user', metadata: {} },
      { id: 'a1', role: 'assistant', metadata: { usage: buildUsage() } },
      { id: 'u2', role: 'user', metadata: {} },
      {
        id: 'a2',
        role: 'assistant',
        metadata: {
          usage: buildUsage({ inputCost: 0.03, outputCost: 0.04 }),
        },
      },
    ]

    const total = getChatTotalCost(messages)

    expect(total?.amount).toBeCloseTo(0.1)
    expect(total?.isEstimated).toBe(false)
  })

  it('matches the chat total of the message context menu', () => {
    const messages = [
      { id: 'u1', role: 'user', metadata: {} },
      { id: 'a1', role: 'assistant', metadata: { usage: buildUsage() } },
      { id: 'u2', role: 'user', metadata: {} },
      {
        id: 'a2',
        role: 'assistant',
        metadata: {
          usage: buildUsage({ inputCost: 0.05, outputCost: 0.06 }),
        },
      },
    ]

    expect(getChatTotalCost(messages)?.amount)
      .toBe(resolveMessageMenuInfo(messages, 'a2')?.chatTotalCost)
  })

  it('flags the total as estimated when one turn is estimated', () => {
    const messages = [
      { id: 'u1', role: 'user', metadata: {} },
      { id: 'a1', role: 'assistant', metadata: { usage: buildUsage() } },
      { id: 'u2', role: 'user', metadata: {} },
      {
        id: 'a2',
        role: 'assistant',
        metadata: { usage: buildUsage({ costEstimated: true }) },
      },
    ]

    expect(getChatTotalCost(messages)?.isEstimated).toBe(true)
  })

  it('prefers the blended totalCost of a gateway turn', () => {
    const messages = [
      { id: 'u1', role: 'user', metadata: {} },
      {
        id: 'a1',
        role: 'assistant',
        metadata: { usage: buildUsage({ totalCost: 0.5 }) },
      },
    ]

    expect(getChatTotalCost(messages)?.amount).toBe(0.5)
  })

  it('adds the search cost and marks the total estimated', () => {
    const messages = [
      { id: 'u1', role: 'user', metadata: {} },
      {
        id: 'a1',
        role: 'assistant',
        metadata: { usage: buildUsage({ searchCost: 0.014 }) },
      },
    ]

    const total = getChatTotalCost(messages)

    expect(total?.amount).toBeCloseTo(0.01 + 0.02 + 0.014)
    expect(total?.isEstimated).toBe(true)
  })
})

describe('resolveMessageMenuInfo Google Search grounding', () => {
  const assistantUsage = {
    model: 'gpt-5.4',
    provider: 'openai',
    inputTokens: 5240,
    outputTokens: 1180,
    totalTokens: 6420,
    inputCost: 0.0131,
    outputCost: 0.0177,
  }
  const groundedUsage = {
    ...assistantUsage,
    searchUnits: 3,
    searchBillingUnit: 'query' as const,
    searchCost: 0.036,
  }

  it('exposes searchCost, searchUnits, and searchBillingUnit', () => {
    const messages = [{
      id: 'a1',
      role: 'assistant',
      metadata: { usage: groundedUsage },
    }]

    const info = resolveMessageMenuInfo(messages, 'a1')

    expect(info?.searchCost).toBe(0.036)
    expect(info?.searchUnits).toBe(3)
    expect(info?.searchBillingUnit).toBe('query')
  })

  it('excludes searchCost from the current-message cost and leaves it unflagged', () => {
    const messages = [{
      id: 'a1',
      role: 'assistant',
      metadata: { usage: groundedUsage },
    }]

    const info = resolveMessageMenuInfo(messages, 'a1')

    expect(info?.cost).toBe(0.0177)
    expect(info?.costIsEstimated).toBeFalsy()
  })

  it('includes searchCost in the cumulative totals and flags them estimated', () => {
    const messages = [{
      id: 'a1',
      role: 'assistant',
      metadata: { usage: groundedUsage },
    }]

    const info = resolveMessageMenuInfo(messages, 'a1')

    expect(info?.costToMessage).toBeCloseTo(0.0177 + 0.036)
    expect(info?.costToMessageIsEstimated).toBe(true)
    expect(info?.chatTotalCost).toBeCloseTo(0.0177 + 0.036)
    expect(info?.chatTotalCostIsEstimated).toBe(true)
  })

  it('surfaces a count-only search grounding without affecting cost totals', () => {
    const countOnlyUsage = {
      ...assistantUsage,
      searchUnits: 3,
      searchBillingUnit: 'query' as const,
    }
    const messages = [{
      id: 'a1',
      role: 'assistant',
      metadata: { usage: countOnlyUsage },
    }]

    const info = resolveMessageMenuInfo(messages, 'a1')

    expect(info?.searchUnits).toBe(3)
    expect(info?.searchCost).toBeUndefined()
    expect(info?.costToMessage).toBe(0.0177)
    expect(info?.costToMessageIsEstimated).toBeFalsy()
    expect(info?.chatTotalCost).toBe(0.0177)
    expect(info?.chatTotalCostIsEstimated).toBeFalsy()
  })

  it('counts the search cost exactly once, not doubled by a preceding user message', () => {
    const messages = [
      { id: 'u1', role: 'user', metadata: { createdAt: 'first' } },
      { id: 'a1', role: 'assistant', metadata: { usage: groundedUsage } },
    ]

    const info = resolveMessageMenuInfo(messages, 'a1')

    expect(info?.chatTotalCost).toBeCloseTo(0.0131 + 0.0177 + 0.036)
  })

  it('accumulates searchCost even when the token cost is unknown', () => {
    const unknownSplitGroundedUsage = {
      model: 'gemini-3-pro-preview',
      provider: 'google',
      inputTokens: 0,
      outputTokens: 0,
      totalTokens: 6420,
      searchUnits: 3,
      searchBillingUnit: 'query' as const,
      searchCost: 0.036,
    }
    const messages = [{
      id: 'a1',
      role: 'assistant',
      metadata: { usage: unknownSplitGroundedUsage },
    }]

    const info = resolveMessageMenuInfo(messages, 'a1')

    expect(info?.cost).toBeUndefined()
    expect(info?.costToMessage).toBeCloseTo(0.036)
    expect(info?.costToMessageIsEstimated).toBe(true)
    expect(info?.chatTotalCost).toBeCloseTo(0.036)
    expect(info?.chatTotalCostIsEstimated).toBe(true)
  })
})

describe('resolveMessageMenuInfo Anthropic/OpenAI web search', () => {
  it('surfaces searchBillingUnit "search" on an Anthropic assistant message', () => {
    const anthropicWebSearchUsage = {
      model: 'claude-opus-4-6',
      provider: 'anthropic',
      inputTokens: 5240,
      outputTokens: 1180,
      totalTokens: 6420,
      inputCost: 0.0131,
      outputCost: 0.0177,
      searchUnits: 3,
      searchBillingUnit: 'search' as const,
      searchCost: 0.03,
    }
    const messages = [{
      id: 'a1',
      role: 'assistant',
      metadata: { usage: anthropicWebSearchUsage },
    }]

    const info = resolveMessageMenuInfo(messages, 'a1')

    expect(info?.searchCost).toBe(0.03)
    expect(info?.searchUnits).toBe(3)
    expect(info?.searchBillingUnit).toBe('search')
  })

  it('sums searchCost across a chat mixing a Google and an Anthropic message', () => {
    const googleUsage = {
      model: 'gemini-3.8-flash',
      provider: 'google',
      inputTokens: 1000,
      outputTokens: 200,
      totalTokens: 1200,
      inputCost: 0.001,
      outputCost: 0.002,
      searchUnits: 2,
      searchBillingUnit: 'query' as const,
      searchCost: 0.028,
    }
    const anthropicUsage = {
      model: 'claude-opus-4-6',
      provider: 'anthropic',
      inputTokens: 5240,
      outputTokens: 1180,
      totalTokens: 6420,
      inputCost: 0.0131,
      outputCost: 0.0177,
      searchUnits: 3,
      searchBillingUnit: 'search' as const,
      searchCost: 0.03,
    }
    const messages = [
      { id: 'a1', role: 'assistant', metadata: { usage: googleUsage } },
      { id: 'a2', role: 'assistant', metadata: { usage: anthropicUsage } },
    ]

    const info = resolveMessageMenuInfo(messages, 'a2')

    expect(info?.chatTotalCost).toBeCloseTo(
      0.002 + 0.028 + 0.0177 + 0.03,
    )
    expect(info?.chatTotalCostIsEstimated).toBe(true)
  })

  it('reports searchCost and contributes to totals even with an unknown token split', () => {
    const unknownSplitUsage = {
      model: 'gpt-4o',
      provider: 'openai',
      inputTokens: 0,
      outputTokens: 0,
      totalTokens: 900,
      searchUnits: 2,
      searchBillingUnit: 'search' as const,
      searchCost: 0.05,
    }
    const messages = [{
      id: 'a1',
      role: 'assistant',
      metadata: { usage: unknownSplitUsage },
    }]

    const info = resolveMessageMenuInfo(messages, 'a1')

    expect(info?.cost).toBeUndefined()
    expect(info?.searchCost).toBe(0.05)
    expect(info?.costToMessage).toBeCloseTo(0.05)
    expect(info?.costToMessageIsEstimated).toBe(true)
    expect(info?.chatTotalCost).toBeCloseTo(0.05)
    expect(info?.chatTotalCostIsEstimated).toBe(true)
  })
})

describe('resolveMessageMenuInfo searchProvider attribution', () => {
  it('flows searchProvider from MessageUsage to MessageMenuInfo', () => {
    const braveUsage = {
      model: 'claude-opus-4-6',
      provider: 'anthropic',
      inputTokens: 5240,
      outputTokens: 1180,
      totalTokens: 6420,
      inputCost: 0.0131,
      outputCost: 0.0177,
      searchUnits: 2,
      searchBillingUnit: 'search' as const,
      searchCost: 0.02,
      searchProvider: 'brave' as const,
    }
    const messages = [{
      id: 'a1',
      role: 'assistant',
      metadata: { usage: braveUsage },
    }]

    const info = resolveMessageMenuInfo(messages, 'a1')

    expect(info?.searchProvider).toBe('brave')
  })

  it('leaves searchProvider undefined when the usage carries none', () => {
    const legacyGroundedUsage = {
      model: 'gemini-3-pro-preview',
      provider: 'google',
      inputTokens: 5240,
      outputTokens: 1180,
      totalTokens: 6420,
      inputCost: 0.0131,
      outputCost: 0.0177,
      searchUnits: 3,
      searchBillingUnit: 'query' as const,
      searchCost: 0.036,
    }
    const messages = [{
      id: 'a1',
      role: 'assistant',
      metadata: { usage: legacyGroundedUsage },
    }]

    const info = resolveMessageMenuInfo(messages, 'a1')

    expect(info?.searchProvider).toBeUndefined()
  })
})

describe('isExternalWebSearchTool', () => {
  it('matches only the two tools this app resolves on the user\'s own key',
    () => {
      expect(isExternalWebSearchTool('web_search_brave')).toBe(true)
      expect(isExternalWebSearchTool('web_search_exa')).toBe(true)
    })

  it('excludes the native/gateway-bundled web_search, which needs no tool '
    + 'call and no Brave/Exa key', () => {
    expect(isExternalWebSearchTool('web_search')).toBe(false)
    expect(isExternalWebSearchTool('image_generation')).toBe(false)
    expect(isExternalWebSearchTool(undefined)).toBe(false)
  })

  it('is a strict subset of isWebSearchTool', () => {
    const tools = [
      'web_search',
      'web_search_brave',
      'web_search_exa',
      'image_generation',
    ]
    const external = tools.filter(isExternalWebSearchTool)

    expect(external.every(isWebSearchTool)).toBe(true)
    expect(external).toEqual(['web_search_brave', 'web_search_exa'])
  })
})

describe('hasVisibleTextPart', () => {
  it('returns false for a message with no parts', () => {
    expect(hasVisibleTextPart({})).toBe(false)
    expect(hasVisibleTextPart({ parts: [] })).toBe(false)
  })

  it('returns false while only a source-url part has arrived', () => {
    const message = {
      parts: [
        { type: 'source-url', sourceId: 'source-1', url: 'https://a.com' },
      ],
    }

    expect(hasVisibleTextPart(message)).toBe(false)
  })

  it('returns false for a text part that is empty or whitespace-only', () => {
    expect(hasVisibleTextPart({ parts: [{ type: 'text', text: '' }] }))
      .toBe(false)
    expect(hasVisibleTextPart({ parts: [{ type: 'text', text: '   ' }] }))
      .toBe(false)
  })

  it('returns true once a non-empty text part has arrived', () => {
    const message = {
      parts: [
        { type: 'source-url', sourceId: 'source-1', url: 'https://a.com' },
        { type: 'text', text: 'Here is the answer.' },
      ],
    }

    expect(hasVisibleTextPart(message)).toBe(true)
  })
})

describe('hasArtifactPart', () => {
  it('finds a persisted reference or a finished artifact tool part', () => {
    expect(hasArtifactPart({
      parts: [{
        type: 'data-artifact',
        data: { artifactId: 'a', version: 1, kind: 'html', title: 'Quiz' },
      }],
    })).toBe(true)
    expect(hasArtifactPart({
      parts: [{ type: 'tool-create_artifact', state: 'output-available' }],
    })).toBe(true)
    expect(hasArtifactPart({
      parts: [{ type: 'tool-update_artifact', state: 'output-error' }],
    })).toBe(false)
    expect(hasArtifactPart({ parts: [{ type: 'text', text: 'hi' }] }))
      .toBe(false)
    expect(hasArtifactPart({})).toBe(false)
  })
})

describe('hasDocumentPart', () => {
  it('finds a persisted reference or a finished create_document part', () => {
    expect(hasDocumentPart({
      parts: [{
        type: 'data-document',
        data: {
          documentId: 'd1',
          format: 'pdf',
          title: 'Report',
          specVersion: 1,
          status: 'spec_ready',
        },
      }],
    })).toBe(true)
    expect(hasDocumentPart({
      parts: [{ type: 'tool-create_document', state: 'output-available' }],
    })).toBe(true)
  })

  it('ignores unfinished, failed and unrelated parts', () => {
    expect(hasDocumentPart({
      parts: [{ type: 'tool-create_document', state: 'input-streaming' }],
    })).toBe(false)
    expect(hasDocumentPart({
      parts: [{ type: 'tool-create_document', state: 'output-error' }],
    })).toBe(false)
    expect(hasDocumentPart({
      parts: [{ type: 'tool-create_artifact', state: 'output-available' }],
    })).toBe(false)
    expect(hasDocumentPart({ parts: [{ type: 'text', text: 'hi' }] }))
      .toBe(false)
    expect(hasDocumentPart({ parts: [null, 'text'] })).toBe(false)
    expect(hasDocumentPart({})).toBe(false)
  })

  it('does not list documents among the used tools', () => {
    expect(getMessageUsedTools({
      parts: [{ type: 'tool-create_document', state: 'output-available' }],
    })).toEqual([])
  })
})

describe('what was read aloud', () => {
  const readAloud = {
    'grok-tts': {
      route: 'xai' as const,
      characters: 100,
      seconds: 60,
      requests: 2,
      cost: 0.02,
    },
  }

  it('counts for a reply and for the chat, without its own usage', () => {
    const messages = [
      { id: 'u1', role: 'user', parts: [], readAloud },
      { id: 'a1', role: 'assistant', parts: [], readAloud },
    ].map(message => hydrateMessageUsage(message))

    expect(getChatTotalCost(messages))
      .toEqual({ amount: 0.02, isEstimated: true })
    expect(resolveMessageMenuInfo(messages, 'a1')).toMatchObject({
      readAloudCost: 0.02,
      readAloudSeconds: 60,
      readAloudModels: ['grok-tts'],
    })
    expect(resolveMessageMenuInfo(messages, 'u1'))
      .not.toHaveProperty('readAloudCost')
  })
})
