import { beforeEach, describe, expect, it, vi } from 'vitest'

vi.mock('~~/server/utils/legal/consent', () => {
  return import('../../setup/mocks/legal-consent')
})

const mocks = vi.hoisted(() => ({
  usage: {
    inputTokens: 10,
    outputTokens: 20,
    totalTokens: 30,
  } as Record<string, unknown>,
  convertFilesForAI: vi.fn(),
  getOwnedFilesByStorageKeys: vi.fn(),
  previousMessages: [] as Array<Record<string, unknown>>,
  googleDataAt: null as Date | null,
}))

function createMockUIMessageStream(messageId: string) {
  return new ReadableStream({
    start(controller) {
      controller.enqueue({ type: 'start', messageId })
      controller.enqueue({ type: 'finish' })
      controller.close()
    },
  })
}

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

      return { writer, ready }
    },
    createUIMessageStreamResponse: ({ stream }: { stream: unknown }) => stream,
    streamText: vi.fn((options: Record<string, any>) => {
      options.onEnd?.({
        usage: mocks.usage,
        providerMetadata: undefined,
        steps: [],
      })

      return {
        consumeStream: vi.fn(),
        stream: new ReadableStream({ start(c) {
          c.close()
        } }),
        usage: Promise.resolve(mocks.usage),
        steps: Promise.resolve([]),
        finalStep: Promise.resolve({}),
      }
    }),
    toUIMessageStream: vi.fn((options) => {
      options.messageMetadata?.({
        part: { type: 'finish', totalUsage: mocks.usage },
      })

      return createMockUIMessageStream(options.generateMessageId())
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
  }) => {
    const exception = new Error(input.message || 'Error')

    Object.assign(exception, input)

    return exception
  },
}))

vi.mock('~~/server/utils/files/persist-file', () => ({
  persistFile: vi.fn(),
}))

vi.mock('~~/server/utils/files/assistant-files', async (importOriginal) => {
  const actual = await importOriginal<
    typeof import('~~/server/utils/files/assistant-files')
  >()

  return {
    ...actual,
    getGeneratedImageFileIds: vi.fn(() => []),
    normalizeAssistantMessagePartsForPersistence: vi.fn(
      async (input: { parts: unknown }) => input.parts,
    ),
  }
})

vi.mock('~~/server/utils/files/file-governance', async (importOriginal) => {
  const actual = await importOriginal<
    typeof import('~~/server/utils/files/file-governance')
  >()

  return {
    ...actual,
    validateMessageFilePolicy: vi.fn(async () => undefined),
    getOwnedFilesByStorageKeys: mocks.getOwnedFilesByStorageKeys,
  }
})

vi.mock('~~/server/utils/projects/memory', () => ({
  markProjectsMemoryStale: vi.fn(async () => undefined),
}))

const carriedStorageKey = 'carried-image.png'
const carriedFileSize = 1024

function createChatsFindFirst() {
  return vi.fn(async () => ({
    id: 'chat-1',
    organizationId: null,
    projectId: null,
    project: null,
    googleDataAt: mocks.googleDataAt,
    messages: mocks.previousMessages,
  }))
}

function createDb() {
  const insertGet = vi.fn(async () => ({
    id: 'message-db-id',
    publicId: 'db-generated-public-id',
  }))
  const insertValues = vi.fn(() => ({
    returning: () => ({ get: insertGet }),
    onConflictDoNothing: () => ({
      returning: () => ({ get: insertGet }),
    }),
  }))
  const updateWhere = vi.fn(async () => undefined)

  return {
    query: {
      userSettings: {
        findFirst: vi.fn(async () => ({
          memoryEnabled: false,
          chatSearchEnabled: true,
          memoryIncludeSensitive: false,
          aboutMe: null,
        })),
      },
      chats: { findFirst: createChatsFindFirst() },
      keys: {
        findFirst: vi.fn(async () => ({ apiKey: 'encrypted-key' })),
      },
      messages: { findFirst: vi.fn(async () => undefined) },
    },
    insert: vi.fn(() => ({ values: insertValues })),
    update: vi.fn(() => ({ set: vi.fn(() => ({ where: updateWhere })) })),
  }
}

