import { beforeEach, describe, expect, it, vi } from 'vitest'

vi.mock('~~/server/utils/legal/consent', () => {
  return import('../../setup/mocks/legal-consent')
})

const mocks = vi.hoisted(() => ({
  markProjectsMemoryStale: vi.fn(async () => undefined),
  refreshProjectActivityAt: vi.fn(async () => undefined),
  loggerSet: vi.fn(),
}))

vi.mock('evlog', () => ({
  useLogger: () => ({
    set: mocks.loggerSet,
  }),
}))

vi.mock('~~/server/utils/projects/memory', () => ({
  markProjectsMemoryStale: mocks.markProjectsMemoryStale,
}))

vi.mock('~~/server/utils/projects/activity', () => ({
  refreshProjectActivityAt: mocks.refreshProjectActivityAt,
}))

vi.mock('~~/server/utils/projects/access', () => ({
  toOpenProjectId: async (
    _db: unknown,
    _userId: number,
    projectId: string | null,
  ) => projectId,
}))

async function getHandler() {
  const module = await import(
    '../../../server/api/v1/chats/branch/index.post'
  )

  return module.default
}

function createMessages(count: number) {
  return Array.from({ length: count }, (_, index) => ({
    id: `message-${index + 1}`,
    publicId: `public-${index + 1}`,
    role: index % 2 === 0 ? 'user' : 'assistant',
    parts: [{ type: 'text', text: `Message ${index + 1}` }],
    tools: index % 2 === 0 ? ['web_search'] : [],
    reasoning: 'off',
  }))
}

interface PreparedInsert {
  __values: unknown
}

type BranchTestMessage = ReturnType<typeof createMessages>[number] & {
  usage?: unknown
  createdAt?: unknown
}

function createDb(overrides: {
  projectId?: string | null
  memoryExcluded?: boolean | null
  googleDataAt?: Date | null
  messages?: BranchTestMessage[]
} = {}) {
  const batchedQueries: PreparedInsert[][] = []

  const insertValues = vi.fn((value: unknown) => {
    const query: PreparedInsert = { __values: value }

    return {
      returning: vi.fn(() => ({
        get: vi.fn(async () => ({
          id: 'new-chat',
          slug: '01ARZ3NDEKTSV4RRFFQ69G5FB0',
        })),
      })),
      ...query,
    }
  })

  const db = {
    query: {
      chats: {
        findFirst: vi.fn(async () => ({
          id: 'chat-1',
          title: 'Test Chat',
          projectId: overrides.projectId ?? null,
          memoryExcluded: overrides.memoryExcluded ?? null,
          googleDataAt: overrides.googleDataAt ?? null,
          messages: overrides.messages ?? createMessages(1),
        })),
      },
    },
    insert: vi.fn(() => ({
      values: insertValues,
    })),
    batch: vi.fn(async (queries: PreparedInsert[]) => {
      batchedQueries.push(queries)

      return queries.map(() => undefined)
    }),
    select: vi.fn(() => ({
      from: vi.fn(() => ({
        where: vi.fn(async () => []),
      })),
    })),
  }

  return { db, batchedQueries, insertValues }
}

