import type { Model, Provider } from '#shared/types/providers.d'
import { beforeEach, describe, expect, it, vi } from 'vitest'
import { generateText } from 'ai'
import { personalKeyScope } from '~~/server/utils/keys/resolver'
import moonshotai from '../../../../providers/moonshotai'

const mocks = vi.hoisted(() => ({
  getModel: vi.fn(),
  getControllerModelId: vi.fn((model: Model) => model.id),
  getMoonshotWebSearchTools: vi.fn(),
}))

vi.mock('#shared/utils/model', () => ({
  getModel: mocks.getModel,
  getControllerModelId: mocks.getControllerModelId,
}))

vi.mock('../../../../server/utils/providers/moonshotai-web-search', () => ({
  getMoonshotWebSearchTools: mocks.getMoonshotWebSearchTools,
}))

function createModel(overrides: Partial<Model> = {}): Model {
  return {
    id: 'kimi-k2.6',
    name: 'Kimi K2.6',
    description: 'General-purpose Moonshot AI model',
    contextLength: 128_000,
    maxOutputTokens: 8_000,
    price: {
      tokens: 1_000_000,
      input: '0.6',
      output: '2.5',
    },
    priceTier: '$',
    modalities: {
      input: ['text'],
      output: ['text'],
    },
    tools: [],
    toolCall: true,
    ...overrides,
  }
}

function createProvider(overrides: Partial<Provider> = {}): Provider {
  return {
    id: 'moonshotai',
    name: 'Moonshot AI',
    models: [],
    ...overrides,
  }
}

function stubModel(model: Model) {
  mocks.getModel.mockReturnValue({
    modelName: model.name,
    model,
    provider: createProvider({ models: [model] }),
  })
}

function stubKeyLookup() {
  vi.stubGlobal('useDb', () => ({
    query: {
      keys: {
        findFirst: vi.fn(async () => ({ apiKey: 'encrypted-key' })),
      },
    },
  }))
  vi.stubGlobal('useDecryptText', vi.fn(async () => 'decrypted-key'))
}

async function importUseMoonshotAi() {
  const { useMoonshotAi } = await import(
    '../../../../server/utils/providers/moonshotai'
  )

  return useMoonshotAi
}

describe('useMoonshotAi reasoning wiring for kimi-k2.6', () => {
  beforeEach(() => {
    vi.resetModules()
    vi.clearAllMocks()
    stubKeyLookup()
  })

  it('enables thinking and never sets the top-level reasoning option', async () => {
    stubModel(createModel({
      id: 'kimi-k2.6',
      reasoning: { mode: 'toggle' },
    }))

    const useMoonshotAi = await importUseMoonshotAi()
    const result = await useMoonshotAi(personalKeyScope(1), 'kimi-k2.6', [], 'medium')

    expect(result.providerOptions).toEqual({
      thinking: { type: 'enabled' },
    })
    expect(result.reasoning).toBeUndefined()
  })

  it('disables thinking and never sets the top-level reasoning option', async () => {
    stubModel(createModel({
      id: 'kimi-k2.6',
      reasoning: { mode: 'toggle' },
    }))

    const useMoonshotAi = await importUseMoonshotAi()
    const result = await useMoonshotAi(personalKeyScope(1), 'kimi-k2.6', [], 'off')

    expect(result.providerOptions).toEqual({
      thinking: { type: 'disabled' },
    })
    expect(result.reasoning).toBeUndefined()
  })
})

describe('useMoonshotAi reasoning wiring for kimi-k3', () => {
  const k3Reasoning = {
    mode: 'levels' as const,
    levels: ['low', 'high'] as ('low' | 'high')[],
    cannotDisable: true as const,
  }

  beforeEach(() => {
    vi.resetModules()
    vi.clearAllMocks()
    stubKeyLookup()
  })

  it.each([
    ['low', 'low'],
    ['high', 'high'],
    ['medium', 'high'],
  ] as const)('maps the %s request to the %s effort without a thinking '
    + 'param', async (requested, expected) => {
    stubModel(createModel({ id: 'kimi-k3', reasoning: k3Reasoning }))

    const useMoonshotAi = await importUseMoonshotAi()
    const result = await useMoonshotAi(personalKeyScope(1), 'kimi-k3', [], requested)

    expect(result.providerOptions).toEqual({})
    expect(result.reasoning).toBe(expected)
  })

  it('resolves off to high because kimi-k3 cannot stop reasoning',
    async () => {
      stubModel(createModel({ id: 'kimi-k3', reasoning: k3Reasoning }))

      const useMoonshotAi = await importUseMoonshotAi()
      const result = await useMoonshotAi(personalKeyScope(1), 'kimi-k3', [], 'off')

      expect(result.providerOptions).toEqual({})
      expect(result.reasoning).toBe('high')
    })
})

