import { beforeEach, describe, expect, it, vi } from 'vitest'
import type { OrganizationFeatureGroupKey } from '#shared/utils/organization-features'
import { listOffOfferTools, readOfferTools } from '#shared/utils/site-offer-tools'
import { keyProviderIdForGateway } from '../../../server/utils/gateways/index'

vi.mock('~~/server/utils/legal/consent', () => {
  return import('../../setup/mocks/legal-consent')
})

const mocks = vi.hoisted(() => ({
  isFeatureOn: true,
  owner: 'site' as 'site' | 'user',
  offOfferTools: [] as string[],
  findKeyPayer: vi.fn(async () => ({
    type: mocks.owner,
    offOfferTools: new Set(mocks.owner === 'site' ? mocks.offOfferTools : []),
  })),
  streamTextOptions: [] as Array<Record<string, any>>,
  toUIMessageStreamOptions: [] as Array<Record<string, any>>,
}))

vi.mock('~~/server/utils/site/free-access', () => ({
  withSiteKeys: vi.fn(async (_event, scope, service) => {
    return mocks.isFeatureOn ? { ...scope, siteService: service } : scope
  }),
}))

vi.mock('~~/server/utils/keys/resolver', async (importOriginal) => {
  return {
    ...await importOriginal<
      typeof import('~~/server/utils/keys/resolver')
    >(),
    findKeyPayer: mocks.findKeyPayer,
  }
})

vi.mock('ai', async (importOriginal) => {
  const actual = await importOriginal<typeof import('ai')>()

  return {
    ...actual,
    createUIMessageStream: ({ execute }: { execute: Function }) => {
      const writer = {
        write: vi.fn(),
        merge: vi.fn(),
      }

      const ready = execute({ writer })

      return {
        writer,
        ready,
      }
    },
    createUIMessageStreamResponse: ({ stream }: { stream: unknown }) => stream,
    streamText: vi.fn((options) => {
      mocks.streamTextOptions.push(options)

      return {
        consumeStream: vi.fn(),
        stream: new ReadableStream({ start(controller) {
          controller.close()
        } }),
      }
    }),
    toUIMessageStream: vi.fn((options) => {
      mocks.toUIMessageStreamOptions.push(options)

      return new ReadableStream({
        start(controller) {
          controller.enqueue({
            type: 'start',
            messageId: options.generateMessageId(),
          })
          controller.enqueue({ type: 'finish' })
          controller.close()
        },
      })
    }),
    smoothStream: vi.fn(() => undefined),
    convertToModelMessages: vi.fn(async (messages: unknown) => messages),
  }
})

vi.mock('evlog', () => ({
  useLogger: () => ({
    set: vi.fn(),
    getContext: () => ({ requestId: 'test-request-id' }),
  }),
  createRequestLogger: () => ({
    set: vi.fn(),
    emit: vi.fn(() => null),
    getContext: () => ({}),
  }),
  log: {
    error: vi.fn(),
    warn: vi.fn(),
    info: vi.fn(),
    debug: vi.fn(),
  },
  createError: (input: {
    status?: number
    message?: string
    why?: string
    fix?: string
    code?: string
    providerRequestId?: string
  }) => {
    const exception = new Error(input.message || 'Error')

    Object.assign(exception, input)

    return exception
  },
}))

vi.mock('~~/server/utils/files/assistant-files', () => ({
  getModelContextFileStorageKeys: vi.fn(() => []),
  getGeneratedImageFileIds: vi.fn(() => []),
  buildModelContextMessages: vi.fn(
    (messages: unknown) => ({ messages, omittedFiles: [] }),
  ),
  sanitizeMessagesForModelContext: vi.fn((messages: unknown) => messages),
  normalizeAssistantMessagePartsForPersistence: vi.fn(
    async (input: { parts: unknown }) => input.parts,
  ),
  isKnownImageGenerationModel: vi.fn(() => true),
  persistGatewayGeneratedImageParts: vi.fn(
    async (input: { parts: unknown }) => ({
      parts: input.parts,
      fileIds: [],
    }),
  ),
  isPersistedOversizedResponseFailureText: vi.fn(() => false),
  stripUndeliveredInlineDataParts: vi.fn((parts: unknown) => parts),
}))

vi.mock('~~/server/utils/projects/memory', () => ({
  markProjectsMemoryStale: vi.fn(async () => undefined),
}))

