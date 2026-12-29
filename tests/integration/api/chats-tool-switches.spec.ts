import { beforeEach, describe, expect, it, vi } from 'vitest'

vi.mock('~~/server/utils/legal/consent', () => {
  return import('../../setup/mocks/legal-consent')
})

const mocks = vi.hoisted(() => ({
  toUIMessageStreamOptions: [] as Array<Record<string, any>>,
  generatedMessageIds: [] as string[],
  uiMessageStreamChunks: null as Array<Record<string, any>> | null,
  streamTextOptions: [] as Array<Record<string, any>>,
  getActiveShareForChat: vi.fn(),
  syncChatShareFiles: vi.fn(),
  policy: vi.fn(),
}))

vi.mock('~~/server/utils/organizations/policy', async (importOriginal) => {
  return {
    ...await importOriginal<
      typeof import('~~/server/utils/organizations/policy')
    >(),
    useOrganizationPolicy: mocks.policy,
  }
})

vi.mock('ai', async (importOriginal) => {
  const actual = await importOriginal<typeof import('ai')>()

  return {
    ...actual,
    readUIMessageStream: (options: Record<string, unknown>) => {
      return actual.readUIMessageStream(options as any)
    },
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
        stream: new ReadableStream({ start(c) {
          c.close()
        } }),
      }
    }),
    toUIMessageStream: vi.fn((options) => {
      mocks.toUIMessageStreamOptions.push(options)
      const generatedMessageId = options.generateMessageId()

      mocks.generatedMessageIds.push(generatedMessageId)

      return new ReadableStream({
        start(controller) {
          const chunks = mocks.uiMessageStreamChunks ?? [
            {
              type: 'start',
              messageId: generatedMessageId,
            },
            {
              type: 'text-start',
              id: 'text-1',
            },
            {
              type: 'text-delta',
              id: 'text-1',
              delta: 'Hi',
            },
            {
              type: 'text-end',
              id: 'text-1',
            },
            {
              type: 'finish',
            },
          ]

          for (const chunk of chunks) {
            controller.enqueue(chunk)
          }

          controller.close()
        },
      })
    }),
    smoothStream: vi.fn(() => undefined),
    convertToModelMessages: vi.fn(async messages => messages),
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
    messages => ({ messages, omittedFiles: [] }),
  ),
  sanitizeMessagesForModelContext: vi.fn(messages => messages),
  normalizeAssistantMessagePartsForPersistence: vi.fn(async (input) => {
    return input.parts
  }),
  isPersistedOversizedResponseFailureText: vi.fn(() => false),
  stripUndeliveredInlineDataParts: vi.fn(parts => parts),
}))

vi.mock('~~/server/utils/chats/share', () => ({
  getActiveShareForChat: mocks.getActiveShareForChat,
  syncChatShareFiles: mocks.syncChatShareFiles,
}))

async function getHandler() {
  const module = await import('../../../server/api/v1/chats/[slug]/index.post')

  return module.default
}

function createMessage(text: string) {
  return {
    id: 'message-1',
    role: 'user',
    parts: [
      {
        type: 'text',
        text,
      },
    ],
  }
}

function createDb(
  keysFindFirst = vi.fn(async () => null),
  savedMessage?: Record<string, unknown>,
) {
  const insertValues = vi.fn()
  const insertGet = vi.fn(async () => ({
    id: 'message-db-id',
    publicId: 'db-generated-public-id',
  }))
  const updateWhere = vi.fn(async () => undefined)
  const updateSet = vi.fn((values: Record<string, unknown>) => {
    Object.assign(savedMessage ?? {}, values)

    return { where: updateWhere }
  })
  const insertCall = vi.fn(() => ({
    values: insertValues,
  }))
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
            messages: savedMessage ? [savedMessage] : [],
          })),
        },
        keys: {
          findFirst: keysFindFirst,
        },
      },
      insert: insertCall,
      transaction,
      update: vi.fn(() => ({
        set: updateSet,
      })),
    },
    insertValues,
  }
}

function createKv() {
  return {
    kv: {
      get: vi.fn(async () => null),
      put: vi.fn(async () => undefined),
      delete: vi.fn(async () => undefined),
    },
  }
}

