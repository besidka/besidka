import { beforeEach, describe, expect, it, vi } from 'vitest'
import {
  keyProviderIdForGateway,
} from '../../../server/utils/gateways/index'

vi.mock('~~/server/utils/legal/consent', () => {
  return import('../../setup/mocks/legal-consent')
})

const mocks = vi.hoisted(() => ({
  streamTextOptions: [] as Array<Record<string, any>>,
  toUIMessageStreamOptions: [] as Array<Record<string, any>>,
}))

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

function createAssistantFirstHistory() {
  return [{
    id: 1,
    publicId: 'assistant-first-public',
    role: 'assistant' as const,
    parts: [{ type: 'text', text: 'Stored answer' }],
    tools: [] as string[],
    reasoning: 'off' as const,
    createdAt: new Date('2026-08-01T00:00:00.000Z'),
  }]
}

function createUserFirstHistory() {
  return [{
    id: 1,
    publicId: 'user-first-public',
    role: 'user' as const,
    parts: [{ type: 'text', text: 'Original question' }],
    tools: [] as string[],
    reasoning: 'off' as const,
    createdAt: new Date('2026-08-01T00:00:00.000Z'),
  }]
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
  }
}

describe('google leading-assistant placeholder', () => {
  beforeEach(() => {
    vi.resetModules()
    vi.clearAllMocks()
    mocks.streamTextOptions.length = 0
    mocks.toUIMessageStreamOptions.length = 0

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
  })

  function stubGateway() {
    vi.stubGlobal('useChatProvider', vi.fn(() => {
      throw new Error('useChatProvider must not run on the gateway path')
    }))
    vi.stubGlobal('useGateway', vi.fn(async () => ({
      instance: {},
      tools: {},
      providerOptions: {},
      generateChatTitle: vi.fn(),
    })))
  }

  async function runGatewayRequest(
    model: string,
    gateway: 'vercel' | 'openrouter',
    chatMessages: unknown[],
  ) {
    const handler = await getHandler()
    const { db } = createDb(chatMessages)

    vi.stubGlobal('useDb', () => db)
    stubGateway()

    const response = await handler({
      params: { slug: '01ARZ3NDEKTSV4RRFFQ69G5FAV' },
      body: {
        model,
        gateway,
        tools: [],
        reasoning: 'off',
        messages: [createNewUserMessage('Follow-up question')],
      },
    } as any)

    await response.ready

    return mocks.streamTextOptions[0]?.messages as Array<any>
  }

  function stubGoogleProvider() {
    vi.stubGlobal('useChatProvider', vi.fn(() => ({
      provider: { id: 'google' },
      model: {
        id: 'gemini-2.5-flash-lite',
        name: 'Gemini 2.5 Flash Lite',
        tools: [],
        modalities: { input: ['text'], output: ['text'] },
      },
    })))
    vi.stubGlobal('useGoogle', vi.fn(async () => ({
      instance: {},
      tools: {},
      providerOptions: {},
    })))
  }

  function stubOpenAiProvider() {
    vi.stubGlobal('useChatProvider', vi.fn(() => ({
      provider: { id: 'openai' },
      model: {
        id: 'gpt-5-mini',
        tools: [],
        modalities: { input: ['text'], output: ['text'] },
      },
    })))
    vi.stubGlobal('useOpenAI', vi.fn(async () => ({
      instance: {},
      tools: {},
      providerOptions: {},
    })))
  }

  it('prepends a synthetic user placeholder for a Google request when the persisted history starts with an assistant message', async () => {
    const handler = await getHandler()
    const { db } = createDb(createAssistantFirstHistory())

    vi.stubGlobal('useDb', () => db)
    stubGoogleProvider()

    const response = await handler({
      params: { slug: '01ARZ3NDEKTSV4RRFFQ69G5FAV' },
      body: {
        model: 'gemini-2.5-flash-lite',
        tools: [],
        reasoning: 'off',
        messages: [createNewUserMessage('Follow-up question')],
      },
    } as any)

    await response.ready

    const modelMessages = mocks.streamTextOptions[0]?.messages as Array<any>
    const originalMessages = mocks.toUIMessageStreamOptions[0]
      ?.originalMessages as Array<any>

    expect(modelMessages).toHaveLength(3)
    expect(modelMessages[0]).toMatchObject({
      role: 'user',
      parts: [{ type: 'text', text: '(earlier message deleted)' }],
    })
    expect(modelMessages[1]).toMatchObject({
      role: 'assistant',
      parts: [{ type: 'text', text: 'Stored answer' }],
    })
    expect(modelMessages[2]).toMatchObject({
      role: 'user',
      parts: [{ type: 'text', text: 'Follow-up question' }],
    })

    expect(originalMessages).toHaveLength(2)
    expect(originalMessages[0]).toMatchObject({ role: 'assistant' })
    expect(originalMessages).not.toContainEqual(
      expect.objectContaining({
        parts: [{ type: 'text', text: '(earlier message deleted)' }],
      }),
    )
  })

  it('does not prepend a leading placeholder for a Google request when history starts with a user message, but bridges the unanswered turn', async () => {
    const handler = await getHandler()
    const { db } = createDb(createUserFirstHistory())

    vi.stubGlobal('useDb', () => db)
    stubGoogleProvider()

    const response = await handler({
      params: { slug: '01ARZ3NDEKTSV4RRFFQ69G5FAV' },
      body: {
        model: 'gemini-2.5-flash-lite',
        tools: [],
        reasoning: 'off',
        messages: [createNewUserMessage('Follow-up question')],
      },
    } as any)

    await response.ready

    const modelMessages = mocks.streamTextOptions[0]?.messages as Array<any>

    expect(modelMessages).toHaveLength(3)
    expect(modelMessages[0]).toMatchObject({
      role: 'user',
      parts: [{ type: 'text', text: 'Original question' }],
    })
    expect(modelMessages[1]).toMatchObject({
      role: 'assistant',
      parts: [{ type: 'text', text: '(no reply)' }],
    })
    expect(modelMessages[2]).toMatchObject({
      role: 'user',
      parts: [{ type: 'text', text: 'Follow-up question' }],
    })
  })

  it('does not prepend a placeholder for an OpenAI request even when history starts with an assistant message', async () => {
    const handler = await getHandler()
    const { db } = createDb(createAssistantFirstHistory())

    vi.stubGlobal('useDb', () => db)
    stubOpenAiProvider()

    const response = await handler({
      params: { slug: '01ARZ3NDEKTSV4RRFFQ69G5FAV' },
      body: {
        model: 'gpt-5-mini',
        tools: [],
        reasoning: 'off',
        messages: [createNewUserMessage('Follow-up question')],
      },
    } as any)

    await response.ready

    const modelMessages = mocks.streamTextOptions[0]?.messages as Array<any>

    expect(modelMessages).toHaveLength(2)
    expect(modelMessages[0]).toMatchObject({
      role: 'assistant',
      parts: [{ type: 'text', text: 'Stored answer' }],
    })
    expect(modelMessages[1]).toMatchObject({
      role: 'user',
      parts: [{ type: 'text', text: 'Follow-up question' }],
    })
  })

  it('prepends a synthetic user placeholder for a Vercel gateway Gemini request when history starts with an assistant message', async () => {
    const modelMessages = await runGatewayRequest(
      'google/gemini-3.1-flash',
      'vercel',
      createAssistantFirstHistory(),
    )

    expect(modelMessages).toHaveLength(3)
    expect(modelMessages[0]).toMatchObject({
      role: 'user',
      parts: [{ type: 'text', text: '(earlier message deleted)' }],
    })
    expect(modelMessages[1]).toMatchObject({ role: 'assistant' })
    expect(modelMessages[2]).toMatchObject({ role: 'user' })
  })

  it('prepends a synthetic user placeholder for an OpenRouter gateway Gemini request when history starts with an assistant message', async () => {
    const modelMessages = await runGatewayRequest(
      'google/gemini-3.1-flash',
      'openrouter',
      createAssistantFirstHistory(),
    )

    expect(modelMessages).toHaveLength(3)
    expect(modelMessages[0]).toMatchObject({
      role: 'user',
      parts: [{ type: 'text', text: '(earlier message deleted)' }],
    })
  })

  it('does not prepend a placeholder for a Vercel gateway request routed to a non-Google vendor', async () => {
    const modelMessages = await runGatewayRequest(
      'openai/gpt-4o',
      'vercel',
      createAssistantFirstHistory(),
    )

    expect(modelMessages).toHaveLength(2)
    expect(modelMessages[0]).toMatchObject({
      role: 'assistant',
      parts: [{ type: 'text', text: 'Stored answer' }],
    })
    expect(modelMessages[1]).toMatchObject({ role: 'user' })
  })
})
