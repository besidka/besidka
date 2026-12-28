import { beforeEach, describe, expect, it, vi } from 'vitest'
import { personalKeyScope } from '~~/server/utils/keys/resolver'

vi.mock('evlog', () => ({
  createError: (input: {
    message: string
    status?: number
    why?: string
    fix?: string
  }) => {
    const exception = new Error(input.message)

    Object.assign(exception, input)

    return exception
  },
}))

function stubKeyLookup(apiKey: string | null = 'encrypted-key') {
  vi.stubGlobal('useDb', () => ({
    query: {
      keys: {
        findFirst: vi.fn(async () => (apiKey ? { apiKey } : undefined)),
      },
    },
  }))
  vi.stubGlobal('useDecryptText', vi.fn(async () => 'decrypted-key'))
}

function stubVercelCatalog(models: unknown[]) {
  vi.stubGlobal('useStorage', () => ({
    getItem: vi.fn(async () => null),
    setItem: vi.fn(async () => undefined),
  }))
  vi.stubGlobal('fetch', vi.fn(async () => ({
    ok: true,
    json: async () => ({ data: models }),
  })))
}

async function importVercelGatewayModule() {
  return await import('../../../../server/utils/gateways/vercel')
}

describe('useVercelGateway', () => {
  beforeEach(() => {
    vi.resetModules()
    vi.clearAllMocks()
  })

  it('throws a 401-style error when no key is stored', async () => {
    stubKeyLookup(null)

    const { useVercelGateway } = await importVercelGatewayModule()

    await expect(useVercelGateway(personalKeyScope(1), 'openai/gpt-4o', [], 'off'))
      .rejects.toMatchObject({
        message: 'Vercel AI Gateway API key not found',
        status: 401,
      })
  })

  it('builds an instance and exposes the raw gateway client', async () => {
    stubKeyLookup()

    const { useVercelGateway } = await importVercelGatewayModule()
    const result = await useVercelGateway(personalKeyScope(1), 'openai/gpt-4o', [], 'off')

    expect(result.tools).toEqual({})
    expect(result.providerOptions).toEqual({ gateway: { caching: 'auto' } })
    expect(typeof result.generateChatTitle).toBe('function')
    expect(typeof result.client?.getGenerationInfo).toBe('function')
    expect(result.reasoning).toBeUndefined()

    const instance = result.instance as unknown as { modelId: string }

    expect(instance.modelId).toBe('openai/gpt-4o')
  })

  it('caps maxOutputTokens from the model\'s own catalog entry', async () => {
    stubKeyLookup()
    stubVercelCatalog([
      {
        id: 'openai/gpt-4o',
        name: 'GPT-4o',
        type: 'language',
        max_tokens: 4096,
      },
    ])

    const { useVercelGateway } = await importVercelGatewayModule()
    const result = await useVercelGateway(personalKeyScope(1), 'openai/gpt-4o', [], 'off')

    expect(result.maxOutputTokens).toBe(4096)
  })

  it('leaves maxOutputTokens undefined when the model is not in the '
    + 'catalog', async () => {
    stubKeyLookup()
    stubVercelCatalog([])

    const { useVercelGateway } = await importVercelGatewayModule()
    const result = await useVercelGateway(personalKeyScope(1), 'openai/gpt-4o', [], 'off')

    expect(result.maxOutputTokens).toBeUndefined()
    expect(result.contextLength).toBeUndefined()
    expect(result.catalogMaxOutputTokens).toBeUndefined()
  })

  it('exposes the catalog context window and output limit for the '
    + 'project knowledge budget', async () => {
    stubKeyLookup()
    stubVercelCatalog([
      {
        id: 'openai/gpt-4o',
        name: 'GPT-4o',
        type: 'language',
        context_window: 128000,
        max_tokens: 16384,
      },
    ])

    const { useVercelGateway } = await importVercelGatewayModule()
    const result = await useVercelGateway(personalKeyScope(1), 'openai/gpt-4o', [], 'off')

    expect(result.contextLength).toBe(128000)
    expect(result.catalogMaxOutputTokens).toBe(16384)
    expect(result.maxOutputTokens).toBe(16384)
  })

  it('exposes the catalog toolCall flag for the Brave/Exa send gate',
    async () => {
      stubKeyLookup()
      stubVercelCatalog([
        {
          id: 'openai/gpt-4o',
          name: 'GPT-4o',
          type: 'language',
          tags: ['tool-use'],
        },
        {
          id: 'openai/no-tools',
          name: 'No tools',
          type: 'language',
          tags: [],
        },
      ])

      const { useVercelGateway } = await importVercelGatewayModule()

      expect((await useVercelGateway(personalKeyScope(1), 'openai/gpt-4o', [], 'off'))
        .toolCall).toBe(true)
      expect((await useVercelGateway(personalKeyScope(1), 'openai/no-tools', [], 'off'))
        .toolCall).toBe(false)
    })

  it('leaves toolCall undefined when the model is not in the catalog',
    async () => {
      stubKeyLookup()
      stubVercelCatalog([])

      const { useVercelGateway } = await importVercelGatewayModule()
      const result = await useVercelGateway(personalKeyScope(1), 'openai/gpt-4o', [], 'off')

      expect(result.toolCall).toBeUndefined()
    })

  it('passes the catalog maxOutputTokens through to generateChatTitle',
    async () => {
      stubKeyLookup()
      stubVercelCatalog([
        {
          id: 'openai/gpt-4o',
          name: 'GPT-4o',
          type: 'language',
          max_tokens: 4096,
        },
      ])

      const useChatTitleMock = vi.fn(async () => 'A title')

      vi.stubGlobal('useChatTitle', useChatTitleMock)

      const { useVercelGateway } = await importVercelGatewayModule()
      const result = await useVercelGateway(personalKeyScope(1), 'openai/gpt-4o', [], 'off')

      await result.generateChatTitle('Plan a trip to Kyoto')

      expect(useChatTitleMock).toHaveBeenCalledWith(
        expect.objectContaining({ modelId: 'openai/gpt-4o' }),
        'Plan a trip to Kyoto',
        4096,
        undefined,
      )
    })

  describe('web search requested', () => {
    it('attaches the gateway-executed perplexity search tool, no '
      + 'toolChoice', async () => {
      stubKeyLookup()

      const { useVercelGateway } = await importVercelGatewayModule()
      const result = await useVercelGateway(
        personalKeyScope(1),
        'openai/gpt-4o',
        ['web_search'],
        'off',
      )

      expect(result.tools.toolChoice).toBeUndefined()
      expect(result.tools.tools?.web_search).toMatchObject({
        type: 'provider',
        isProviderExecuted: true,
        id: 'gateway.perplexity_search',
      })
    })

    it('leaves tools empty when web search was not requested', async () => {
      stubKeyLookup()

      const { useVercelGateway } = await importVercelGatewayModule()
      const result = await useVercelGateway(
        personalKeyScope(1),
        'openai/gpt-4o',
        ['image_generation'],
        'off',
      )

      expect(result.tools).toEqual({})
    })
  })

  describe('image generation requested', () => {
    it('needs no special request configuration at all — Gemini *-image '
      + 'models return image content parts from a plain instance built the '
      + 'same way as any other model', async () => {
      stubKeyLookup()

      const { useVercelGateway } = await importVercelGatewayModule()
      const result = await useVercelGateway(
        personalKeyScope(1),
        'google/gemini-3.1-flash-image-preview',
        ['image_generation'],
        'off',
      )

      expect(result.tools).toEqual({})
      expect(result.providerOptions).toEqual({})

      const instance = result.instance as unknown as { modelId: string }

      expect(instance.modelId).toBe('google/gemini-3.1-flash-image-preview')
    })
  })

  describe('reasoning requested', () => {
    it('returns the mapped reasoning effort for the top-level streamText '
      + 'option, with no per-provider providerOptions needed', async () => {
      stubKeyLookup()

      const { useVercelGateway } = await importVercelGatewayModule()
      const result = await useVercelGateway(
        personalKeyScope(1),
        'anthropic/claude-opus-5',
        [],
        'medium',
      )

      expect(result.reasoning).toBe('medium')
      expect(result.providerOptions).toEqual({ gateway: { caching: 'auto' } })
    })

    it('returns undefined for an off request', async () => {
      stubKeyLookup()

      const { useVercelGateway } = await importVercelGatewayModule()
      const result = await useVercelGateway(
        personalKeyScope(1),
        'anthropic/claude-opus-5',
        [],
        'off',
      )

      expect(result.reasoning).toBeUndefined()
    })

    it('names an effort for the chat and the title when high reasoning is off',
      async () => {
        const useChatTitleMock = vi.fn(async () => 'A title')

        stubKeyLookup()
        vi.stubGlobal('useChatTitle', useChatTitleMock)
        stubVercelCatalog([{
          id: 'vendor/thinker',
          name: 'Thinker',
          type: 'language',
          tags: ['reasoning'],
          reasoning_options: [
            { type: 'effort', values: ['low', 'high', 'max'] },
          ],
        }])

        const { useVercelGateway } = await importVercelGatewayModule()
        const send = async (level: 'off' | 'medium') => {
          return await useVercelGateway(
            personalKeyScope(1), 'vendor/thinker', [], level, undefined,
            { offTools: new Set(['high-reasoning'] as const) },
          )
        }

        expect((await send('medium')).reasoning).toBe('low')

        const result = await send('off')

        expect(result.reasoning).toBe('low')

        await result.generateChatTitle('Plan a trip')

        expect(useChatTitleMock).toHaveBeenCalledWith(
          expect.anything(), 'Plan a trip', undefined, 'low',
        )
      })

    it('never returns a reasoning effort when image generation is '
      + 'requested, even at a supported reasoning level — the combination '
      + 'that made Gemini narrate its image generation through '
      + 'reasoning-file parts and overflow D1\'s row size limit', async () => {
      stubKeyLookup()

      const { useVercelGateway } = await importVercelGatewayModule()
      const result = await useVercelGateway(
        personalKeyScope(1),
        'google/gemini-3.1-flash-image-preview',
        ['image_generation'],
        'high',
      )

      expect(result.reasoning).toBeUndefined()
    })
  })
})