function createEarlierUserMessageRow() {
  return {
    id: 1,
    publicId: 'user-public-0',
    role: 'user',
    parts: [
      { type: 'text', text: 'Look at this picture' },
      {
        type: 'file',
        mediaType: 'image/png',
        filename: 'picture.png',
        url: `/files/${carriedStorageKey}`,
      },
    ],
    tools: [],
    reasoning: 'off',
    createdAt: new Date(),
  }
}

function createBody(overrides: Record<string, unknown> = {}) {
  return {
    model: 'gpt-5-mini',
    tools: [],
    reasoning: 'off',
    messages: [{
      id: 'user-public-1',
      role: 'user',
      parts: [{ type: 'text', text: 'And now?' }],
    }],
    ...overrides,
  }
}

function stubDirectProvider(inputModalities: string[]) {
  vi.stubGlobal('useChatProvider', vi.fn(() => ({
    provider: { id: 'openai' },
    model: {
      id: 'gpt-5-mini',
      name: 'GPT-5 mini',
      tools: [],
      modalities: { input: inputModalities, output: ['text'] },
    },
  })))
  vi.stubGlobal('useOpenAI', vi.fn(async () => ({
    instance: {},
    imageModel: {},
    imageModelId: 'gpt-image-2',
    tools: {},
    providerOptions: {},
  })))
  vi.stubGlobal('useGateway', vi.fn(() => {
    throw new Error('useGateway must not run for a direct-provider send')
  }))
}

async function runHandler(body: Record<string, unknown>) {
  const module = await import(
    '../../../server/api/v1/chats/[slug]/index.post'
  )

  vi.stubGlobal('useDb', () => createDb())

  const result = await (module.default as any)({
    params: { slug: '01ARZ3NDEKTSV4RRFFQ69G5FAV' },
    body,
  })

  await result.ready
}

function getEarlierUserParts() {
  const [messages] = mocks.convertFilesForAI.mock.calls[0] ?? []
  const earlierUserMessage = (messages as Array<Record<string, any>>)
    .find(message => message.id === 'user-public-0')

  return earlierUserMessage?.parts as Array<Record<string, unknown>>
}

