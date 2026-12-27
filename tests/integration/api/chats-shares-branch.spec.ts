import { beforeEach, describe, expect, it, vi } from 'vitest'
import { SPACE_HEADER } from '#shared/utils/spaces'
import { assertNotCrossSiteRequest } from '~~/server/utils/cross-site-guard'

vi.mock('~~/server/utils/legal/consent', () => {
  return import('../../setup/mocks/legal-consent')
})

const mocks = vi.hoisted(() => ({
  resolveActiveShareBySlug: vi.fn(),
  loggerSet: vi.fn(),
}))

vi.mock('evlog', () => ({
  useLogger: () => ({
    set: mocks.loggerSet,
  }),
  createError: (input: {
    status?: number
    message?: string
    why?: string
  }) => {
    const exception = new Error(input.message || 'Error')

    Object.assign(exception, input)

    return exception
  },
}))

vi.mock('~~/server/utils/chats/share', () => ({
  resolveActiveShareBySlug: mocks.resolveActiveShareBySlug,
}))

async function getHandler() {
  const module = await import(
    '../../../server/api/v1/chats/shares/[slug]/branch.post'
  )

  return module.default
}

function createMessages() {
  return [
    {
      id: 'msg-1',
      publicId: null,
      role: 'user',
      parts: [{ type: 'text', text: 'Hello' }],
      tools: [],
      reasoning: 'off',
    },
    {
      id: 'msg-2',
      publicId: null,
      role: 'assistant',
      parts: [{ type: 'text', text: 'Hi there' }],
      tools: [],
      reasoning: 'off',
    },
  ]
}

function createDb(overrides: {
  messages?: ReturnType<typeof createMessages>
} = {}) {
  const insertValues = vi.fn(() => ({
    returning: vi.fn(() => ({
      get: vi.fn(async () => ({
        id: 'new-chat-id',
        slug: '01ARZ3NDEKTSV4RRFFQ69G5FB0',
      })),
    })),
  }))

  const db = {
    query: {
      chats: {
        findFirst: vi.fn(async () => ({
          id: 'chat-1',
          title: 'Test Chat',
          messages: overrides.messages ?? createMessages(),
        })),
      },
    },
    insert: vi.fn(() => ({
      values: insertValues,
    })),
    batch: vi.fn(async (queries: unknown[]) => {
      return queries.map(() => undefined)
    }),
    select: vi.fn(() => ({
      from: vi.fn(() => ({
        where: vi.fn(async () => []),
      })),
    })),
  }

  return { db, insertValues }
}

function createWaitUntilEvent(base: Record<string, unknown>) {
  const waitUntil = vi.fn((promise: Promise<unknown>) => promise)

  return {
    event: {
      ...base,
      context: {
        cloudflare: { context: { waitUntil } },
      },
    },
    waitUntil,
  }
}