vi.mock('../../../server/utils/gateways/catalog', () => ({
  findGatewayCatalogModel: vi.fn(async () => ({
    id: 'catalog-model',
    name: 'Catalog model',
    toolCall: true,
  })),
  getCachedGatewayCatalog: vi.fn(async () => []),
  getCachedCloudflareGatewayCatalog: vi.fn(async () => []),
}))

async function getHandler() {
  const module = await import('../../../server/api/v1/chats/[slug]/index.post')

  return module.default
}

function createNewUserMessage(text: string) {
  return {
    id: 'new-message-1',
    role: 'user',
    parts: [{ type: 'text', text }],
  }
}

function createDb(chatMessages: unknown[]) {
  const insertValues = vi.fn()
  const insertGet = vi.fn(async () => ({
    id: 'message-db-id',
    publicId: 'db-generated-public-id',
  }))
  const updateWhere = vi.fn(async () => undefined)
  const updateSet = vi.fn(() => ({ where: updateWhere }))
  const insertCall = vi.fn(() => ({ values: insertValues }))
  const transaction = vi.fn(async (callback) => {
    return await callback({
      insert: insertCall,
      update: vi.fn(() => ({
        set: updateSet,
      })),
    })
  })

  insertValues.mockImplementation(() => ({
    returning: () => ({
      get: insertGet,
    }),
    onConflictDoNothing: () => ({
      returning: () => ({
        get: insertGet,
      }),
    }),
  }))

  return {
    db: {
      query: {
        userSettings: {
          findFirst: vi.fn(async () => ({
            memoryEnabled: false,
            chatSearchEnabled: true,
            memoryIncludeSensitive: false,
            aboutMe: null,
          })),
        },
        chats: {
          findFirst: vi.fn(async () => ({
            id: 'chat-1',
            organizationId: null,
            projectId: null,
            project: null,
            messages: chatMessages,
          })),
        },
        keys: {
          findFirst: vi.fn(async () => ({ apiKey: 'encrypted-key' })),
        },
        messages: {
          findFirst: vi.fn(async () => ({
            usage: {
              model: 'x',
              provider: 'x',
              inputTokens: 0,
              outputTokens: 0,
              totalTokens: 0,
            },
          })),
        },
      },
      insert: insertCall,
      transaction,
      update: vi.fn(() => ({ set: updateSet })),
    },
    insertValues,
    updateSet,
  }
}

const useBuilder = vi.fn(async () => ({
  instance: {},
  tools: {},
  providerOptions: {},
}))