describe('chat branch API', () => {
  beforeEach(() => {
    vi.resetModules()
    vi.clearAllMocks()

    vi.stubGlobal(
      'defineEventHandler',
      (handler: unknown) => handler,
    )
    vi.stubGlobal('createError', (input: {
      statusCode?: number
      statusMessage?: string
      data?: unknown
    }) => {
      const exception = new Error(
        input.statusMessage || 'Error',
      )

      Object.assign(exception, input)

      return exception
    })
    vi.stubGlobal('readValidatedBody', async (
      event: { body: unknown },
      parser: (body: unknown) => unknown,
    ) => {
      return parser(event.body)
    })
    vi.stubGlobal(
      'useUserSession',
      vi.fn().mockResolvedValue({
        user: { id: '1' },
      }),
    )
    vi.stubGlobal(
      'useUnauthorizedError',
      vi.fn(() => {
        throw new Error('Unauthorized')
      }),
    )
  })

  it('refreshes project activity and memory when branching a project chat', async () => {
    const handler = await getHandler()
    const { db } = createDb({ projectId: 'project-1' })

    vi.stubGlobal('useDb', () => db)

    const response = await handler({
      body: {
        chatSlug: '01ARZ3NDEKTSV4RRFFQ69G5FAV',
        messageId: 'message-1',
      },
    } as never)

    expect(response).toEqual({
      slug: '01ARZ3NDEKTSV4RRFFQ69G5FB0',
    })
    expect(
      mocks.refreshProjectActivityAt,
    ).toHaveBeenCalledWith(
      ['project-1'],
      1,
      db,
    )
    expect(
      mocks.markProjectsMemoryStale,
    ).toHaveBeenCalledWith(
      ['project-1'],
      1,
      db,
    )
  })

  it('batches message inserts via db.batch()', async () => {
    const handler = await getHandler()
    const messages = createMessages(3)
    const { db, batchedQueries } = createDb({ messages })

    vi.stubGlobal('useDb', () => db)

    await handler({
      body: {
        chatSlug: '01ARZ3NDEKTSV4RRFFQ69G5FAV',
        messageId: 'message-3',
      },
    } as never)

    expect(db.batch).toHaveBeenCalledOnce()
    expect(batchedQueries[0]).toHaveLength(3)
  })

  it('inserts messages with correct fields and without id', async () => {
    const handler = await getHandler()
    const messages = createMessages(2)
    const { db, insertValues } = createDb({ messages })

    vi.stubGlobal('useDb', () => db)

    await handler({
      body: {
        chatSlug: '01ARZ3NDEKTSV4RRFFQ69G5FAV',
        messageId: 'message-2',
      },
    } as never)

    const messageInsertCalls = insertValues.mock.calls.filter(
      ([value]) => {
        return value.role === 'user'
          || value.role === 'assistant'
      },
    )

    expect(messageInsertCalls[0][0]).toEqual({
      chatId: 'new-chat',
      role: 'user',
      parts: [{ type: 'text', text: 'Message 1' }],
      tools: ['web_search'],
      reasoning: 'off',
    })
    expect(messageInsertCalls[1][0]).toEqual({
      chatId: 'new-chat',
      role: 'assistant',
      parts: [{ type: 'text', text: 'Message 2' }],
      tools: [],
      reasoning: 'off',
    })

    for (const [value] of messageInsertCalls) {
      expect(value).not.toHaveProperty('id')
      expect(value).not.toHaveProperty('publicId')
    }
  })

  it('copies usage and original createdAt onto branched messages', async () => {
    const handler = await getHandler()
    const usage = {
      model: 'gpt-5.4',
      provider: 'openai',
      inputTokens: 5240,
      outputTokens: 1180,
      totalTokens: 6420,
      inputCost: 0.0131,
      outputCost: 0.0177,
    }
    const createdAt = new Date('2026-07-05T12:00:00.000Z')
    const messages: BranchTestMessage[] = [
      {
        id: 'message-1',
        publicId: 'public-1',
        role: 'assistant',
        parts: [{ type: 'text', text: 'Reply' }],
        tools: [],
        reasoning: 'off',
        usage,
        createdAt,
      },
    ]
    const { db, insertValues } = createDb({ messages })

    vi.stubGlobal('useDb', () => db)

    await handler({
      body: {
        chatSlug: '01ARZ3NDEKTSV4RRFFQ69G5FAV',
        messageId: 'message-1',
      },
    } as never)

    const messageInsertCalls = insertValues.mock.calls.filter(
      ([value]) => {
        return value.role === 'user'
          || value.role === 'assistant'
      },
    )

    expect(messageInsertCalls[0][0]).toMatchObject({
      chatId: 'new-chat',
      role: 'assistant',
      usage,
      createdAt,
    })
  })

  it('strips legacy tool parts from copied messages', async () => {
    const handler = await getHandler()
    const messages: BranchTestMessage[] = [{
      id: 'message-1',
      publicId: 'public-1',
      role: 'assistant',
      parts: [
        { type: 'text', text: 'Saved response' },
        {
          type: 'tool-generate_image',
          toolCallId: 'legacy-tool',
          state: 'output-available',
          output: { status: 'ready' },
        },
        {
          type: 'dynamic-tool',
          toolName: 'legacy_dynamic_tool',
          toolCallId: 'dynamic-tool',
          state: 'input-available',
          input: {},
        },
      ] as any,
      tools: [],
      reasoning: 'off',
    }]
    const { db, insertValues } = createDb({ messages })

    vi.stubGlobal('useDb', () => db)

    await handler({
      body: {
        chatSlug: '01ARZ3NDEKTSV4RRFFQ69G5FAV',
      },
    } as never)

    expect(insertValues).toHaveBeenCalledWith(expect.objectContaining({
      role: 'assistant',
      parts: [{ type: 'text', text: 'Saved response' }],
    }))
  })

  it('keeps data-document references and strips document tool parts', async () => {
    const handler = await getHandler()
    const documentReference = {
      type: 'data-document',
      data: {
        documentId: 'doc-1',
        format: 'docx',
        title: 'Report',
        specVersion: 1,
        status: 'ready',
      },
    }
    const messages: BranchTestMessage[] = [{
      id: 'message-1',
      publicId: 'public-1',
      role: 'assistant',
      parts: [
        { type: 'text', text: 'Here is the report.' },
        documentReference,
        {
          type: 'tool-create_document',
          toolCallId: 'call-1',
          state: 'output-error',
          input: { format: 'pdf' },
          errorText: 'The document could not be created.',
        },
      ] as any,
      tools: [],
      reasoning: 'off',
    }]
    const { db, insertValues } = createDb({ messages })

    vi.stubGlobal('useDb', () => db)

    await handler({
      body: {
        chatSlug: '01ARZ3NDEKTSV4RRFFQ69G5FAV',
      },
    } as never)

    expect(insertValues).toHaveBeenCalledWith(expect.objectContaining({
      role: 'assistant',
      parts: [{ type: 'text', text: 'Here is the report.' }, documentReference],
    }))
  })

  it('keeps a branch of an excluded chat out of memory', async () => {
    const handler = await getHandler()
    const excluded = createDb({ memoryExcluded: true })

    vi.stubGlobal('useDb', () => excluded.db)
    await handler({
      body: { chatSlug: '01ARZ3NDEKTSV4RRFFQ69G5FAV' },
    } as never)

    expect(excluded.insertValues).toHaveBeenCalledWith(
      expect.objectContaining({
        title: expect.any(String),
        memoryExcluded: true,
      }),
    )

    const included = createDb({ memoryExcluded: false })

    vi.stubGlobal('useDb', () => included.db)
    await handler({
      body: { chatSlug: '01ARZ3NDEKTSV4RRFFQ69G5FAV' },
    } as never)

    expect(included.insertValues.mock.calls[0]![0])
      .not.toHaveProperty('memoryExcluded')
  })

  it('copies the Google data flag to the branch', async () => {
    const handler = await getHandler()
    const flaggedAt = new Date('2026-11-22T10:00:00Z')
    const flagged = createDb({ googleDataAt: flaggedAt })

    vi.stubGlobal('useDb', () => flagged.db)
    await handler({
      body: { chatSlug: '01ARZ3NDEKTSV4RRFFQ69G5FAV' },
    } as never)

    expect(flagged.insertValues.mock.calls[0]![0])
      .toMatchObject({ googleDataAt: flaggedAt })

    const plain = createDb()

    vi.stubGlobal('useDb', () => plain.db)
    await handler({
      body: { chatSlug: '01ARZ3NDEKTSV4RRFFQ69G5FAV' },
    } as never)

    expect(plain.insertValues.mock.calls[0]![0])
      .not.toHaveProperty('googleDataAt')
  })

  it('flags a branch whose copied messages hold a Google result although '
    + 'the parts are stripped', async () => {
    const handler = await getHandler()
    const messages = [
      ...createMessages(1),
      {
        id: 'msg-google',
        publicId: 'msg-google',
        role: 'assistant',
        parts: [{
          type: 'tool-google__drive_search',
          toolCallId: 'call-g',
          state: 'output-available',
          output: { references: [{ id: 'file-1' }], bodyRemoved: true },
        }, { type: 'text', text: 'Found it.' }],
        tools: [],
        reasoning: 'off',
      },
    ] as unknown as BranchTestMessage[]
    const { db, insertValues } = createDb({ messages })

    vi.stubGlobal('useDb', () => db)
    await handler({
      body: { chatSlug: '01ARZ3NDEKTSV4RRFFQ69G5FAV' },
    } as never)

    expect(insertValues.mock.calls[0]![0])
      .toMatchObject({ googleDataAt: expect.any(Date) })
  })

  it('copies only messages up to the branch point', async () => {
    const handler = await getHandler()
    const messages = createMessages(5)
    const { db, batchedQueries } = createDb({ messages })

    vi.stubGlobal('useDb', () => db)

    await handler({
      body: {
        chatSlug: '01ARZ3NDEKTSV4RRFFQ69G5FAV',
        messageId: 'message-3',
      },
    } as never)

    expect(batchedQueries[0]).toHaveLength(3)
  })

  it('branches at the first message', async () => {
    const handler = await getHandler()
    const messages = createMessages(4)
    const { db, batchedQueries, insertValues } = createDb({
      messages,
    })

    vi.stubGlobal('useDb', () => db)

    await handler({
      body: {
        chatSlug: '01ARZ3NDEKTSV4RRFFQ69G5FAV',
        messageId: 'message-1',
      },
    } as never)

    expect(batchedQueries[0]).toHaveLength(1)

    const messageInsertCalls = insertValues.mock.calls.filter(
      ([value]) => value.role === 'user',
    )

    expect(messageInsertCalls[0][0]).toEqual({
      chatId: 'new-chat',
      role: 'user',
      parts: [{ type: 'text', text: 'Message 1' }],
      tools: ['web_search'],
      reasoning: 'off',
    })
  })

  it('handles branching chat without project', async () => {
    const handler = await getHandler()
    const { db } = createDb({ projectId: null })

    vi.stubGlobal('useDb', () => db)

    const response = await handler({
      body: {
        chatSlug: '01ARZ3NDEKTSV4RRFFQ69G5FAV',
        messageId: 'message-1',
      },
    } as never)

    expect(response).toEqual({
      slug: '01ARZ3NDEKTSV4RRFFQ69G5FB0',
    })
    expect(
      mocks.refreshProjectActivityAt,
    ).toHaveBeenCalledWith(
      [null],
      1,
      db,
    )
    expect(
      mocks.markProjectsMemoryStale,
    ).toHaveBeenCalledWith(
      [null],
      1,
      db,
    )
  })

  it('finds branch point by publicId', async () => {
    const handler = await getHandler()
    const messages = createMessages(3)
    const { db, batchedQueries } = createDb({ messages })

    vi.stubGlobal('useDb', () => db)

    await handler({
      body: {
        chatSlug: '01ARZ3NDEKTSV4RRFFQ69G5FAV',
        messageId: 'public-2',
      },
    } as never)

    expect(batchedQueries[0]).toHaveLength(2)
  })
})