describe('useMoonshotAi request for kimi-k3.2-flash', () => {
  beforeEach(() => {
    vi.resetModules()
    vi.clearAllMocks()
    stubKeyLookup()
  })

  /**
   * The installed `@ai-sdk/moonshotai` does not list this model, so these
   * tests read the body that really goes out: `reasoning_effort` with a
   * curated level, and no `thinking`, which Moonshot does not support here.
   */
  it.each([
    ['low', 'low'],
    ['medium', 'high'],
    ['high', 'high'],
    ['off', 'high'],
  ] as const)('sends the %s request as effort %s without thinking', async (
    requested,
    expected,
  ) => {
    const curated = moonshotai.models.find((model) => {
      return model.id === 'kimi-k3.2-flash'
    })!

    stubModel(createModel({ id: curated.id, reasoning: curated.reasoning }))

    const fetchMock = vi.fn(async (_url: string, _init: RequestInit) => {
      return Response.json({
        id: 'completion-1',
        choices: [{
          index: 0,
          message: { role: 'assistant', content: 'Hi' },
          finish_reason: 'stop',
        }],
        usage: { prompt_tokens: 1, completion_tokens: 1 },
      })
    })

    vi.stubGlobal('fetch', fetchMock)

    const useMoonshotAi = await importUseMoonshotAi()
    const { instance, reasoning, providerOptions } = await useMoonshotAi(
      personalKeyScope(1),
      curated.id,
      [],
      requested,
    )

    await generateText({
      model: instance,
      prompt: 'Hello',
      reasoning,
      providerOptions: { moonshotai: providerOptions },
    })

    const body = JSON.parse(String(fetchMock.mock.calls[0]![1].body))

    expect(body.model).toBe('kimi-k3.2-flash')
    expect(body.reasoning_effort).toBe(expected)
    expect(body).not.toHaveProperty('thinking')
    expect(body).not.toHaveProperty('temperature')
  })
})

describe('useMoonshotAi reasoning wiring for kimi-k2.7-code and '
  + 'kimi-k2.7-code-highspeed', () => {
  beforeEach(() => {
    vi.resetModules()
    vi.clearAllMocks()
    stubKeyLookup()
  })

  it.each([
    'kimi-k2.7-code',
    'kimi-k2.7-code-highspeed',
  ])('sends neither thinking nor reasoning_effort for %s, which does not '
    + 'accept a disable/enable toggle at all', async (id) => {
    stubModel(createModel({ id, reasoningAlwaysOn: true }))

    const useMoonshotAi = await importUseMoonshotAi()
    const result = await useMoonshotAi(personalKeyScope(1), id, [], 'medium')

    expect(result.providerOptions).toEqual({})
    expect(result.providerOptions).not.toHaveProperty('thinking')
    expect(result.providerOptions).not.toHaveProperty('reasoning_effort')
    expect(result.reasoning).toBeUndefined()
  })
})

describe('useMoonshotAi web search wiring', () => {
  beforeEach(() => {
    vi.resetModules()
    vi.clearAllMocks()
    stubKeyLookup()
  })

  it('exposes no tools when web search is not requested', async () => {
    stubModel(createModel({ id: 'kimi-k2.6', tools: ['web_search'] }))

    const useMoonshotAi = await importUseMoonshotAi()
    const result = await useMoonshotAi(personalKeyScope(1), 'kimi-k2.6', [], 'off')

    expect(result.tools).toEqual({})
    expect(mocks.getMoonshotWebSearchTools).not.toHaveBeenCalled()
  })

  it('builds the Formula-API search tool with the user\'s decrypted key '
    + 'when web search is requested', async () => {
    stubModel(createModel({ id: 'kimi-k2.6', tools: ['web_search'] }))
    mocks.getMoonshotWebSearchTools.mockResolvedValue({
      tools: { web_search: { description: 'stub tool' } },
    })

    const useMoonshotAi = await importUseMoonshotAi()
    const result = await useMoonshotAi(
      personalKeyScope(1),
      'kimi-k2.6',
      ['web_search'],
      'off',
    )

    expect(mocks.getMoonshotWebSearchTools).toHaveBeenCalledWith(
      'decrypted-key',
      undefined,
    )
    expect(result.tools).toEqual({
      tools: { web_search: { description: 'stub tool' } },
    })
  })

  it('threads the caller\'s logger through to getMoonshotWebSearchTools, '
    + 'for cache-degradation telemetry', async () => {
    stubModel(createModel({ id: 'kimi-k2.6', tools: ['web_search'] }))
    mocks.getMoonshotWebSearchTools.mockResolvedValue({
      tools: { web_search: { description: 'stub tool' } },
    })

    const logger = { set: () => {} }
    const useMoonshotAi = await importUseMoonshotAi()

    await useMoonshotAi(personalKeyScope(1), 'kimi-k2.6', ['web_search'], 'off', logger)

    expect(mocks.getMoonshotWebSearchTools).toHaveBeenCalledWith(
      'decrypted-key',
      logger,
    )
  })

  it('builds the Formula-API search tool for kimi-k3 too', async () => {
    stubModel(createModel({ id: 'kimi-k3', tools: ['web_search'] }))
    mocks.getMoonshotWebSearchTools.mockResolvedValue({
      tools: { web_search: { description: 'stub tool' } },
    })

    const useMoonshotAi = await importUseMoonshotAi()
    const result = await useMoonshotAi(
      personalKeyScope(1),
      'kimi-k3',
      ['web_search'],
      'off',
    )

    expect(mocks.getMoonshotWebSearchTools).toHaveBeenCalledWith(
      'decrypted-key',
      undefined,
    )
    expect(result.tools).toEqual({
      tools: { web_search: { description: 'stub tool' } },
    })
  })
})
