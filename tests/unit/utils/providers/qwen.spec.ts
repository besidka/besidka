import type { Model, Provider } from '#shared/types/providers.d'
import { beforeEach, describe, expect, it, vi } from 'vitest'
import { streamText } from 'ai'
import qwenProvider from '../../../../providers/qwen'
import {
  createProviderFetch,
  toResponsesEvents,
} from '../../../setup/helpers/research-providers'
import { personalKeyScope } from '~~/server/utils/keys/resolver'

const mocks = vi.hoisted(() => ({
  getModel: vi.fn(),
  getControllerModelId: vi.fn((model: Model) => model.id),
}))

vi.mock('#shared/utils/model', () => ({
  getModel: mocks.getModel,
  getControllerModelId: mocks.getControllerModelId,
}))

function createModel(overrides: Partial<Model> = {}): Model {
  return {
    id: 'qwen3.7-plus',
    name: 'Qwen3.7 Plus',
    description: 'General-purpose Qwen model',
    contextLength: 1_000_000,
    maxOutputTokens: 65_536,
    price: {
      tokens: 1_000_000,
      input: '0.50',
      output: '3.00',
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
    id: 'qwen',
    name: 'Qwen',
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

async function importUseQwen() {
  const { useQwen } = await import('../../../../server/utils/providers/qwen')

  return useQwen
}

describe('useQwen key lookup', () => {
  beforeEach(() => {
    vi.resetModules()
    vi.clearAllMocks()
    vi.stubGlobal('createError', (input: {
      statusCode?: number
      statusMessage?: string
    }) => {
      const exception = new Error(input.statusMessage || 'Error')

      Object.assign(exception, input)

      return exception
    })
  })

  it('looks the key up under the qwen provider id', async () => {
    const findFirst = vi.fn(async () => ({ apiKey: 'encrypted-key' }))

    vi.stubGlobal('useDb', () => ({ query: { keys: { findFirst } } }))
    vi.stubGlobal('useDecryptText', vi.fn(async () => 'decrypted-key'))
    stubModel(createModel())

    const useQwen = await importUseQwen()

    await useQwen(personalKeyScope(1), 'qwen3.7-plus', [], 'off')

    expect(findFirst).toHaveBeenCalledWith(
      expect.objectContaining({
        where: expect.objectContaining({
          provider: 'qwen',
        }),
      }),
    )
  })

  it('throws a 401-style error when no key is stored', async () => {
    vi.stubGlobal('useDb', () => ({
      query: {
        keys: {
          findFirst: vi.fn(async () => undefined),
        },
      },
    }))
    stubModel(createModel())

    const useQwen = await importUseQwen()

    await expect(useQwen(personalKeyScope(1), 'qwen3.7-plus', [], 'off'))
      .rejects.toMatchObject({
        statusCode: 401,
        statusMessage: 'Qwen API key not found. Please set it up in the settings.',
      })
  })

  it('throws a 400-style error for an unsupported model', async () => {
    stubKeyLookup()
    mocks.getModel.mockReturnValue({
      modelName: 'Select Model',
      model: null,
      provider: null,
    })

    const useQwen = await importUseQwen()

    await expect(useQwen(personalKeyScope(1), 'not-a-model', [], 'off'))
      .rejects.toMatchObject({
        statusCode: 400,
        statusMessage: 'Unsupported model.',
      })
  })
})

describe('useQwen instance shape', () => {
  beforeEach(() => {
    vi.resetModules()
    vi.clearAllMocks()
    stubKeyLookup()
  })

  it('builds an openai-compatible instance against the DashScope '
    + 'international endpoint', async () => {
    stubModel(createModel())

    const useQwen = await importUseQwen()
    const result = await useQwen(personalKeyScope(1), 'qwen3.7-plus', [], 'off')

    const instance = result.instance as unknown as {
      modelId: string
      config: { provider: string, url: (options: { path: string }) => string }
    }

    expect(instance.modelId).toBe('qwen3.7-plus')
    expect(instance.config.provider).toContain('qwen')
    expect(instance.config.url({ path: '/chat/completions' })).toBe(
      'https://dashscope-intl.aliyuncs.com/compatible-mode/v1/chat/completions',
    )
  })

  it('exposes no AI SDK tools even when web search is requested — DashScope '
    + 'web search is a body flag, not a tool declaration', async () => {
    stubModel(createModel({ tools: ['web_search'] }))

    const useQwen = await importUseQwen()
    const result = await useQwen(personalKeyScope(1), 'qwen3.7-plus', ['web_search'], 'off')

    expect(result.tools).toEqual({})
  })

  it('wires generateChatTitle through useChatTitle with the built instance',
    async () => {
      stubModel(createModel())

      const useChatTitleMock = vi.fn(async () => 'A title')

      vi.stubGlobal('useChatTitle', useChatTitleMock)

      const useQwen = await importUseQwen()
      const result = await useQwen(personalKeyScope(1), 'qwen3.7-plus', [], 'off')

      const title = await result.generateChatTitle('Plan a trip to Kyoto')

      expect(title).toBe('A title')
      expect(useChatTitleMock).toHaveBeenCalledWith(
        expect.objectContaining({ modelId: 'qwen3.7-plus' }),
        'Plan a trip to Kyoto',
      )
    })
})

describe('useQwen web search wiring', () => {
  beforeEach(() => {
    vi.resetModules()
    vi.clearAllMocks()
    stubKeyLookup()
  })

  it('sends enable_search with the agent strategy when web search is '
    + 'requested', async () => {
    stubModel(createModel({
      tools: ['web_search'],
      reasoning: undefined,
    }))

    const useQwen = await importUseQwen()
    const result = await useQwen(personalKeyScope(1), 'qwen3.7-plus', ['web_search'], 'off')

    expect(result.providerOptions).toEqual({
      enable_search: true,
      search_options: {
        search_strategy: 'agent',
      },
    })
  })

  it('sends enable_search and enable_thinking together when both are '
    + 'requested', async () => {
    stubModel(createModel({
      tools: ['web_search'],
      reasoning: { mode: 'toggle' },
    }))

    const useQwen = await importUseQwen()
    const result = await useQwen(
      personalKeyScope(1),
      'qwen3.7-plus',
      ['web_search'],
      'medium',
    )

    expect(result.providerOptions).toEqual({
      enable_thinking: true,
      enable_search: true,
      search_options: {
        search_strategy: 'agent',
      },
    })
  })

  it('keeps the thinking toggle off alongside a search request when the '
    + 'requested level is off', async () => {
    stubModel(createModel({
      tools: ['web_search'],
      reasoning: { mode: 'toggle' },
    }))

    const useQwen = await importUseQwen()
    const result = await useQwen(personalKeyScope(1), 'qwen3.7-plus', ['web_search'], 'off')

    expect(result.providerOptions).toEqual({
      enable_thinking: false,
      enable_search: true,
      search_options: {
        search_strategy: 'agent',
      },
    })
  })

  it('sends no search flags when web search is not requested', async () => {
    stubModel(createModel({
      tools: ['web_search'],
      reasoning: undefined,
    }))

    const useQwen = await importUseQwen()
    const result = await useQwen(personalKeyScope(1), 'qwen3.7-plus', [], 'off')

    expect(result.providerOptions).toEqual({})
  })

  const webSearchCatalogModels = qwenProvider.models.filter((model) => {
    return model.tools.includes('web_search')
  })

  it(`covers every catalog-flagged web search model (currently `
    + `${webSearchCatalogModels.length})`, () => {
    expect(webSearchCatalogModels.length).toBeGreaterThan(0)
  })

  it.each(webSearchCatalogModels)(
    'sends enable_search with the agent strategy for catalog model $id',
    async (catalogModel) => {
      stubModel(createModel({
        id: catalogModel.id,
        tools: catalogModel.tools,
        reasoning: catalogModel.reasoning,
        reasoningAlwaysOn: catalogModel.reasoningAlwaysOn,
      }))

      const useQwen = await importUseQwen()
      const result = await useQwen(
        personalKeyScope(1),
        catalogModel.id,
        ['web_search'],
        'off',
      )

      expect(result.providerOptions).toMatchObject({
        enable_search: true,
        search_options: {
          search_strategy: 'agent',
        },
      })
    },
  )

  it('leaves enable_search unset when web search is not requested, using '
    + 'a real catalog model outside the allowlist (qwen3.8-max) as the '
    + 'fixture', async () => {
    const catalogModel = qwenProvider.models.find((model) => {
      return model.id === 'qwen3.8-max'
    })

    expect(catalogModel?.tools).toEqual([])

    stubModel(createModel({
      id: catalogModel?.id,
      tools: catalogModel?.tools,
      reasoning: catalogModel?.reasoning,
    }))

    const useQwen = await importUseQwen()
    const result = await useQwen(personalKeyScope(1), 'qwen3.8-max', [], 'off')

    expect(result.providerOptions).not.toHaveProperty('enable_search')
  })
})

describe('useQwen reasoning wiring', () => {
  beforeEach(() => {
    vi.resetModules()
    vi.clearAllMocks()
    stubKeyLookup()
  })

  it('enables the thinking toggle without setting the top-level reasoning '
    + 'option', async () => {
    stubModel(createModel({
      id: 'qwen3.7-plus',
      reasoning: { mode: 'toggle' },
    }))

    const useQwen = await importUseQwen()
    const result = await useQwen(personalKeyScope(1), 'qwen3.7-plus', [], 'medium')

    expect(result.providerOptions).toEqual({
      enable_thinking: true,
    })
    expect(result.reasoning).toBeUndefined()
  })

  it('disables the thinking toggle when the requested level is off',
    async () => {
      stubModel(createModel({
        id: 'qwen3.7-plus',
        reasoning: { mode: 'toggle' },
      }))

      const useQwen = await importUseQwen()
      const result = await useQwen(personalKeyScope(1), 'qwen3.7-plus', [], 'off')

      expect(result.providerOptions).toEqual({
        enable_thinking: false,
      })
      expect(result.reasoning).toBeUndefined()
    })

  it('leaves providerOptions empty for a model with no reasoning '
    + 'capability', async () => {
    stubModel(createModel({ id: 'qwen3.7-plus', reasoning: undefined }))

    const useQwen = await importUseQwen()
    const result = await useQwen(personalKeyScope(1), 'qwen3.7-plus', [], 'medium')

    expect(result.providerOptions).toEqual({})
    expect(result.reasoning).toBeUndefined()
  })

  it('sends neither enable_thinking nor a top-level reasoning option for a '
    + 'reasoningAlwaysOn model, since the flag only drives the picker UI, '
    + 'not provider wiring', async () => {
    stubModel(createModel({
      id: 'qwq-plus',
      reasoning: undefined,
      reasoningAlwaysOn: true,
    }))

    const useQwen = await importUseQwen()
    const result = await useQwen(personalKeyScope(1), 'qwq-plus', [], 'medium')

    expect(result.providerOptions).toEqual({})
    expect(result.reasoning).toBeUndefined()
  })
})

describe('useQwen effort-level reasoning wiring', () => {
  const levelsReasoning = {
    mode: 'levels' as const,
    levels: ['low', 'medium', 'high'] as ('low' | 'medium' | 'high')[],
  }

  beforeEach(() => {
    vi.resetModules()
    vi.clearAllMocks()
    stubKeyLookup()
  })

  it('sends reasoningEffort none and never enable_thinking when reasoning '
    + 'is off, so a plain chat does not pay for default xhigh thinking',
  async () => {
    stubModel(createModel({
      id: 'qwen3.8-omni-flash',
      reasoning: levelsReasoning,
    }))

    const useQwen = await importUseQwen()
    const result = await useQwen(personalKeyScope(1), 'qwen3.8-omni-flash', [], 'off')

    expect(result.providerOptions).toEqual({ reasoningEffort: 'none' })
    expect(result.providerOptions).not.toHaveProperty('enable_thinking')
    expect(result.reasoning).toBeUndefined()
  })

  it.each(['low', 'medium', 'high'] as const)(
    'forwards the %s level as reasoningEffort without enable_thinking',
    async (level) => {
      stubModel(createModel({
        id: 'qwen3.8-omni-flash',
        reasoning: levelsReasoning,
      }))

      const useQwen = await importUseQwen()
      const result = await useQwen(personalKeyScope(1), 'qwen3.8-omni-flash', [], level)

      expect(result.providerOptions).toEqual({ reasoningEffort: level })
      expect(result.providerOptions).not.toHaveProperty('enable_thinking')
      expect(result.reasoning).toBeUndefined()
    },
  )

  it('sends reasoningEffort together with enable_search and search_options',
    async () => {
      stubModel(createModel({
        id: 'qwen3.8-omni-flash',
        tools: ['web_search'],
        reasoning: levelsReasoning,
      }))

      const useQwen = await importUseQwen()
      const result = await useQwen(
        personalKeyScope(1),
        'qwen3.8-omni-flash',
        ['web_search'],
        'medium',
      )

      expect(result.providerOptions).toEqual({
        reasoningEffort: 'medium',
        enable_search: true,
        search_options: {
          search_strategy: 'agent',
        },
      })
    })

  it('wires the curated qwen3.8-omni-flash catalog entry end to end',
    async () => {
      const catalogModel = qwenProvider.models.find((model) => {
        return model.id === 'qwen3.8-omni-flash'
      })

      expect(catalogModel).toBeDefined()

      stubModel(createModel({
        id: catalogModel?.id,
        tools: catalogModel?.tools,
        reasoning: catalogModel?.reasoning,
      }))

      const useQwen = await importUseQwen()
      const result = await useQwen(
        personalKeyScope(1),
        'qwen3.8-omni-flash',
        ['web_search'],
        'off',
      )

      expect(result.providerOptions).toEqual({
        reasoningEffort: 'none',
        enable_search: true,
        search_options: {
          search_strategy: 'agent',
        },
      })
    })

  it('serializes reasoningEffort into the request body as reasoning_effort',
    async () => {
      stubModel(createModel({
        id: 'qwen3.8-omni-flash',
        reasoning: levelsReasoning,
      }))

      const useQwen = await importUseQwen()
      const result = await useQwen(personalKeyScope(1), 'qwen3.8-omni-flash', [], 'off')
      const instance = result.instance as unknown as {
        getArgs: (options: Record<string, unknown>) => Promise<{
          args: Record<string, unknown>
        }>
      }

      const { args } = await instance.getArgs({
        prompt: [],
        providerOptions: { qwen: result.providerOptions },
      })

      expect(args.reasoning_effort).toBe('none')
      expect(args).not.toHaveProperty('enable_thinking')
    })

  it('titles chats on an effort-level model with minimal reasoning so the '
    + 'xhigh default is not paid for a title', async () => {
    stubModel(createModel({
      id: 'qwen3.8-omni-flash',
      reasoning: levelsReasoning,
    }))

    const useChatTitleMock = vi.fn(async () => 'A title')

    vi.stubGlobal('useChatTitle', useChatTitleMock)

    const useQwen = await importUseQwen()
    const result = await useQwen(personalKeyScope(1), 'qwen3.8-omni-flash', [], 'off')

    await result.generateChatTitle('Plan a trip to Kyoto')

    expect(useChatTitleMock).toHaveBeenCalledWith(
      expect.objectContaining({ modelId: 'qwen3.8-omni-flash' }),
      'Plan a trip to Kyoto',
      undefined,
      'minimal',
    )
  })

  it('keeps toggle models on enable_thinking with no reasoningEffort',
    async () => {
      stubModel(createModel({
        id: 'qwen3-omni-flash',
        reasoning: { mode: 'toggle' },
      }))

      const useQwen = await importUseQwen()
      const result = await useQwen(personalKeyScope(1), 'qwen3-omni-flash', [], 'off')

      expect(result.providerOptions).toEqual({ enable_thinking: false })
      expect(result.providerOptions).not.toHaveProperty('reasoningEffort')
    })

  it('sends no reasoning fields for the no-reasoning omni model',
    async () => {
      stubModel(createModel({
        id: 'qwen-omni-turbo',
        reasoning: undefined,
      }))

      const useQwen = await importUseQwen()
      const result = await useQwen(personalKeyScope(1), 'qwen-omni-turbo', [], 'high')

      expect(result.providerOptions).toEqual({})
      expect(result.reasoning).toBeUndefined()
    })
})

describe('useQwenResponses', () => {
  it.each([
    ['off', 'none'],
    ['low', 'low'],
    ['high', 'high'],
  ] as const)('stores nothing and thinks as asked: %s', async (
    level,
    effort,
  ) => {
    vi.resetModules()
    stubKeyLookup()

    const { useQwenResponses } = await import(
      '../../../../server/utils/providers/qwen'
    )
    const { instance, providerOptions } = await useQwenResponses(
      personalKeyScope(1),
      'qwen4-max',
      level,
    )
    const { fetch, requests } = createProviderFetch(
      toResponsesEvents('qwen4-max', [{ text: 'Hello.' }]),
    )

    vi.stubGlobal('fetch', fetch)

    const text = await streamText({
      model: instance,
      providerOptions,
      instructions: 'Be short.',
      prompt: 'Hi',
    }).text

    vi.unstubAllGlobals()

    expect(text).toBe('Hello.')
    expect(requests).toHaveLength(1)
    expect(requests[0]).toMatchObject({
      url: 'https://dashscope-intl.aliyuncs.com/compatible-mode/v1/responses',
      authorization: 'Bearer decrypted-key',
      body: {
        model: 'qwen4-max',
        store: false,
        reasoning: { effort },
        input: [{ role: 'system' }, { role: 'user' }],
      },
    })
  })
})