describe('chats in an organization that turned tools off', () => {
  beforeEach(() => {
    vi.resetModules()
    vi.clearAllMocks()
    mocks.toUIMessageStreamOptions.length = 0
    mocks.generatedMessageIds.length = 0
    mocks.uiMessageStreamChunks = null
    mocks.streamTextOptions.length = 0
    mocks.getActiveShareForChat.mockResolvedValue(null)
    mocks.syncChatShareFiles.mockResolvedValue(undefined)

    vi.stubGlobal('defineEventHandler', (handler: unknown) => handler)
    vi.stubGlobal('getRequestURL', () => {
      return new URL('http://localhost/api/v1/chats/test')
    })
    vi.stubGlobal('createError', (input: {
      statusCode?: number
      statusMessage?: string
      data?: unknown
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
    vi.stubGlobal('convertFilesForAI', vi.fn(async messages => ({
      messages,
      missingFiles: [],
    })))
    vi.stubGlobal('useOpenAI', vi.fn(async () => ({
      instance: {},
      tools: {},
      providerOptions: {},
    })))
    vi.stubGlobal('useDecryptText', vi.fn(async () => 'decrypted-key'))
    vi.stubGlobal('attachCloudflareMeta', vi.fn())
    vi.stubGlobal('getModelCostMap', vi.fn(() => ({})))
    vi.stubGlobal('shipWideEventToAxiom', vi.fn(async () => undefined))
    vi.stubGlobal('useKV', () => createKv().kv)
    vi.stubGlobal('buildVapidSubject', vi.fn((subject: string) => {
      return subject ? `mailto:${subject}` : undefined
    }))
    vi.stubGlobal('sendPushNotificationToUser', vi.fn(async () => undefined))
  })

  function stubToolCallingModel(overrides: Record<string, unknown> = {}) {
    vi.stubGlobal('useChatProvider', vi.fn(() => ({
      provider: { id: 'openai' },
      model: {
        id: 'gpt-5-mini',
        name: 'GPT-5 mini',
        tools: ['web_search', 'image_generation'],
        toolCall: true,
        modalities: { input: ['text'], output: ['text'] },
        ...overrides,
      },
      modelName: 'GPT-5 mini',
    })))
  }

  async function send(
    featureRules: Record<string, 'off'>,
    body: Record<string, unknown> = {},
    siteFeatureRules: Record<string, 'off'> | null = null,
    savedMessage?: Record<string, unknown>,
  ) {
    const { toOrganizationPolicy } = await import(
      '../../../server/utils/organizations/policy'
    )
    const handler = await getHandler()
    const { db, insertValues } = createDb(
      vi.fn(async () => ({ apiKey: 'encrypted-key' })) as never,
      savedMessage,
    )

    mocks.policy.mockResolvedValue(toOrganizationPolicy({
      name: 'Acme',
      featureRules,
      allowedModels: null,
      providerRules: null,
      highestModelPrice: null,
      allowsMemberKeys: true,
      siteFeatureRules,
      suspendedAt: null,
    }))
    vi.stubGlobal('useDb', () => db)

    const response = await handler({
      params: { slug: '01ARZ3NDEKTSV4RRFFQ69G5FAV' },
      body: {
        model: 'gpt-5-mini',
        tools: ['web_search'],
        reasoning: 'high',
        messages: [createMessage('Search the web')],
        ...body,
      },
    } as any)

    await response.ready

    const [, , tools, reasoning] = vi.mocked(useOpenAI).mock.calls.at(-1)!
    const saved = insertValues.mock.calls
      .map(([values]) => values)
      .find(values => values.role === 'user')

    return { tools, reasoning, saved }
  }

  beforeEach(() => {
    stubToolCallingModel({
      reasoning: { mode: 'levels', levels: ['low', 'medium', 'high'] },
    })
  })

  it('changes nothing while everything is on', async () => {
    expect(await send({})).toMatchObject({
      tools: ['web_search'],
      reasoning: 'high',
      saved: { tools: ['web_search'], reasoning: 'high' },
    })
  })

  it.each([
    [['web_search']], [['web_search_brave']], [['web_search_exa']],
  ])('refuses %j before anything is sent', async (tools) => {
    await expect(send({ 'web-search': 'off' }, { tools })).rejects
      .toMatchObject({
        status: 403,
        code: 'organization-feature-off',
        message: 'Acme turned off web search',
      })
    expect(useOpenAI).not.toHaveBeenCalled()
  })

  it('refuses image generation', async () => {
    const tools = ['image_generation']

    expect(await send({ 'web-search': 'off' }, { tools }))
      .toMatchObject({ tools })
    await expect(send({ 'image-generation': 'off' }, { tools })).rejects
      .toMatchObject({ status: 403, code: 'organization-feature-off' })
  })

  it('refuses a saved first message once, then sends it', async () => {
    const saved = {
      id: 'db-user-1',
      publicId: 'message-1',
      role: 'user',
      parts: [{ type: 'text', text: 'Search the web' }],
      tools: ['web_search', 'code_execution'],
      reasoning: 'off',
      createdAt: new Date('2026-12-28T10:00:00Z'),
    }
    const rules = { 'web-search': 'off' } as const

    await expect(send(rules, { tools: [] }, null, saved)).rejects
      .toMatchObject({ status: 403, code: 'organization-feature-off' })
    expect(saved.tools).toEqual(['code_execution'])

    saved.tools = []

    expect(await send(rules, { tools: [] }, null, saved))
      .toMatchObject({ tools: [] })
  })

  it('lowers High to Medium and leaves the other levels', async () => {
    const rules = { 'high-reasoning': 'off' } as const

    expect(await send(rules)).toMatchObject({
      tools: ['web_search'],
      reasoning: 'medium',
      saved: { reasoning: 'medium' },
    })
    expect(await send(rules, { reasoning: 'low' }))
      .toMatchObject({ reasoning: 'low' })
  })

  it('follows what the site admin blocked', async () => {
    const siteRules = {
      'web-search': 'off', 'high-reasoning': 'off',
    } as const

    await expect(send({}, {}, siteRules)).rejects.toMatchObject({ status: 403 })
    expect(await send({}, { tools: [] }, siteRules))
      .toMatchObject({ tools: [], reasoning: 'medium' })
  })

  it('does not send a person to a hidden Create image', async () => {
    const readPrompt = async (rules: Record<string, 'off'>) => {
      await send(rules, { tools: [] })

      return JSON.stringify(mocks.streamTextOptions.at(-1))
    }

    expect(await readPrompt({})).toContain('turn on Create image')

    const prompt = await readPrompt({ 'image-generation': 'off' })

    expect(prompt).toContain('turned off in this organization')
    expect(prompt).not.toContain('turn on Create image')
  })

  it('refuses a model that only makes images', async () => {
    await expect(send({ 'image-generation': 'off' }, {
      model: 'gpt-image-2', tools: [],
    })).rejects.toMatchObject({
      status: 403, message: 'Acme turned off image generation',
    })
  })
})
