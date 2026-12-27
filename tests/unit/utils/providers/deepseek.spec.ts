import type { Model, Provider } from '#shared/types/providers.d'
import { beforeEach, describe, expect, it, vi } from 'vitest'
import { personalKeyScope } from '~~/server/utils/keys/resolver'

const mocks = vi.hoisted(() => ({
  getModel: vi.fn(),
  getControllerModelId: vi.fn((model: Model) => model.id),
  getDeepSeekWebSearchTools: vi.fn(),
}))

vi.mock('#shared/utils/model', () => ({
  getModel: mocks.getModel,
  getControllerModelId: mocks.getControllerModelId,
}))

vi.mock('../../../../server/utils/providers/deepseek-web-search', () => ({
  getDeepSeekWebSearchTools: mocks.getDeepSeekWebSearchTools,
}))

function createModel(overrides: Partial<Model> = {}): Model {
  return {
    id: 'deepseek-flash',
    name: 'DeepSeek Flash',
    description: 'General-purpose DeepSeek model',
    contextLength: 128_000,
    maxOutputTokens: 8_000,
    price: {
      tokens: 1_000_000,
      input: '0.27',
      output: '1.10',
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
    id: 'deepseek',
    name: 'DeepSeek',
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

async function importUseDeepSeek() {
  const { useDeepSeek } = await import(
    '../../../../server/utils/providers/deepseek'
  )

  return useDeepSeek
}

describe('useDeepSeek reasoning wiring', () => {
  beforeEach(() => {
    vi.resetModules()
    vi.clearAllMocks()
    stubKeyLookup()
  })

  it('enables thinking and forwards a supported level as the effort',
    async () => {
      stubModel(createModel({
        id: 'deepseek-flash',
        reasoning: { mode: 'levels', levels: ['low', 'high'] },
      }))

      const useDeepSeek = await importUseDeepSeek()
      const result = await useDeepSeek(personalKeyScope(1), 'deepseek-flash', [], 'low')

      expect(result.providerOptions).toEqual({
        thinking: { type: 'enabled' },
      })
      expect(result.reasoning).toBe('low')
    })

  it('rounds medium up to high on a low/high model', async () => {
    stubModel(createModel({
      id: 'deepseek-flash',
      reasoning: { mode: 'levels', levels: ['low', 'high'] },
    }))

    const useDeepSeek = await importUseDeepSeek()
    const result = await useDeepSeek(personalKeyScope(1), 'deepseek-flash', [], 'medium')

    expect(result.providerOptions).toEqual({
      thinking: { type: 'enabled' },
    })
    expect(result.reasoning).toBe('high')
  })

  it('explicitly disables thinking and sends no effort for off', async () => {
    stubModel(createModel({
      id: 'deepseek-v4-pro',
      reasoning: { mode: 'levels', levels: ['low', 'high'] },
    }))

    const useDeepSeek = await importUseDeepSeek()
    const result = await useDeepSeek(personalKeyScope(1), 'deepseek-v4-pro', [], 'off')

    expect(result.providerOptions).toEqual({
      thinking: { type: 'disabled' },
    })
    expect(result.reasoning).toBeUndefined()
  })

  it('still sends the thinking flag and no effort for a toggle-mode model',
    async () => {
      stubModel(createModel({
        id: 'deepseek-synthetic-toggle-model',
        reasoning: { mode: 'toggle' },
      }))

      const useDeepSeek = await importUseDeepSeek()
      const enabled = await useDeepSeek(
        personalKeyScope(1),
        'deepseek-synthetic-toggle-model',
        [],
        'medium',
      )

      expect(enabled.providerOptions).toEqual({
        thinking: { type: 'enabled' },
      })
      expect(enabled.reasoning).toBe('medium')
    })

  it('leaves providerOptions empty for a model with no reasoning '
    + 'capability', async () => {
    stubModel(createModel({ id: 'deepseek-synthetic-plain-model' }))

    const useDeepSeek = await importUseDeepSeek()
    const result = await useDeepSeek(
      personalKeyScope(1),
      'deepseek-synthetic-plain-model',
      [],
      'high',
    )

    expect(result.providerOptions).toEqual({})
    expect(result.reasoning).toBeUndefined()
  })
})

describe('useDeepSeek web search tool', () => {
  const searchTools = { tools: { web_search: { description: 'search' } } }

  beforeEach(() => {
    vi.resetModules()
    vi.clearAllMocks()
    stubKeyLookup()
    mocks.getDeepSeekWebSearchTools.mockReturnValue(searchTools)
  })

  it('returns the search tool, built with the decrypted key and logger, '
    + 'when requested and advertised', async () => {
    stubModel(createModel({ tools: ['web_search'] }))

    const logger = { set: vi.fn() }
    const useDeepSeek = await importUseDeepSeek()
    const result = await useDeepSeek(
      personalKeyScope(1),
      'deepseek-flash',
      ['web_search'],
      'off',
      logger,
    )

    expect(result.tools).toBe(searchTools)
    expect(mocks.getDeepSeekWebSearchTools).toHaveBeenCalledWith(
      'decrypted-key',
      undefined,
      logger,
    )
  })

  it('returns no tools when web search was not requested', async () => {
    stubModel(createModel({ tools: ['web_search'] }))

    const useDeepSeek = await importUseDeepSeek()
    const result = await useDeepSeek(personalKeyScope(1), 'deepseek-flash', [], 'off')

    expect(result.tools).toEqual({})
    expect(mocks.getDeepSeekWebSearchTools).not.toHaveBeenCalled()
  })

  it('returns no tools when the model does not advertise web search',
    async () => {
      stubModel(createModel({ tools: [] }))

      const useDeepSeek = await importUseDeepSeek()
      const result = await useDeepSeek(
        personalKeyScope(1),
        'deepseek-flash',
        ['web_search'],
        'off',
      )

      expect(result.tools).toEqual({})
      expect(mocks.getDeepSeekWebSearchTools).not.toHaveBeenCalled()
    })

  it('keeps the title path tool-less even for a search-capable model',
    async () => {
      stubModel(createModel({ tools: ['web_search'] }))

      const useDeepSeek = await importUseDeepSeek()
      const result = await useDeepSeek(personalKeyScope(1), 'deepseek-flash', [], 'off')

      expect(result.tools).toEqual({})
      expect(typeof result.generateChatTitle).toBe('function')
    })
})
