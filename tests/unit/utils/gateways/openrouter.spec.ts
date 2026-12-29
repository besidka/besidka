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

async function importUseOpenRouterGateway() {
  const { useOpenRouterGateway } = await import(
    '../../../../server/utils/gateways/openrouter'
  )

  return useOpenRouterGateway
}

function readInstanceSettings(instance: unknown) {
  return (instance as unknown as {
    modelId: string
    settings: {
      usage?: { include: boolean }
      plugins?: unknown[]
      reasoning?: { effort?: string }
      extraBody?: Record<string, unknown>
    }
  })
}

type CatalogLookup = (...args: unknown[]) => Promise<unknown>

let findGatewayCatalogModel = vi.fn<CatalogLookup>(async () => undefined)

describe('useOpenRouterGateway', () => {
  beforeEach(() => {
    vi.resetModules()
    vi.clearAllMocks()
    findGatewayCatalogModel = vi.fn<CatalogLookup>(async () => undefined)
    vi.doMock('../../../../server/utils/gateways/catalog', () => ({
      findGatewayCatalogModel: (...args: unknown[]) => {
        return findGatewayCatalogModel(...args)
      },
      getCachedGatewayCatalog: vi.fn(async () => []),
    }))
  })

  it('throws a 401-style error when no key is stored', async () => {
    stubKeyLookup(null)

    const useOpenRouterGateway = await importUseOpenRouterGateway()

    await expect(
      useOpenRouterGateway(personalKeyScope(1), 'anthropic/claude-opus-5', [], 'off'),
    ).rejects.toMatchObject({
      message: 'OpenRouter API key not found',
      status: 401,
    })
  })

  it('builds an instance with usage accounting enabled and no tools', async () => {
    stubKeyLookup()

    const useOpenRouterGateway = await importUseOpenRouterGateway()
    const result = await useOpenRouterGateway(
      personalKeyScope(1),
      'anthropic/claude-opus-5',
      [],
      'off',
    )

    expect(result.tools).toEqual({})
    expect(result.providerOptions).toEqual({
      openrouter: { cacheControl: { type: 'ephemeral' } },
    })
    expect(typeof result.generateChatTitle).toBe('function')

    const instance = readInstanceSettings(result.instance)

    expect(instance.modelId).toBe('anthropic/claude-opus-5')
    expect(instance.settings.usage).toEqual({ include: true })
    expect(instance.settings.plugins).toBeUndefined()
    expect(instance.settings.reasoning).toBeUndefined()
    expect(result.reasoning).toBeUndefined()
  })

  it('never sets maxOutputTokens, so gateway sends stay uncapped', async () => {
    stubKeyLookup()

    const useOpenRouterGateway = await importUseOpenRouterGateway()
    const result = await useOpenRouterGateway(
      personalKeyScope(1),
      'anthropic/claude-opus-5',
      [],
      'off',
    )

    expect(result.maxOutputTokens).toBeUndefined()
  })

  it('wires generateChatTitle through useChatTitle with the built instance', async () => {
    stubKeyLookup()

    const useChatTitleMock = vi.fn(async () => 'A title')

    vi.stubGlobal('useChatTitle', useChatTitleMock)

    const useOpenRouterGateway = await importUseOpenRouterGateway()
    const result = await useOpenRouterGateway(
      personalKeyScope(1),
      'anthropic/claude-opus-5',
      [],
      'off',
    )

    const title = await result.generateChatTitle('Plan a trip to Kyoto')

    expect(title).toBe('A title')
    expect(useChatTitleMock).toHaveBeenCalledWith(
      expect.objectContaining({ modelId: 'anthropic/claude-opus-5' }),
      'Plan a trip to Kyoto',
    )
  })

  describe('web search requested', () => {
    it('sends the universal web plugin on the chat instance, keeping '
      + 'tools empty', async () => {
      stubKeyLookup()

      const useOpenRouterGateway = await importUseOpenRouterGateway()
      const result = await useOpenRouterGateway(
        personalKeyScope(1),
        'openai/gpt-5.4',
        ['web_search'],
        'off',
      )

      const instance = readInstanceSettings(result.instance)

      expect(instance.settings.plugins).toEqual([{ id: 'web' }])
      expect(instance.settings.usage).toEqual({ include: true })
      expect(result.tools).toEqual({})
      expect(result.providerOptions).toEqual({})
    })

    it('never carries the plugin into the title-generation instance, so '
      + 'titles never trigger a second billable search', async () => {
      stubKeyLookup()

      const useChatTitleMock = vi.fn(async () => 'A title')

      vi.stubGlobal('useChatTitle', useChatTitleMock)

      const useOpenRouterGateway = await importUseOpenRouterGateway()
      const result = await useOpenRouterGateway(
        personalKeyScope(1),
        'openai/gpt-5.4',
        ['web_search'],
        'off',
      )

      await result.generateChatTitle('Plan a trip to Kyoto')

      const titleInstance = readInstanceSettings(
        useChatTitleMock.mock.calls[0]?.[0],
      )

      expect(titleInstance.settings.plugins).toBeUndefined()
    })
  })

  describe('reasoning requested', () => {
    it('sets a reasoning.effort chat setting for a supported level', async () => {
      stubKeyLookup()

      const useOpenRouterGateway = await importUseOpenRouterGateway()
      const result = await useOpenRouterGateway(
        personalKeyScope(1),
        'openai/gpt-5.4',
        [],
        'high',
      )

      const instance = readInstanceSettings(result.instance)

      expect(instance.settings.reasoning).toEqual({ effort: 'high' })
      expect(result.reasoning).toBe('high')
    })

    it('sets no reasoning chat setting and returns undefined for off',
      async () => {
        stubKeyLookup()

        const useOpenRouterGateway = await importUseOpenRouterGateway()
        const result = await useOpenRouterGateway(
          personalKeyScope(1),
          'openai/gpt-5.4',
          [],
          'off',
        )

        const instance = readInstanceSettings(result.instance)

        expect(instance.settings.reasoning).toBeUndefined()
        expect(result.reasoning).toBeUndefined()
      })

    it('never carries reasoning into the title-generation instance, so '
      + 'titles never spend extra reasoning tokens', async () => {
      stubKeyLookup()

      const useChatTitleMock = vi.fn(async () => 'A title')

      vi.stubGlobal('useChatTitle', useChatTitleMock)

      const useOpenRouterGateway = await importUseOpenRouterGateway()
      const result = await useOpenRouterGateway(
        personalKeyScope(1),
        'openai/gpt-5.4',
        [],
        'high',
      )

      await result.generateChatTitle('Plan a trip to Kyoto')

      const titleInstance = readInstanceSettings(
        useChatTitleMock.mock.calls[0]?.[0],
      )

      expect(titleInstance.settings.reasoning).toBeUndefined()
    })
  })

  describe('high reasoning off', () => {
    const options = { offTools: new Set(['high-reasoning'] as const) }

    function listModel(reasoning?: Record<string, unknown>) {
      findGatewayCatalogModel = vi.fn<CatalogLookup>(async () => {
        return { id: 'vendor/thinker', name: 'Thinker', reasoning }
      })
    }

    async function send(level: 'off' | 'medium') {
      stubKeyLookup()

      const useChatTitleMock = vi.fn(async () => 'A title')

      vi.stubGlobal('useChatTitle', useChatTitleMock)

      const useOpenRouterGateway = await importUseOpenRouterGateway()
      const result = await useOpenRouterGateway(
        personalKeyScope(1), 'vendor/thinker', [], level, undefined, options,
      )

      await result.generateChatTitle('Plan a trip')

      return {
        chat: readInstanceSettings(result.instance).settings.reasoning,
        title: readInstanceSettings(useChatTitleMock.mock.calls[0]?.[0])
          .settings.reasoning,
      }
    }

    it('sends an effort by name to a model with a high default', async () => {
      listModel({ efforts: ['none', 'low', 'high'], defaultEffort: 'high' })

      expect(await send('off')).toEqual({
        chat: { effort: 'none' }, title: { effort: 'none' },
      })
      expect(await send('medium')).toEqual({
        chat: { effort: 'low' }, title: { effort: 'none' },
      })
    })

    it('sends nothing for off to a model with a lower default', async () => {
      listModel({ efforts: ['low', 'medium', 'high'], defaultEffort: 'medium' })

      expect(await send('off')).toEqual({ chat: undefined, title: undefined })
    })
  })

  describe('image generation requested', () => {
    it('sends modalities: [image, text] via extraBody, keeping tools '
      + 'empty', async () => {
      stubKeyLookup()

      const useOpenRouterGateway = await importUseOpenRouterGateway()
      const result = await useOpenRouterGateway(
        personalKeyScope(1),
        'openai/gpt-5-image',
        ['image_generation'],
        'off',
      )

      const instance = readInstanceSettings(result.instance)

      expect(instance.settings.extraBody).toEqual({
        modalities: ['image', 'text'],
      })
      expect(result.tools).toEqual({})
      expect(result.providerOptions).toEqual({})
    })

    it('leaves extraBody unset when image generation was not requested',
      async () => {
        stubKeyLookup()

        const useOpenRouterGateway = await importUseOpenRouterGateway()
        const result = await useOpenRouterGateway(
          personalKeyScope(1),
          'openai/gpt-5-image',
          [],
          'off',
        )

        const instance = readInstanceSettings(result.instance)

        expect(instance.settings.extraBody).toBeUndefined()
      })

    it('never carries modalities into the title-generation instance, so '
      + 'titles never trigger an unwanted generated image', async () => {
      stubKeyLookup()

      const useChatTitleMock = vi.fn(async () => 'A title')

      vi.stubGlobal('useChatTitle', useChatTitleMock)

      const useOpenRouterGateway = await importUseOpenRouterGateway()
      const result = await useOpenRouterGateway(
        personalKeyScope(1),
        'openai/gpt-5-image',
        ['image_generation'],
        'off',
      )

      await result.generateChatTitle('Plan a trip to Kyoto')

      const titleInstance = readInstanceSettings(
        useChatTitleMock.mock.calls[0]?.[0],
      )

      expect(titleInstance.settings.extraBody).toBeUndefined()
    })

    it('combines with web search on the same send, but never reasoning',
      async () => {
        stubKeyLookup()

        const useOpenRouterGateway = await importUseOpenRouterGateway()
        const result = await useOpenRouterGateway(
          personalKeyScope(1),
          'openai/gpt-5-image',
          ['image_generation', 'web_search'],
          'medium',
        )

        const instance = readInstanceSettings(result.instance)

        expect(instance.settings.extraBody).toEqual({
          modalities: ['image', 'text'],
        })
        expect(instance.settings.plugins).toEqual([{ id: 'web' }])
        expect(instance.settings.reasoning).toBeUndefined()
        expect(result.reasoning).toBeUndefined()
      })

    it('never sends a reasoning setting when image generation is '
      + 'requested, even at a supported reasoning level', async () => {
      stubKeyLookup()

      const useOpenRouterGateway = await importUseOpenRouterGateway()
      const result = await useOpenRouterGateway(
        personalKeyScope(1),
        'openai/gpt-5-image',
        ['image_generation'],
        'high',
      )

      const instance = readInstanceSettings(result.instance)

      expect(instance.settings.reasoning).toBeUndefined()
      expect(result.reasoning).toBeUndefined()
    })
  })

  describe('toolCall resolution', () => {
    async function importWithCatalog(model: unknown) {
      findGatewayCatalogModel = vi.fn<CatalogLookup>(async () => model)

      return {
        useOpenRouterGateway: await importUseOpenRouterGateway(),
        findGatewayCatalogModel,
      }
    }

    it('resolves toolCall from the catalog when an external search tool is '
      + 'requested', async () => {
      stubKeyLookup()

      const {
        useOpenRouterGateway,
        findGatewayCatalogModel,
      } = await importWithCatalog({ id: 'x', toolCall: true })
      const result = await useOpenRouterGateway(
        personalKeyScope(1),
        'anthropic/claude-opus-5',
        ['web_search_brave'],
        'off',
      )

      expect(findGatewayCatalogModel).toHaveBeenCalled()
      expect(result.toolCall).toBe(true)
    })

    it('reports a false toolCall so the send path can reject the search',
      async () => {
        stubKeyLookup()

        const { useOpenRouterGateway } = await importWithCatalog({
          id: 'x',
          toolCall: false,
        })
        const result = await useOpenRouterGateway(
          personalKeyScope(1),
          'anthropic/claude-opus-5',
          ['web_search_exa'],
          'off',
        )

        expect(result.toolCall).toBe(false)
      })

    it('exposes the catalog context window and output limit for the '
      + 'project knowledge budget without capping the send', async () => {
      stubKeyLookup()

      const { useOpenRouterGateway } = await importWithCatalog({
        id: 'x',
        toolCall: true,
        contextLength: 1_000_000,
        maxOutputTokens: 128_000,
      })
      const result = await useOpenRouterGateway(
        personalKeyScope(1),
        'anthropic/claude-opus-5',
        [],
        'off',
      )

      expect(result.contextLength).toBe(1_000_000)
      expect(result.catalogMaxOutputTokens).toBe(128_000)
      expect(result.maxOutputTokens).toBeUndefined()
    })

    it('leaves toolCall undefined on a catalog miss, which the send path '
      + 'also treats as "do not offer Brave/Exa"', async () => {
      stubKeyLookup()

      const { useOpenRouterGateway } = await importWithCatalog(undefined)
      const result = await useOpenRouterGateway(
        personalKeyScope(1),
        'anthropic/claude-opus-5',
        ['web_search_brave'],
        'off',
      )

      expect(result.toolCall).toBeUndefined()
      expect(result.contextLength).toBeUndefined()
      expect(result.catalogMaxOutputTokens).toBeUndefined()
    })

    it('resolves toolCall on a plain send with no tools, so the cross-chat '
      + 'tools can be registered', async () => {
      stubKeyLookup()

      const {
        useOpenRouterGateway,
        findGatewayCatalogModel,
      } = await importWithCatalog({ id: 'x', toolCall: true })
      const result = await useOpenRouterGateway(
        personalKeyScope(1),
        'anthropic/claude-opus-5',
        [],
        'off',
      )

      expect(findGatewayCatalogModel).toHaveBeenCalledTimes(1)
      expect(result.toolCall).toBe(true)
    })

    it('reports a false toolCall on a plain send for a model without tool '
      + 'support', async () => {
      stubKeyLookup()

      const { useOpenRouterGateway } = await importWithCatalog({
        id: 'x',
        toolCall: false,
      })
      const result = await useOpenRouterGateway(
        personalKeyScope(1),
        'anthropic/claude-opus-5',
        [],
        'off',
      )

      expect(result.toolCall).toBe(false)
    })

    it('resolves toolCall on a native web search send too', async () => {
      stubKeyLookup()

      const {
        useOpenRouterGateway,
        findGatewayCatalogModel,
      } = await importWithCatalog({ id: 'x', toolCall: true })
      const result = await useOpenRouterGateway(
        personalKeyScope(1),
        'anthropic/claude-opus-5',
        ['web_search'],
        'off',
      )

      expect(findGatewayCatalogModel).toHaveBeenCalledTimes(1)
      expect(result.toolCall).toBe(true)
    })

    it('forwards the logger to the catalog lookup', async () => {
      stubKeyLookup()

      const logger = { set: vi.fn() }
      const {
        useOpenRouterGateway,
        findGatewayCatalogModel,
      } = await importWithCatalog({ id: 'x', toolCall: true })

      await useOpenRouterGateway(
        personalKeyScope(1),
        'anthropic/claude-opus-5',
        [],
        'off',
        logger,
      )

      expect(findGatewayCatalogModel).toHaveBeenCalledWith(
        expect.any(Function),
        'anthropic/claude-opus-5',
        logger,
      )
    })
  })

  describe('prompt caching', () => {
    it('sends top-level Anthropic cache control for anthropic/ models',
      async () => {
        stubKeyLookup()

        const useOpenRouterGateway = await importUseOpenRouterGateway()
        const result = await useOpenRouterGateway(
          personalKeyScope(1),
          'anthropic/claude-sonnet-5-5',
          ['web_search'],
          'medium',
        )

        expect(result.providerOptions).toEqual({
          openrouter: { cacheControl: { type: 'ephemeral' } },
        })
      })

    it.each([
      'openai/gpt-5.4',
      'google/gemini-3.1-pro',
      'deepseek/deepseek-v4',
      'notanthropic/claude-like',
    ])('sends no cache control for %s', async (modelId) => {
      stubKeyLookup()

      const useOpenRouterGateway = await importUseOpenRouterGateway()
      const result = await useOpenRouterGateway(personalKeyScope(1), modelId, [], 'off')

      expect(result.providerOptions).toEqual({})
    })

    it('sends no cache control for an anthropic/ model when image '
      + 'generation is requested', async () => {
      stubKeyLookup()

      const useOpenRouterGateway = await importUseOpenRouterGateway()
      const result = await useOpenRouterGateway(
        personalKeyScope(1),
        'anthropic/claude-sonnet-5-5',
        ['image_generation'],
        'off',
      )

      expect(result.providerOptions).toEqual({})
    })
  })
})

it('never pays more than the price of the list on a key of the site', async () => {
  const { getOpenRouterMaxPrice } = await import(
    '../../../../server/utils/gateways/openrouter'
  )

  expect(getOpenRouterMaxPrice({ input: '0.0000001', output: '0.0000025' }))
    .toEqual({ prompt: 0.1, completion: 2.5 })
  expect(getOpenRouterMaxPrice(undefined)).toBeNull()
})