describe('useVercelGateway prompt caching', () => {
  beforeEach(() => {
    vi.resetModules()
    vi.clearAllMocks()
  })

  it.each([
    'anthropic/claude-opus-5',
    'openai/gpt-5.4',
    'google/gemini-3.1-pro',
  ])('enables automatic gateway caching for %s', async (modelId) => {
    stubKeyLookup()

    const { useVercelGateway } = await importVercelGatewayModule()
    const result = await useVercelGateway(personalKeyScope(1), modelId, [], 'off')

    expect(result.providerOptions).toEqual({ gateway: { caching: 'auto' } })
  })

  it('keeps gateway caching on when web search is requested', async () => {
    stubKeyLookup()

    const { useVercelGateway } = await importVercelGatewayModule()
    const result = await useVercelGateway(
      personalKeyScope(1),
      'anthropic/claude-opus-5',
      ['web_search'],
      'off',
    )

    expect(result.providerOptions).toEqual({ gateway: { caching: 'auto' } })
  })

  it('never enables gateway caching for image generation', async () => {
    stubKeyLookup()

    const { useVercelGateway } = await importVercelGatewayModule()
    const result = await useVercelGateway(
      personalKeyScope(1),
      'google/gemini-3.1-flash-image-preview',
      ['image_generation'],
      'off',
    )

    expect(result.providerOptions).toEqual({})
  })
})