describe('carried files in the chat route', () => {
  beforeEach(() => {
    vi.resetModules()
    vi.clearAllMocks()
    mocks.previousMessages = [createEarlierUserMessageRow()]
    mocks.googleDataAt = null
    mocks.getOwnedFilesByStorageKeys.mockResolvedValue(new Map([[
      carriedStorageKey,
      { id: 'file-1', storageKey: carriedStorageKey, size: carriedFileSize },
    ]]))
    mocks.convertFilesForAI.mockImplementation(async (messages: unknown) => ({
      messages,
      missingFiles: [],
    }))

    vi.stubGlobal('defineEventHandler', (handler: unknown) => handler)
    vi.stubGlobal('getRequestURL', () => {
      return new URL('http://localhost/api/v1/chats/test')
    })
    vi.stubGlobal('createError', (input: {
      statusCode?: number
      statusMessage?: string
      status?: number
      message?: string
    }) => {
      const exception = new Error(
        input.statusMessage || input.message || 'Error',
      )

      Object.assign(exception, {
        statusCode: input.statusCode ?? input.status,
        ...input,
      })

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
    vi.stubGlobal(
      'useUserSession',
      vi.fn().mockResolvedValue({ user: { id: '7' } }),
    )
    vi.stubGlobal('convertFilesForAI', mocks.convertFilesForAI)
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
    vi.stubGlobal('keyProviderIdForGateway', vi.fn((gatewayId: string) => {
      return gatewayId === 'openrouter' ? 'openrouter' : `${gatewayId}-gateway`
    }))
    vi.stubGlobal('readOpenRouterCost', vi.fn(() => undefined))
    vi.stubGlobal('readVercelGatewayCost', vi.fn(() => undefined))
    vi.stubGlobal('readVercelGenerationId', vi.fn(() => undefined))
  })

  it('sends an earlier image to a direct vision model', async () => {
    stubDirectProvider(['text', 'image'])

    await runHandler(createBody())

    expect(getEarlierUserParts()).toContainEqual({
      type: 'file',
      mediaType: 'image/png',
      filename: 'picture.png',
      url: `/files/${carriedStorageKey}`,
    })
  })

  it('omits an earlier image after switching to a text-only model', async () => {
    stubDirectProvider(['text'])

    await runHandler(createBody())

    expect(getEarlierUserParts()).toEqual([
      { type: 'text', text: 'Look at this picture' },
      {
        type: 'text',
        text: 'Previously attached file omitted from model context: picture.png.',
      },
    ])
  })

  it('tells the model the file_id of a file an earlier reply made, and '
    + 'only for the user\'s own assistant files', async () => {
    const outputKey = 'timesheet-fixed.xlsx'
    const foreignKey = 'someone-elses.xlsx'
    const xlsxType = 'application/vnd.openxmlformats-officedocument.'
      + 'spreadsheetml.sheet'

    mocks.previousMessages = [
      createEarlierUserMessageRow(),
      {
        id: 2,
        publicId: 'assistant-public-1',
        role: 'assistant',
        parts: [
          { type: 'text', text: 'Here is the corrected file.' },
          {
            type: 'file',
            mediaType: xlsxType,
            filename: 'Timesheet_fixed.xlsx',
            url: `/files/${outputKey}`,
          },
          {
            type: 'file',
            mediaType: xlsxType,
            filename: 'Other.xlsx',
            url: `/files/${foreignKey}`,
          },
        ],
        tools: [],
        reasoning: 'off',
        createdAt: new Date(),
      },
    ]
    mocks.getOwnedFilesByStorageKeys.mockImplementation(
      async (_userId: number, storageKeys: string[]) => {
        const owned = new Map<string, Record<string, unknown>>()

        if (storageKeys.includes(outputKey)) {
          owned.set(outputKey, {
            id: 'v3QjG1MnPqK0dVPA',
            storageKey: outputKey,
            size: 2048,
            name: 'Timesheet_fixed.xlsx',
            source: 'assistant',
          })
        }

        if (storageKeys.includes(carriedStorageKey)) {
          owned.set(carriedStorageKey, {
            id: 'file-1',
            storageKey: carriedStorageKey,
            size: carriedFileSize,
          })
        }

        return owned
      },
    )
    stubDirectProvider(['text', 'image'])

    await runHandler(createBody())

    const [messages] = mocks.convertFilesForAI.mock.calls[0] ?? []
    const reply = (messages as Array<Record<string, any>>)
      .find(message => message.id === 'assistant-public-1')
    const lines = (reply?.parts as Array<{ text: string }>)
      .map(part => part.text)

    expect(lines).toContain(
      'Files made in this reply: Timesheet_fixed.xlsx '
      + '(file_id: v3QjG1MnPqK0dVPA)',
    )
    expect(lines.join('\n')).not.toContain('Other.xlsx (file_id')
  })

  it('names the file a reply with code runs made, kept marked as '
    + 'generated, after later replies that made none', async () => {
    const outputKey = '192f0032-31c9-4789-83bb-f3c497b10136.xlsx'
    const xlsxType = 'application/vnd.openxmlformats-officedocument.'
      + 'spreadsheetml.sheet'
    const codeRun = {
      type: 'tool-code_execution',
      toolCallId: 'call-1',
      state: 'output-available',
      input: { code: 'print(1)' },
      output: { stdout: '1' },
    }

    mocks.googleDataAt = new Date()
    mocks.previousMessages = [
      {
        id: 1,
        publicId: 'user-public-0',
        role: 'user',
        parts: [
          { type: 'text', text: 'fix the timesheet' },
          {
            type: 'file',
            mediaType: xlsxType,
            filename: 'Demo_timesheet_2026-11.xlsx',
            url: '/files/google-copy-1.xlsx',
          },
          { type: 'data-drive-file', data: { fileId: 'drive-1' } },
          {
            type: 'file',
            mediaType: xlsxType,
            filename: 'Demo_rates.xlsx',
            url: '/files/google-copy-2.xlsx',
          },
          { type: 'data-drive-file', data: { fileId: 'drive-2' } },
        ],
        tools: [],
        reasoning: 'off',
        createdAt: new Date(),
      },
      {
        id: 2,
        publicId: 'assistant-public-1',
        role: 'assistant',
        parts: [
          { type: 'step-start' },
          codeRun,
          codeRun,
          { type: 'text', text: 'Here is the corrected file.' },
          {
            type: 'file',
            url: `/files/${outputKey}?generated=1`,
            filename: 'Demo_timesheet_2026-11_fixed.xlsx',
            mediaType: xlsxType,
          },
        ],
        tools: [],
        reasoning: 'off',
        createdAt: new Date(),
      },
      {
        id: 3,
        publicId: 'user-public-2',
        role: 'user',
        parts: [{ type: 'text', text: 'save it to Google Drive' }],
        tools: [],
        reasoning: 'off',
        createdAt: new Date(),
      },
      {
        id: 4,
        publicId: 'assistant-public-3',
        role: 'assistant',
        parts: [
          { type: 'step-start' },
          {
            type: 'tool-google__drive_save_file',
            toolCallId: 'call-2',
            state: 'output-error',
            input: { file_id: 'google-copy-1' },
            errorText: 'drive_copy',
          },
          { type: 'text', text: 'That file is a Drive copy.' },
        ],
        tools: [],
        reasoning: 'off',
        createdAt: new Date(),
      },
    ]
    mocks.getOwnedFilesByStorageKeys.mockImplementation(
      async (_userId: number, storageKeys: string[]) => {
        const owned = new Map<string, Record<string, unknown>>()

        if (storageKeys.includes(outputKey)) {
          owned.set(outputKey, {
            id: 'v3QjG1MnPqK0dVPA',
            storageKey: outputKey,
            size: 2048,
            name: 'Demo_timesheet_2026-11_fixed.xlsx',
            type: xlsxType,
            source: 'assistant',
            googleDerivedAt: new Date(),
          })
        }

        return owned
      },
    )
    stubDirectProvider(['text'])

    await runHandler(createBody())

    const [messages] = mocks.convertFilesForAI.mock.calls[0] ?? []
    const reply = (messages as Array<Record<string, any>>)
      .find(message => message.id === 'assistant-public-1')
    const lines = (reply?.parts as Array<{ text: string }>)
      .map(part => part.text)

    expect(lines).toContain(
      'Files made in this reply: Demo_timesheet_2026-11_fixed.xlsx '
      + '(file_id: v3QjG1MnPqK0dVPA)',
    )
  })

  it('never carries earlier files on a gateway send', async () => {
    vi.stubGlobal('useGateway', vi.fn(async () => ({
      instance: {},
      tools: {},
      providerOptions: {},
      generateChatTitle: vi.fn(),
      toolCall: true,
    })))
    vi.stubGlobal('useChatProvider', vi.fn(() => {
      throw new Error('useChatProvider must not run on the gateway path')
    }))

    await runHandler(createBody({
      model: 'openai/gpt-5',
      gateway: 'openrouter',
    }))

    expect(getEarlierUserParts()).toContainEqual({
      type: 'text',
      text: 'Previously attached file omitted from model context: picture.png.',
    })
  })
})