describe('a chat on a key of the site', () => {
  beforeEach(() => {
    vi.resetModules()
    vi.clearAllMocks()
    mocks.streamTextOptions.length = 0
    mocks.toUIMessageStreamOptions.length = 0
    mocks.isFeatureOn = true
    mocks.owner = 'site'
    mocks.offOfferTools = listOffOfferTools(readOfferTools(null))

    vi.stubGlobal('defineEventHandler', (handler: unknown) => handler)
    vi.stubGlobal('getRequestURL', () => {
      return new URL('http://localhost/api/v1/chats/test')
    })
    vi.stubGlobal('createError', (input: {
      statusCode?: number
      statusMessage?: string
    }) => {
      const exception = new Error(input.statusMessage || 'Error')

      Object.assign(exception, input)

      return exception
    })
    vi.stubGlobal('getRouterParams', (
      event: { params: unknown },
    ) => {
      return event.params
    })
    vi.stubGlobal('readValidatedBody', async (
      event: { body: unknown },
      parser: (body: unknown) => unknown,
    ) => {
      return parser(event.body)
    })
    vi.stubGlobal('useUserSession', vi.fn().mockResolvedValue({
      user: { id: '1' },
    }))
    vi.stubGlobal('validateMessageFilePolicy', vi.fn(async () => undefined))
    vi.stubGlobal('convertFilesForAI', vi.fn(async (messages: unknown) => ({
      messages,
      missingFiles: [],
    })))
    vi.stubGlobal('attachCloudflareMeta', vi.fn())
    vi.stubGlobal('getModelCostMap', vi.fn(() => ({})))
    vi.stubGlobal('shipWideEventToAxiom', vi.fn(async () => undefined))
    vi.stubGlobal('useKV', () => ({
      get: vi.fn(async () => null),
      put: vi.fn(async () => undefined),
      delete: vi.fn(async () => undefined),
    }))
    vi.stubGlobal('useDecryptText', vi.fn(async () => 'decrypted-key'))
    vi.stubGlobal('getRequiredModelTools', vi.fn(() => []))
    vi.stubGlobal('buildPersistedAssistantReplayChunks', vi.fn(() => []))
    vi.stubGlobal('sendPushNotificationToUser', vi.fn(async () => undefined))
    vi.stubGlobal('buildVapidSubject', vi.fn(() => 'mailto:test@example.com'))
    vi.stubGlobal('useRuntimeConfig', vi.fn(() => ({ public: {} })))
    vi.stubGlobal('keyProviderIdForGateway', keyProviderIdForGateway)
    vi.stubGlobal('useDb', () => createDb([]).db)
    vi.stubGlobal('useGateway', useBuilder)
    vi.stubGlobal('useAnthropic', useBuilder)
    vi.stubGlobal('useChatProvider', vi.fn(() => ({
      provider: { id: 'anthropic' },
      model: {
        id: 'claude-haiku-4-5',
        name: 'Claude Haiku 4.5',
        tools: ['web_search', 'code_execution'],
        toolCall: true,
        modalities: { input: ['text'], output: ['text'] },
      },
    })))
  })

  function stubReasoningModel() {
    vi.stubGlobal('useChatProvider', vi.fn(() => ({
      provider: { id: 'anthropic' },
      model: {
        id: 'claude-haiku-4-5',
        name: 'Claude Haiku 4.5',
        tools: [],
        toolCall: true,
        reasoning: { mode: 'levels', levels: ['low', 'medium', 'high'] },
        modalities: { input: ['text'], output: ['text'] },
      },
    })))
  }

  async function send(body: Record<string, unknown> = {}) {
    const handler = await getHandler()
    const response = await handler({
      params: { slug: '01ARZ3NDEKTSV4RRFFQ69G5FAV' },
      body: {
        model: 'claude-haiku-4-5',
        tools: [],
        reasoning: 'off',
        messages: [createNewUserMessage('Hello')],
        ...body,
      },
    } as any)

    await response.ready
  }

  it('lets the site pay for the chat model alone', async () => {
    await send()

    expect(mocks.streamTextOptions).toHaveLength(1)
    expect(useBuilder.mock.calls[0]).toContainEqual({
      userId: 1, space: { type: 'personal' }, siteService: 'chat',
    })
    expect(mocks.findKeyPayer).toHaveBeenCalledWith(
      expect.objectContaining({
        provider: 'anthropic', modelId: 'claude-haiku-4-5',
      }),
    )
  })

  it('names a gateway and its model the same way', async () => {
    await send({ gateway: 'openrouter', model: 'anthropic/claude-haiku-4.5' })

    expect(useBuilder.mock.calls[0]).toContainEqual(
      expect.objectContaining({ siteService: 'chat' }),
    )
    expect(mocks.findKeyPayer).toHaveBeenCalledWith(
      expect.objectContaining({
        provider: 'openrouter', modelId: 'anthropic/claude-haiku-4.5',
      }),
    )
  })

  it.each(['web_search', 'code_execution'])(
    'refuses %s before anything is sent or saved',
    async (tool) => {
      await expect(send({ tools: [tool] })).rejects.toMatchObject({
        status: 400, code: 'free-access-tool-off',
      })
      expect(useBuilder).not.toHaveBeenCalled()
      expect(mocks.streamTextOptions).toEqual([])
    },
  )

  it('sends a tool that the offer pays for', async () => {
    mocks.offOfferTools = []
    await send({ tools: ['web_search'] })

    expect(useBuilder.mock.calls[0])
      .toContainEqual(expect.arrayContaining(['web_search']))
    expect(mocks.streamTextOptions).toHaveLength(1)
  })

  it('reasons on High only when the offer pays for it', async () => {
    stubReasoningModel()
    await send({ reasoning: 'high' })
    mocks.offOfferTools = []
    await send({ reasoning: 'high' })
    mocks.owner = 'user'
    await send({ reasoning: 'high' })

    expect(useBuilder.mock.calls.map((call: unknown[]) => call[3]))
      .toEqual(['medium', 'high', 'high'])
  })

  const attachments = {
    skills: {
      type: 'data-skill-invocation',
      data: { skillId: 'skill-1', name: 'style', version: 1 },
    },
    artifacts: {
      type: 'data-artifact-attachment',
      data: { artifactId: 'a-1', version: 1, kind: 'html', title: 'Page' },
    },
  }

  it.each(['skills', 'artifacts'] as const)(
    'refuses what a person attached while %s are off',
    async (key: OrganizationFeatureGroupKey & keyof typeof attachments) => {
      const message = createNewUserMessage('Hello')

      mocks.offOfferTools = [key]

      await expect(send({
        messages: [{
          ...message, parts: [...message.parts, attachments[key]],
        }],
      })).rejects.toMatchObject({
        status: 400,
        code: 'free-access-tool-off',
        why: expect.stringContaining(key),
      })
      expect(useBuilder).not.toHaveBeenCalled()
    },
  )

  it('takes no chat with Google data while Google is off', async () => {
    const { db, insertValues } = createDb([])

    db.query.chats.findFirst.mockImplementation(async () => ({
      id: 'chat-1',
      organizationId: null,
      projectId: null,
      project: null,
      messages: [],
      googleDataAt: new Date(),
    }) as never)
    vi.stubGlobal('useDb', () => db)

    await expect(send()).rejects.toMatchObject({
      status: 400,
      code: 'free-access-tool-off',
      message: 'A free model cannot be used in a chat with Google data',
    })
    expect(insertValues).not.toHaveBeenCalled()
    expect(useBuilder).not.toHaveBeenCalled()
  })

  describe('a new chat whose first message was saved with a tool', () => {
    const firstMessage = {
      id: 'db-user-1',
      publicId: 'new-message-1',
      role: 'user',
      parts: [{ type: 'text', text: 'Hello' }],
      tools: ['web_search', 'web_search_exa'],
      reasoning: 'off',
      createdAt: new Date('2026-12-28T10:00:00Z'),
    }

    function useSavedMessage() {
      const saved = { ...firstMessage }
      const { db, updateSet } = createDb([saved])

      updateSet.mockImplementation(((values: Partial<typeof saved>) => {
        Object.assign(saved, values)

        return { where: vi.fn(async () => undefined) }
      }) as any)
      vi.stubGlobal('useDb', () => db)

      return saved
    }

    const refusal = { status: 400, code: 'free-access-tool-off' }

    it('is refused once, then goes on without the tool', async () => {
      const saved = useSavedMessage()

      await expect(send({ tools: ['web_search'] })).rejects
        .toMatchObject(refusal)
      expect(saved.tools).toEqual(['web_search_exa'])

      saved.tools = []
      await send({ tools: [] })

      expect(mocks.streamTextOptions).toHaveLength(1)
    })

    it('tells it also when the request leaves the saved tool out', async () => {
      useSavedMessage()

      await expect(send({ tools: [] })).rejects.toMatchObject(refusal)
    })

    it('refuses a retry that still asks for the tool', async () => {
      useSavedMessage()

      await expect(send({ tools: ['web_search'] })).rejects
        .toMatchObject(refusal)
      await expect(send({ tools: ['web_search'] })).rejects
        .toMatchObject(refusal)
      expect(mocks.streamTextOptions).toEqual([])
    })

    it('goes on with a new message without the tool', async () => {
      const saved = useSavedMessage()

      await expect(send({ tools: ['web_search'] })).rejects
        .toMatchObject(refusal)

      saved.tools = []
      await send({
        tools: [],
        messages: [{ ...createNewUserMessage('Again'), id: 'new-message-2' }],
      })

      expect(mocks.streamTextOptions).toHaveLength(1)
    })

    it('gives the refused tool back once the person has an own key',
      async () => {
        const saved = useSavedMessage()

        await expect(send({ tools: ['web_search'] })).rejects
          .toMatchObject(refusal)
        saved.tools = []
        mocks.owner = 'user'
        await send({ tools: ['web_search'] })

        expect(useBuilder.mock.calls.at(-1))
          .toContainEqual(expect.arrayContaining(['web_search']))
        expect(mocks.streamTextOptions).toHaveLength(1)
      })

    it('keeps its tools on an own key', async () => {
      const saved = useSavedMessage()

      mocks.owner = 'user'
      saved.tools = ['web_search']
      await send({ tools: [] })

      expect(saved.tools).toEqual(['web_search'])
      expect(mocks.streamTextOptions).toHaveLength(1)
    })
  })

  it('keeps the tools of a person with an own key', async () => {
    mocks.owner = 'user'

    await send({ tools: ['web_search'] })

    expect(mocks.streamTextOptions).toHaveLength(1)
  })

  it('changes nothing while the feature is off', async () => {
    mocks.isFeatureOn = false

    await send({ tools: ['web_search'] })

    expect(useBuilder.mock.calls[0]).toContainEqual({
      userId: 1, space: { type: 'personal' },
    })
    expect(mocks.findKeyPayer).not.toHaveBeenCalled()
  })
})