describe('shared chat branch API', () => {
  let sendPushNotificationToUserMock: ReturnType<typeof vi.fn>

  beforeEach(() => {
    vi.resetModules()
    vi.clearAllMocks()

    vi.stubGlobal('defineEventHandler', (handler: unknown) => handler)
    vi.stubGlobal('assertNotCrossSiteRequest', assertNotCrossSiteRequest)
    vi.stubGlobal('getRequestHeader', vi.fn((
      _event: unknown,
      name: string,
    ) => {
      return name === SPACE_HEADER ? undefined : 'same-origin'
    }))
    vi.stubGlobal('getRouterParams', (
      event: { params: unknown },
    ) => {
      return event.params
    })
    vi.stubGlobal('readValidatedBody', async (
      event: { body?: unknown },
      parser: (body: unknown) => unknown,
    ) => {
      return parser(event.body)
    })
    vi.stubGlobal('useUserSession', vi.fn().mockResolvedValue({
      user: { id: '1' },
    }))
    vi.stubGlobal('useUnauthorizedError', vi.fn(() => {
      throw new Error('Unauthorized')
    }))
    vi.stubGlobal('useKV', vi.fn(() => ({
      get: vi.fn(async () => null),
      put: vi.fn(async () => undefined),
    })))
    vi.stubGlobal('buildVapidSubject', vi.fn((subject: string) => {
      return subject ? `mailto:${subject}` : undefined
    }))
    vi.stubGlobal('useRuntimeConfig', vi.fn(() => ({
      vapidSubject: 'push@besidka.com',
      vapidPrivateKey: 'private-key',
      public: {
        vapidPublicKey: 'public-key',
      },
    })))

    sendPushNotificationToUserMock = vi.fn(async () => undefined)
    vi.stubGlobal(
      'sendPushNotificationToUser',
      sendPushNotificationToUserMock,
    )

    mocks.resolveActiveShareBySlug.mockResolvedValue({
      chatId: 'chat-1',
      allowBranch: true,
    })
  })

  it('sends a generic push notification via waitUntil after branching', async () => {
    const handler = await getHandler()
    const { db } = createDb()
    const { event, waitUntil } = createWaitUntilEvent({
      params: { slug: 'share-slug' },
    })

    vi.stubGlobal('useDb', () => db)

    const response = await handler(event as never)

    expect(response).toEqual({ slug: '01ARZ3NDEKTSV4RRFFQ69G5FB0' })
    expect(waitUntil).toHaveBeenCalledTimes(1)
    expect(sendPushNotificationToUserMock).toHaveBeenCalledWith(
      db,
      1,
      {
        title: 'Added to your chats',
        body: 'Your shared chat is ready in Besidka.',
        url: '/chats/01ARZ3NDEKTSV4RRFFQ69G5FB0',
      },
      expect.anything(),
      expect.anything(),
    )
  })

  it('does not send a push notification without a waitUntil context', async () => {
    const handler = await getHandler()
    const { db } = createDb()

    vi.stubGlobal('useDb', () => db)

    const response = await handler({
      params: { slug: 'share-slug' },
      context: {},
    } as never)

    expect(response).toEqual({ slug: '01ARZ3NDEKTSV4RRFFQ69G5FB0' })
    expect(sendPushNotificationToUserMock).not.toHaveBeenCalled()
  })

  it('rejects cross-site requests', async () => {
    vi.stubGlobal('getRequestHeader', vi.fn(() => 'cross-site'))

    const handler = await getHandler()
    const { db } = createDb()
    const { event } = createWaitUntilEvent({
      params: { slug: 'share-slug' },
    })

    vi.stubGlobal('useDb', () => db)

    await expect(handler(event as never)).rejects.toThrow('Forbidden')
    expect(sendPushNotificationToUserMock).not.toHaveBeenCalled()
  })

  it('does not create a chat or send a push when branching is disallowed', async () => {
    mocks.resolveActiveShareBySlug.mockResolvedValue({
      chatId: 'chat-1',
      allowBranch: false,
    })

    const handler = await getHandler()
    const { db } = createDb()
    const { event } = createWaitUntilEvent({
      params: { slug: 'share-slug' },
    })

    vi.stubGlobal('useDb', () => db)

    await expect(handler(event as never)).rejects.toThrow()
    expect(sendPushNotificationToUserMock).not.toHaveBeenCalled()
  })

  it('strips file parts from branched messages when the share hides files', async () => {
    mocks.resolveActiveShareBySlug.mockResolvedValue({
      chatId: 'chat-1',
      allowBranch: true,
      showFiles: false,
    })

    const handler = await getHandler()
    const { db, insertValues } = createDb({
      messages: [{
        role: 'user',
        parts: [
          { type: 'text', text: 'Hello' },
          { type: 'file', url: '/files/a.png', mediaType: 'image/png' },
        ],
      }],
    })
    const { event } = createWaitUntilEvent({
      params: { slug: 'share-slug' },
    })

    vi.stubGlobal('useDb', () => db)

    await handler(event as never)

    expect(insertValues).toHaveBeenCalledWith({
      chatId: 'new-chat-id',
      role: 'user',
      parts: [{ type: 'text', text: 'Hello' }],
    })
  })

  it('never copies an artifact the owner attached into the branch', async () => {
    mocks.resolveActiveShareBySlug.mockResolvedValue({
      chatId: 'chat-1',
      allowBranch: true,
      showFiles: true,
    })

    const handler = await getHandler()
    const { db, insertValues } = createDb({
      messages: [{
        role: 'user',
        parts: [
          { type: 'text', text: 'Hello' },
          {
            type: 'data-artifact-attachment',
            data: {
              artifactId: 'art-private',
              version: 2,
              kind: 'html',
              title: 'Private library page',
            },
          },
        ],
      }],
    })
    const { event } = createWaitUntilEvent({
      params: { slug: 'share-slug' },
    })

    vi.stubGlobal('useDb', () => db)

    await handler(event as never)

    expect(insertValues).toHaveBeenCalledWith({
      chatId: 'new-chat-id',
      role: 'user',
      parts: [{ type: 'text', text: 'Hello' }],
    })
  })

  it('never copies a document reference or tool part into the branch', async () => {
    for (const showFiles of [true, false]) {
      mocks.resolveActiveShareBySlug.mockResolvedValue({
        chatId: 'chat-1',
        allowBranch: true,
        showFiles,
      })

      const handler = await getHandler()
      const { db, insertValues } = createDb({
        messages: [{
          role: 'assistant',
          parts: [
            { type: 'text', text: 'Here is the report.' },
            {
              type: 'data-document',
              data: {
                documentId: 'doc-private',
                format: 'pdf',
                title: 'Private report',
                specVersion: 1,
                status: 'ready',
              },
            },
            {
              type: 'tool-create_document',
              toolCallId: 'call-1',
              state: 'output-error',
              input: { format: 'pdf' },
              errorText: 'The document could not be created.',
            },
          ],
        }] as any,
      })
      const { event } = createWaitUntilEvent({
        params: { slug: 'share-slug' },
      })

      vi.stubGlobal('useDb', () => db)

      await handler(event as never)

      expect(insertValues).toHaveBeenCalledWith({
        chatId: 'new-chat-id',
        role: 'assistant',
        parts: [{ type: 'text', text: 'Here is the report.' }],
      })
    }
  })

  it('keeps file parts in branched messages when the share allows files', async () => {
    mocks.resolveActiveShareBySlug.mockResolvedValue({
      chatId: 'chat-1',
      allowBranch: true,
      showFiles: true,
    })

    const filePart = {
      type: 'file',
      url: '/files/a.png',
      mediaType: 'image/png',
    }

    const handler = await getHandler()
    const { db, insertValues } = createDb({
      messages: [{
        role: 'user',
        parts: [{ type: 'text', text: 'Hello' }, filePart],
      }],
    })
    const { event } = createWaitUntilEvent({
      params: { slug: 'share-slug' },
    })

    vi.stubGlobal('useDb', () => db)

    await handler(event as never)

    expect(insertValues).toHaveBeenCalledWith({
      chatId: 'new-chat-id',
      role: 'user',
      parts: [{ type: 'text', text: 'Hello' }, filePart],
    })
  })

  it('strips every legacy tool part from shared branches', async () => {
    mocks.resolveActiveShareBySlug.mockResolvedValue({
      chatId: 'chat-1',
      allowBranch: true,
      showFiles: true,
    })

    const handler = await getHandler()
    const { db, insertValues } = createDb({
      messages: [{
        role: 'assistant',
        parts: [
          { type: 'text', text: 'Safe response' },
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
          {
            type: 'tool-invocation',
            toolInvocation: { toolCallId: 'old-sdk-tool' },
          },
        ],
      }] as any,
    })
    const { event } = createWaitUntilEvent({
      params: { slug: 'share-slug' },
    })

    vi.stubGlobal('useDb', () => db)

    await handler(event as never)

    expect(insertValues).toHaveBeenCalledWith({
      chatId: 'new-chat-id',
      role: 'assistant',
      parts: [{ type: 'text', text: 'Safe response' }],
    })
  })

  it('never forwards the source tools or reasoning to branched messages', async () => {
    const handler = await getHandler()
    const { db, insertValues } = createDb()
    const { event } = createWaitUntilEvent({
      params: { slug: 'share-slug' },
    })

    vi.stubGlobal('useDb', () => db)

    await handler(event as never)

    expect(insertValues).toHaveBeenCalledWith({
      chatId: 'new-chat-id',
      role: 'user',
      parts: [{ type: 'text', text: 'Hello' }],
    })
    expect(insertValues).toHaveBeenCalledWith({
      chatId: 'new-chat-id',
      role: 'assistant',
      parts: [{ type: 'text', text: 'Hi there' }],
    })
  })

  it('branches only messages up to and including the selected messageId', async () => {
    const handler = await getHandler()
    const { db, insertValues } = createDb({
      messages: [
        {
          id: 'msg-1',
          publicId: 'pub-1',
          role: 'user',
          parts: [{ type: 'text', text: 'First' }],
          tools: [],
          reasoning: 'off',
        },
        {
          id: 'msg-2',
          publicId: 'pub-2',
          role: 'assistant',
          parts: [{ type: 'text', text: 'Second' }],
          tools: [],
          reasoning: 'off',
        },
        {
          id: 'msg-3',
          publicId: 'pub-3',
          role: 'user',
          parts: [{ type: 'text', text: 'Third' }],
          tools: [],
          reasoning: 'off',
        },
      ],
    })
    const { event } = createWaitUntilEvent({
      params: { slug: 'share-slug' },
      body: { messageId: 'pub-2' },
    })

    vi.stubGlobal('useDb', () => db)

    await handler(event as never)

    expect(insertValues).toHaveBeenCalledWith({
      chatId: 'new-chat-id',
      role: 'user',
      parts: [{ type: 'text', text: 'First' }],
    })
    expect(insertValues).toHaveBeenCalledWith({
      chatId: 'new-chat-id',
      role: 'assistant',
      parts: [{ type: 'text', text: 'Second' }],
    })
    expect(insertValues).not.toHaveBeenCalledWith({
      chatId: 'new-chat-id',
      role: 'user',
      parts: [{ type: 'text', text: 'Third' }],
    })
  })

  it('returns 404 and creates no chat when messageId does not match any message', async () => {
    const handler = await getHandler()
    const { db, insertValues } = createDb()
    const { event } = createWaitUntilEvent({
      params: { slug: 'share-slug' },
      body: { messageId: 'unknown-message-id' },
    })

    vi.stubGlobal('useDb', () => db)

    await expect(handler(event as never)).rejects.toThrow(
      'Message not found in this shared chat',
    )
    expect(insertValues).not.toHaveBeenCalled()
    expect(sendPushNotificationToUserMock).not.toHaveBeenCalled()
  })
})