describe('persistVercelGenerationCost', () => {
  beforeEach(() => {
    vi.resetModules()
    vi.clearAllMocks()
  })

  function createLogger() {
    return { set: vi.fn() }
  }

  it('merges the reported cost into the existing usage row', async () => {
    const updateWhere = vi.fn(async () => undefined)
    const updateSet = vi.fn(() => ({ where: updateWhere }))
    const db = {
      query: {
        messages: {
          findFirst: vi.fn(async () => ({
            usage: {
              model: 'openai/gpt-4o',
              provider: 'vercel-gateway',
              inputTokens: 10,
              outputTokens: 20,
              totalTokens: 30,
            },
          })),
        },
      },
      update: vi.fn(() => ({ set: updateSet })),
    }

    const client = {
      getGenerationInfo: vi.fn(async () => ({ totalCost: 0.0123 })),
    }
    const logger = createLogger()

    const { persistVercelGenerationCost } = await importVercelGatewayModule()

    await persistVercelGenerationCost({
      db: db as any,
      client: client as any,
      generationId: 'gen_123',
      publicId: 'assistant-public-1',
      logger,
    })

    expect(client.getGenerationInfo).toHaveBeenCalledWith({ id: 'gen_123' })
    expect(updateSet).toHaveBeenCalledWith({
      usage: expect.objectContaining({
        totalCost: 0.0123,
        inputTokens: 10,
        outputTokens: 20,
      }),
    })
    expect(logger.set).not.toHaveBeenCalled()
  })

  it('retries while the generation record is not yet available', async () => {
    vi.useFakeTimers()

    const updateSet = vi.fn(() => ({ where: vi.fn(async () => undefined) }))
    const db = {
      query: {
        messages: {
          findFirst: vi.fn(async () => ({
            usage: {
              model: 'x', provider: 'x', inputTokens: 0, outputTokens: 0, totalTokens: 0,
            },
          })),
        },
      },
      update: vi.fn(() => ({ set: updateSet })),
    }

    const client = {
      getGenerationInfo: vi.fn()
        .mockRejectedValueOnce(new Error('not found yet'))
        .mockResolvedValueOnce({ totalCost: 0.05 }),
    }
    const logger = createLogger()

    const { persistVercelGenerationCost } = await importVercelGatewayModule()

    const pending = persistVercelGenerationCost({
      db: db as any,
      client: client as any,
      generationId: 'gen_456',
      publicId: 'assistant-public-2',
      logger,
    })

    await vi.runAllTimersAsync()
    await pending

    expect(client.getGenerationInfo).toHaveBeenCalledTimes(2)
    expect(updateSet).toHaveBeenCalledWith({
      usage: expect.objectContaining({ totalCost: 0.05 }),
    })

    vi.useRealTimers()
  })

  it('logs a non-fatal error instead of throwing when every attempt fails', async () => {
    const db = {
      query: {
        messages: {
          findFirst: vi.fn(async () => ({
            usage: {
              model: 'x', provider: 'x', inputTokens: 0, outputTokens: 0, totalTokens: 0,
            },
          })),
        },
      },
      update: vi.fn(),
    }

    vi.useFakeTimers()

    const client = {
      getGenerationInfo: vi.fn().mockRejectedValue(new Error('gone')),
    }
    const logger = createLogger()

    const { persistVercelGenerationCost } = await importVercelGatewayModule()

    const pending = persistVercelGenerationCost({
      db: db as any,
      client: client as any,
      generationId: 'gen_789',
      publicId: 'assistant-public-3',
      logger,
    })

    await vi.runAllTimersAsync()
    await expect(pending).resolves.toBeUndefined()

    expect(db.update).not.toHaveBeenCalled()
    expect(logger.set).toHaveBeenCalledWith(expect.objectContaining({
      attributes: {
        vercelGenerationCost: {
          error: 'gone',
        },
      },
    }))

    vi.useRealTimers()
  })

  /**
   * The send path now persists Vercel's cost synchronously from
   * `providerMetadata.gateway.cost`, so this background job is a fallback
   * for a response that omits that field. It must therefore cost nothing —
   * not even the generation-info round-trip — on the normal path.
   */
  it('skips the generation-info lookup entirely when the row already '
    + 'carries a totalCost', async () => {
    const db = {
      query: {
        messages: {
          findFirst: vi.fn(async () => ({
            usage: {
              model: 'openai/gpt-4o',
              provider: 'vercel-gateway',
              inputTokens: 10,
              outputTokens: 20,
              totalTokens: 30,
              totalCost: 0.00522065,
            },
          })),
        },
      },
      update: vi.fn(),
    }

    const client = { getGenerationInfo: vi.fn() }
    const logger = createLogger()

    const { persistVercelGenerationCost } = await importVercelGatewayModule()

    await persistVercelGenerationCost({
      db: db as any,
      client: client as any,
      generationId: 'gen_999',
      publicId: 'assistant-public-4',
      logger,
    })

    expect(client.getGenerationInfo).not.toHaveBeenCalled()
    expect(db.update).not.toHaveBeenCalled()
    expect(logger.set).not.toHaveBeenCalled()
  })

  it('no-ops when the message row has no usage to merge into', async () => {
    const updateSet = vi.fn()
    const db = {
      query: {
        messages: {
          findFirst: vi.fn(async () => ({ usage: null })),
        },
      },
      update: vi.fn(() => ({ set: updateSet })),
    }

    const client = {
      getGenerationInfo: vi.fn(async () => ({ totalCost: 0.01 })),
    }
    const logger = createLogger()

    const { persistVercelGenerationCost } = await importVercelGatewayModule()

    await persistVercelGenerationCost({
      db: db as any,
      client: client as any,
      generationId: 'gen_000',
      publicId: 'assistant-public-4',
      logger,
    })

    expect(updateSet).not.toHaveBeenCalled()
  })
})
