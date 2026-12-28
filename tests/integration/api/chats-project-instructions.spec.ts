import { beforeAll, beforeEach, describe, expect, it, vi } from 'vitest'

vi.mock('~~/server/utils/projects/activity', () => ({
  refreshProjectActivityAt: vi.fn(),
  touchProjectActivity: vi.fn(),
}))

vi.mock('~~/server/utils/legal/consent', () => {
  return import('../../setup/mocks/legal-consent')
})

function createMockUIMessageStream(messageId: string) {
  return new ReadableStream({
    start(controller) {
      const chunks = [
        {
          type: 'start',
          messageId,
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
}

const mocks = vi.hoisted(() => ({
  convertFilesForAICalls: [] as unknown[][],
  streamTextCalls: [] as unknown[],
  resolveSendVoiceCall: vi.fn(async (input: { voiceCallId?: string }) => {
    return input.voiceCallId === 'open-call' ? { id: 'open-call' } : null
  }),
  markProjectsMemoryStale: vi.fn(async () => undefined),
  loggerSet: vi.fn(),
}))

vi.mock('ai', async (importOriginal) => {
  const actual = await importOriginal<typeof import('ai')>()

  return {
    ...actual,
    createUIMessageStream: ({ execute }: { execute: Function }) => {
      let ready: Promise<void> = Promise.resolve()
      const stream = new ReadableStream({
        start(controller) {
          const pendingMerges: Array<Promise<void>> = []
          const writer = {
            write: vi.fn((chunk: unknown) => {
              controller.enqueue(chunk)
            }),
            merge: vi.fn((stream: ReadableStream<unknown>) => {
              const pendingMerge = (async () => {
                const reader = stream.getReader()

                try {
                  while (true) {
                    const { done, value } = await reader.read()

                    if (done) {
                      break
                    }

                    controller.enqueue(value)
                  }
                } finally {
                  reader.releaseLock()
                }
              })()

              pendingMerges.push(pendingMerge)
            }),
          }

          ready = Promise.resolve(execute({ writer }))
            .then(async () => {
              await Promise.all(pendingMerges)
              controller.close()
            })
            .catch((exception) => {
              controller.error(exception)
            })
        },
      })

      return Object.assign(stream, { ready })
    },
    createUIMessageStreamResponse: ({ stream }: { stream: unknown }) => stream,
    streamText: vi.fn((input) => {
      mocks.streamTextCalls.push(input)

      return {
        consumeStream: vi.fn(),
        stream: new ReadableStream({ start(c) {
          c.close()
        } }),
      }
    }),
    toUIMessageStream: vi.fn((options) => {
      return createMockUIMessageStream(options.generateMessageId())
    }),
    smoothStream: vi.fn(() => undefined),
    convertToModelMessages: vi.fn(async (messages) => {
      return messages.map((message: { role: string, parts: unknown }) => {
        return { role: message.role, content: message.parts }
      })
    }),
  }
})

vi.mock('evlog', () => ({
  useLogger: () => ({
    set: mocks.loggerSet,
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
    messages => ({ messages, omittedFiles: [] }),
  ),
  sanitizeMessagesForModelContext: vi.fn(messages => messages),
  normalizeAssistantMessagePartsForPersistence: vi.fn(async (input) => {
    return input.parts
  }),
  isPersistedOversizedResponseFailureText: vi.fn(() => false),
  stripUndeliveredInlineDataParts: vi.fn(parts => parts),
}))

vi.mock('~~/server/utils/voice-chat/send', async (importActual) => {
  const actual = await importActual<
    typeof import('~~/server/utils/voice-chat/send')
  >()

  return { ...actual, resolveSendVoiceCall: mocks.resolveSendVoiceCall }
})

vi.mock('~~/server/utils/projects/memory', () => ({
  markProjectsMemoryStale: mocks.markProjectsMemoryStale,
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

function createDb(chat: {
  id: string
  projectId: string | null
  project: {
    id: string
    name: string
    instructions: string | null
    memory: string | null
    memoryStatus: string
    userId: number
    audience: string | null
    instructionsUpdatedBy: number | null
    memoryMigratedAt?: Date | null
  } | null
  messages: unknown[]
}, memoryEntriesFindFirst = vi.fn(async () => undefined)) {
  const insertValues = vi.fn()
  const insertGet = vi.fn(async () => ({
    id: 'message-db-id',
    publicId: 'db-generated-public-id',
  }))
  const updateWhere = vi.fn(async () => undefined)
  const updateSet = vi.fn(() => ({
    where: updateWhere,
  }))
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
          findFirst: vi.fn(async () => {
            return { organizationId: null, ...chat }
          }),
        },
        memoryEntries: {
          findFirst: memoryEntriesFindFirst,
        },
      },
      insert: insertCall,
      transaction,
      update: vi.fn(() => ({
        set: updateSet,
      })),
    },
    insertValues,
    transaction,
    updateSet,
    memoryEntriesFindFirst,
  }
}

const PROJECT_MEMORY_BLOB = 'User prefers milestone-based updates.'

async function sendWithProject(
  project: {
    memoryMigratedAt?: Date | null
  },
  memoryEntriesFindFirst?: ReturnType<typeof vi.fn>,
) {
  const handler = await getHandler()
  const created = createDb({
    id: 'chat-1',
    projectId: 'project-1',
    project: {
      id: 'project-1',
      name: 'Roadmap',
      instructions: 'Stay focused on milestone decisions',
      memory: PROJECT_MEMORY_BLOB,
      memoryStatus: 'ready',
      userId: 1,
      audience: null,
      instructionsUpdatedBy: null,
      ...project,
    },
    messages: [],
  }, memoryEntriesFindFirst as never)

  vi.stubGlobal('useDb', () => created.db)

  const response = await handler({
    params: { slug: '01ARZ3NDEKTSV4RRFFQ69G5FAV' },
    body: {
      model: 'gpt-5-mini',
      tools: [],
      reasoning: 'off',
      messages: [createMessage('Hello')],
    },
  } as any)

  await response.ready

  return {
    ...created,
    instructions: (mocks.streamTextCalls[0] as { instructions: string })
      .instructions,
  }
}

describe('chat project instructions', () => {
  beforeAll(async () => {
    await getHandler()
  }, 60_000)

  beforeEach(() => {
    vi.resetModules()
    vi.clearAllMocks()
    mocks.convertFilesForAICalls.length = 0
    mocks.streamTextCalls.length = 0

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
    vi.stubGlobal('convertFilesForAI', vi.fn(async (messages) => {
      mocks.convertFilesForAICalls.push(messages)

      return {
        messages,
        missingFiles: [],
      }
    }))
    vi.stubGlobal('useChatProvider', vi.fn(() => ({
      provider: { id: 'openai' },
      model: {
        id: 'gpt-5-mini',
        tools: ['web_search', 'image_generation'],
        modalities: { input: ['text'], output: ['text'] },
      },
      modelName: 'GPT-5 mini',
    })))
    vi.stubGlobal('useOpenAI', vi.fn(async () => ({
      instance: {},
      tools: {},
      providerOptions: {},
    })))
    vi.stubGlobal('attachCloudflareMeta', vi.fn())
    vi.stubGlobal('getModelCostMap', vi.fn(() => ({})))
    vi.stubGlobal('shipWideEventToAxiom', vi.fn(async () => undefined))
    vi.stubGlobal('useKV', () => ({
      get: vi.fn(async () => null),
      put: vi.fn(async () => undefined),
      delete: vi.fn(async () => undefined),
    }))
  })

  it('passes project instructions via system prompt without persisting them', async () => {
    const handler = await getHandler()
    const { db, insertValues } = createDb({
      id: 'chat-1',
      projectId: 'project-1',
      project: {
        id: 'project-1',
        name: 'Roadmap',
        instructions: 'Stay focused on milestone decisions',
        memory: null,
        memoryStatus: 'idle',
        userId: 1,
        audience: null,
        instructionsUpdatedBy: null,
      },
      messages: [],
    })

    vi.stubGlobal('useDb', () => db)

    const response = await handler({
      params: { slug: '01ARZ3NDEKTSV4RRFFQ69G5FAV' },
      body: {
        model: 'gpt-5-mini',
        tools: [],
        reasoning: 'off',
        messages: [createMessage('Hello')],
      },
    } as any)

    await response.ready

    const convertMessages = mocks.convertFilesForAICalls[0] as Array<any>

    expect(convertMessages[0]).toMatchObject({
      role: 'user',
    })
    expect(mocks.streamTextCalls[0]).toMatchObject({
      instructions: expect.stringContaining(
        'Stay focused on milestone decisions',
      ),
    })
    expect(insertValues).toHaveBeenCalledWith(expect.objectContaining({
      role: 'user',
    }))
    expect(insertValues).not.toHaveBeenCalledWith(expect.objectContaining({
      role: 'system',
    }))
    expect(mocks.markProjectsMemoryStale).toHaveBeenCalledWith(
      ['project-1'],
      1,
      db,
    )
  })

  it('does not set a system prompt when the project has no instructions', async () => {
    const handler = await getHandler()
    const { db } = createDb({
      id: 'chat-1',
      projectId: 'project-1',
      project: {
        id: 'project-1',
        name: 'Roadmap',
        instructions: null,
        memory: null,
        memoryStatus: 'idle',
        userId: 1,
        audience: null,
        instructionsUpdatedBy: null,
      },
      messages: [],
    })

    vi.stubGlobal('useDb', () => db)

    const response = await handler({
      params: { slug: '01ARZ3NDEKTSV4RRFFQ69G5FAV' },
      body: {
        model: 'gpt-5-mini',
        tools: [],
        reasoning: 'off',
        messages: [createMessage('Hello')],
      },
    } as any)

    await response.ready

    const convertMessages = mocks.convertFilesForAICalls[0] as Array<any>

    expect(convertMessages).toHaveLength(1)
    expect(convertMessages[0]).toMatchObject({
      role: 'user',
    })
  })

  it('passes ready project memory via system prompt', async () => {
    const handler = await getHandler()
    const { db } = createDb({
      id: 'chat-1',
      projectId: 'project-1',
      project: {
        id: 'project-1',
        name: 'Roadmap',
        instructions: null,
        memory: 'User prefers milestone-based updates.',
        memoryStatus: 'ready',
        userId: 1,
        audience: null,
        instructionsUpdatedBy: null,
      },
      messages: [],
    })

    vi.stubGlobal('useDb', () => db)

    const response = await handler({
      params: { slug: '01ARZ3NDEKTSV4RRFFQ69G5FAV' },
      body: {
        model: 'gpt-5-mini',
        tools: [],
        reasoning: 'off',
        messages: [createMessage('Hello')],
      },
    } as any)

    await response.ready

    const convertMessages = mocks.convertFilesForAICalls[0] as Array<any>

    expect(convertMessages[0]).toMatchObject({
      role: 'user',
    })
    expect(mocks.streamTextCalls[0]).toMatchObject({
      instructions: expect.stringContaining('Project memory:'),
    })
    expect(mocks.streamTextCalls[0]).toMatchObject({
      instructions: expect.stringContaining('milestone-based updates'),
    })
  })

  describe('legacy project memory blob deduplication', () => {
    it('injects the blob when the project has no entries and is not migrated', async () => {
      const { instructions, memoryEntriesFindFirst } = await sendWithProject({
        memoryMigratedAt: null,
      })

      expect(instructions).toContain('Project memory:')
      expect(instructions).toContain(PROJECT_MEMORY_BLOB)
      expect(instructions).toContain('Stay focused on milestone decisions')
      expect(memoryEntriesFindFirst).toHaveBeenCalledTimes(1)
    })

    it('does not inject the blob once memoryMigratedAt is set', async () => {
      const { instructions, memoryEntriesFindFirst } = await sendWithProject({
        memoryMigratedAt: new Date(),
      })

      expect(instructions).not.toContain('Project memory:')
      expect(instructions).not.toContain(PROJECT_MEMORY_BLOB)
      expect(instructions).toContain('Stay focused on milestone decisions')
      expect(instructions).toContain('Roadmap')
      expect(memoryEntriesFindFirst).not.toHaveBeenCalled()
    })

    it('does not inject the blob when the project owns an entry', async () => {
      const { instructions, memoryEntriesFindFirst } = await sendWithProject(
        { memoryMigratedAt: null },
        vi.fn(async () => ({ id: 'entry-1' })),
      )

      expect(instructions).not.toContain('Project memory:')
      expect(instructions).not.toContain(PROJECT_MEMORY_BLOB)
      expect(instructions).toContain('Stay focused on milestone decisions')
      expect(memoryEntriesFindFirst).toHaveBeenCalledTimes(1)
    })

    it('keeps the blob and logs the error when the lookup throws', async () => {
      const { instructions } = await sendWithProject(
        { memoryMigratedAt: null },
        vi.fn(async () => {
          throw new Error('d1 unavailable')
        }),
      )

      expect(instructions).toContain(PROJECT_MEMORY_BLOB)
      expect(mocks.loggerSet).toHaveBeenCalledWith({
        attributes: {
          projectMemory: { dedupeError: 'd1 unavailable' },
        },
      })
    })
  })
  describe('a question of a voice call', () => {
    async function sendByVoice(
      voiceCallId?: string,
      history: unknown[] = [],
      message: unknown = createMessage('Hello'),
    ) {
      const handler = await getHandler()
      const created = createDb({
        id: 'chat-1',
        projectId: null,
        project: null,
        messages: history,
      })

      vi.stubGlobal('useDb', () => created.db)

      const response = await handler({
        params: { slug: '01ARZ3NDEKTSV4RRFFQ69G5FAV' },
        body: {
          model: 'gpt-5-mini',
          tools: [],
          reasoning: 'off',
          messages: [message],
          voiceCallId,
        },
      } as any)

      await response.ready

      const request = mocks.streamTextCalls.at(-1) as {
        instructions: string
        messages: unknown[]
      }

      return {
        instructions: request.instructions,
        messages: JSON.stringify(request.messages),
        firstMessage: request.messages[0],
        updates: created.updateSet.mock.calls.flat(),
        userMessage: created.insertValues.mock.calls
          .map(([values]) => values)
          .find(values => values.role === 'user'),
      }
    }

    it('stores the call and asks for a spoken reply', async () => {
      const {
        instructions, messages, userMessage,
      } = await sendByVoice('open-call')

      expect(instructions).toContain('a voice reads your reply')
      expect(messages).toContain('your reply is read aloud')
      expect(userMessage).toMatchObject({ voiceCallId: 'open-call' })
      expect(JSON.stringify(userMessage)).not.toContain('read aloud')
    })

    it('sends the last question unchanged with the next one', async () => {
      const stored = {
        ...createMessage('Hello'),
        publicId: 'message-1',
        tools: [],
        reasoning: 'off',
        voiceCallId: 'open-call',
      }
      const first = await sendByVoice('open-call')
      const next = await sendByVoice('open-call', [
        stored,
        {
          id: 'message-2',
          publicId: 'message-2',
          role: 'assistant',
          parts: [{ type: 'text', text: 'Hi' }],
          tools: [],
          reasoning: 'off',
          voiceCallId: null,
        },
      ], { ...createMessage('And now?'), id: 'message-3' })

      expect(next.firstMessage).toEqual(first.firstMessage)
      expect(next.messages.split('your reply is read aloud')).toHaveLength(3)
    })

    it('marks the first question that the chat was created with', async () => {
      const { updates, userMessage } = await sendByVoice('open-call', [{
        ...createMessage('Hello'),
        publicId: 'message-1',
        tools: [],
        reasoning: 'off',
        voiceCallId: null,
      }])

      expect(userMessage).toBeUndefined()
      expect(updates).toContainEqual({
        publicId: 'message-1',
        voiceCallId: 'open-call',
      })
    })

    it.each([undefined, 'closed-call'])(
      'answers as usual without an open call (%s)',
      async (voiceCallId) => {
        const {
          instructions, messages, userMessage,
        } = await sendByVoice(voiceCallId)

        expect(instructions).not.toContain('a voice reads your reply')
        expect(messages).not.toContain('your reply is read aloud')
        expect(userMessage).not.toHaveProperty('voiceCallId')
      },
    )
  })
})
