import { beforeAll, beforeEach, describe, expect, it, vi } from 'vitest'

vi.mock('~~/server/utils/legal/consent', () => {
  return import('../../setup/mocks/legal-consent')
})

const mocks = vi.hoisted(() => ({
  policy: vi.fn(),
  validateMessageFilePolicy: vi.fn(async () => undefined),
  loggerSet: vi.fn(),
  markProjectsMemoryStale: vi.fn(async () => undefined),
  resolveResearchStartContext: vi.fn(async () => ({
    provider: { id: 'openai', name: 'OpenAI' },
    model: { id: 'o4-mini-deep-research' },
    research: { tier: 'quick', assistModel: 'gpt-5.4-nano' },
    supportedProviderId: 'openai',
    apiKey: 'decrypted-api-key',
  })),
  startResearchJobForChat: vi.fn(async () => ({
    job: {
      publicId: 'job-1',
      status: 'running',
      provider: 'openai',
      level: 'quick',
      modelId: 'o4-mini-deep-research',
      startedAt: Date.now(),
      error: null,
      resultMessageId: null,
    },
  })),
}))

vi.mock('~~/server/utils/organizations/policy', async (importOriginal) => {
  return {
    ...await importOriginal<
      typeof import('~~/server/utils/organizations/policy')
    >(),
    useOrganizationPolicy: mocks.policy,
  }
})

vi.mock('~~/server/utils/files/file-governance', () => ({
  validateMessageFilePolicy: mocks.validateMessageFilePolicy,
}))

vi.mock('~~/server/utils/projects/memory', () => ({
  markProjectsMemoryStale: mocks.markProjectsMemoryStale,
}))

vi.mock('~~/server/utils/research/start', () => ({
  resolveResearchStartContext: mocks.resolveResearchStartContext,
  startResearchJobForChat: mocks.startResearchJobForChat,
}))

vi.mock('evlog', () => ({
  useLogger: () => ({
    set: mocks.loggerSet,
  }),
  log: {
    error: vi.fn(),
    warn: vi.fn(),
    info: vi.fn(),
    debug: vi.fn(),
  },
  createError: (input: {
    message?: string
    status?: number
    why?: string
  }) => {
    const exception = new Error(input.message || 'Error')

    Object.assign(exception, {
      statusCode: input.status,
      why: input.why,
    })

    return exception
  },
}))

async function getNewChatHandler() {
  const module = await import('../../../server/api/v1/chats/new/index.put')

  return module.default
}

describe('new chat API', () => {
  beforeAll(async () => {
    await getNewChatHandler()
  }, 60_000)

  beforeEach(() => {
    vi.resetModules()
    vi.clearAllMocks()
    mocks.policy.mockResolvedValue(null)
    mocks.validateMessageFilePolicy.mockResolvedValue(undefined)
    mocks.loggerSet.mockReset()
    mocks.markProjectsMemoryStale.mockResolvedValue(undefined)
    mocks.resolveResearchStartContext.mockReset()
    mocks.resolveResearchStartContext.mockResolvedValue({
      provider: { id: 'openai', name: 'OpenAI' },
      model: { id: 'o4-mini-deep-research' },
      research: { tier: 'quick', assistModel: 'gpt-5.4-nano' },
      supportedProviderId: 'openai',
      apiKey: 'decrypted-api-key',
    })
    mocks.startResearchJobForChat.mockReset()
    mocks.startResearchJobForChat.mockResolvedValue({
      job: {
        publicId: 'job-1',
        status: 'running',
        provider: 'openai',
        level: 'quick',
        modelId: 'o4-mini-deep-research',
        startedAt: Date.now(),
        error: null,
        resultMessageId: null,
      },
    })

    vi.stubGlobal('defineEventHandler', (handler: unknown) => handler)
    vi.stubGlobal('createError', (input: {
      statusCode?: number
      statusMessage?: string
      data?: unknown
    }) => {
      const exception = new Error(input.statusMessage || 'Error')

      Object.assign(exception, input)

      return exception
    })
    vi.stubGlobal('useUnauthorizedError', () => {
      throw (globalThis as any).createError({
        statusCode: 401,
        statusMessage: 'Unauthorized',
      })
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
  })

  it('bumps project activity when creating a new chat inside a project', async () => {
    const handler = await getNewChatHandler()
    const chatsInsertValues = vi.fn(() => ({
      returning: vi.fn(() => ({
        get: vi.fn(() => ({
          id: 'chat-1',
          slug: 'chat-1',
        })),
      })),
    }))
    const messagesInsertValues = vi.fn(() => ({
      returning: vi.fn(() => ({
        get: vi.fn(async () => ({
          id: 'message-db-id',
          publicId: 'message-public-id',
        })),
      })),
    }))
    const projectUpdateWhere = vi.fn(() => ({
      returning: vi.fn(async () => [{ id: 'project-1' }]),
    }))
    const projectUpdateSet = vi.fn(() => ({
      where: projectUpdateWhere,
    }))
    const db = {
      query: {
        projects: {
          findFirst: vi.fn(async () => ({ id: 'project-1' })),
        },
      },
      insert: vi.fn()
        .mockReturnValueOnce({
          values: chatsInsertValues,
        })
        .mockReturnValueOnce({
          values: messagesInsertValues,
        }),
      update: vi.fn(() => ({
        set: projectUpdateSet,
      })),
    }

    vi.stubGlobal('useDb', () => db)

    const response = await handler({
      body: {
        parts: [{ type: 'text', text: 'Hello' }],
        tools: [],
        reasoning: 'off',
        projectId: 'project-1',
      },
    } as any)

    expect(response).toEqual({ slug: 'chat-1' })
    expect(mocks.validateMessageFilePolicy).toHaveBeenCalledWith(
      1,
      null,
      [{ type: 'text', text: 'Hello' }],
    )
    expect(chatsInsertValues).toHaveBeenCalledWith(expect.objectContaining({
      userId: 1,
      projectId: 'project-1',
      activityAt: expect.any(Date),
    }))
    expect(projectUpdateSet).toHaveBeenCalledWith({
      activityAt: expect.any(Date),
    })
    expect(projectUpdateWhere).toHaveBeenCalledTimes(1)
    expect(mocks.markProjectsMemoryStale).toHaveBeenCalledWith(
      ['project-1'],
      1,
      db,
    )
    expect(mocks.startResearchJobForChat).not.toHaveBeenCalled()
  })

  it('saves nothing with a tool that the organization turned off',
    async () => {
      const handler = await getNewChatHandler()
      const insertedValues: Record<string, unknown>[] = []
      const insert = vi.fn(() => ({
        values: vi.fn((values: Record<string, unknown>) => {
          insertedValues.push(values)

          return {
            returning: () => ({
              get: async () => ({
                id: 'row-1', slug: 'chat-1', publicId: 'message-public-id',
              }),
            }),
          }
        }),
      }))
      const body = {
        parts: [{ type: 'text', text: 'Hello' }],
        tools: ['web_search'],
        reasoning: 'high',
      }

      vi.stubGlobal('useDb', () => ({ insert }))
      await handler({ body } as any)
      mocks.policy.mockResolvedValue({
        organizationName: 'Acme',
        featureRules: { 'web-search': 'off', 'high-reasoning': 'off' },
        blockedFeatures: new Set(),
        offTools: new Set(['web-search', 'high-reasoning']),
      })
      await expect(handler({ body } as any)).rejects.toMatchObject({
        statusCode: 403, message: 'Acme turned off web search',
      })
      await handler({ body: { ...body, tools: [] } } as any)

      expect(insertedValues.filter(({ role }) => role === 'user'))
        .toMatchObject([
          { tools: ['web_search'], reasoning: 'high' },
          { tools: [], reasoning: 'medium' },
        ])
    })

  it('creates the chat excluded from memory when asked to', async () => {
    const handler = await getNewChatHandler()
    const chatsInsertValues = vi.fn((_values: Record<string, unknown>) => ({
      returning: vi.fn(() => ({
        get: vi.fn(() => ({ id: 'chat-1', slug: 'chat-1' })),
      })),
    }))
    const messagesInsertValues = vi.fn(() => ({
      returning: vi.fn(() => ({
        get: vi.fn(async () => ({
          id: 'message-db-id',
          publicId: 'message-public-id',
        })),
      })),
    }))
    const db = {
      insert: vi.fn()
        .mockReturnValueOnce({ values: chatsInsertValues })
        .mockReturnValueOnce({ values: messagesInsertValues })
        .mockReturnValueOnce({ values: chatsInsertValues })
        .mockReturnValueOnce({ values: messagesInsertValues }),
    }
    const body = {
      parts: [{ type: 'text', text: 'Hello' }],
      tools: [],
      reasoning: 'off',
    }

    vi.stubGlobal('useDb', () => db)

    await handler({ body: { ...body, memoryExcluded: true } } as any)
    await handler({ body } as any)

    expect(chatsInsertValues.mock.calls[0]![0]).toMatchObject({
      userId: 1,
      memoryExcluded: true,
    })
    expect(chatsInsertValues.mock.calls[1]![0])
      .not.toHaveProperty('memoryExcluded')
  })

  it('starts a research job when research is requested', async () => {
    const handler = await getNewChatHandler()
    const chatsInsertValues = vi.fn(() => ({
      returning: vi.fn(() => ({
        get: vi.fn(() => ({
          id: 'chat-1',
          slug: 'chat-1',
        })),
      })),
    }))
    const messagesInsertValues = vi.fn(() => ({
      returning: vi.fn(() => ({
        get: vi.fn(async () => ({
          id: 'message-db-id',
          publicId: 'message-public-id',
        })),
      })),
    }))
    const db = {
      query: {
        projects: {
          findFirst: vi.fn(async () => null),
        },
      },
      insert: vi.fn()
        .mockReturnValueOnce({
          values: chatsInsertValues,
        })
        .mockReturnValueOnce({
          values: messagesInsertValues,
        }),
      update: vi.fn(() => ({
        set: vi.fn(() => ({
          where: vi.fn(async () => undefined),
        })),
      })),
    }

    vi.stubGlobal('useDb', () => db)

    const response = await handler({
      body: {
        parts: [{ type: 'text', text: 'Research this' }],
        tools: [],
        reasoning: 'off',
        model: 'gpt-5.4-nano',
        research: {
          answers: [{ id: 'q1', question: 'Scope?', answer: 'Global' }],
        },
      },
    } as any)

    expect(response).toEqual({ slug: 'chat-1' })
    expect(mocks.startResearchJobForChat).toHaveBeenCalledWith(
      expect.objectContaining({
        db,
        userId: 1,
        chat: {
          id: 'chat-1',
          slug: 'chat-1',
          projectId: null,
          organizationId: null,
        },
        userMessage: expect.objectContaining({
          id: expect.any(String),
          parts: [{ type: 'text', text: 'Research this' }],
        }),
        model: 'gpt-5.4-nano',
        answers: [{ id: 'q1', question: 'Scope?', answer: 'Global' }],
      }),
    )
  })

  it('rejects a research request without a model', async () => {
    const handler = await getNewChatHandler()

    await expect(handler({
      body: {
        parts: [{ type: 'text', text: 'Research this' }],
        tools: [],
        reasoning: 'off',
        research: {},
      },
    } as any)).rejects.toThrow(
      'A model is required to start deep research.',
    )
    expect(mocks.startResearchJobForChat).not.toHaveBeenCalled()
  })

  it('returns a soft researchError without failing the request when starting research fails', async () => {
    mocks.startResearchJobForChat.mockRejectedValue(
      Object.assign(new Error('Could not start the research job.'), {
        why: 'The research provider rejected the request.',
        fix: 'Try a different research level.',
      }),
    )

    const handler = await getNewChatHandler()
    const chatsInsertValues = vi.fn(() => ({
      returning: vi.fn(() => ({
        get: vi.fn(() => ({
          id: 'chat-1',
          slug: 'chat-1',
        })),
      })),
    }))
    const messagesInsertValues = vi.fn(() => ({
      returning: vi.fn(() => ({
        get: vi.fn(async () => ({
          id: 'message-db-id',
          publicId: 'message-public-id',
        })),
      })),
    }))
    const db = {
      query: {
        projects: {
          findFirst: vi.fn(async () => null),
        },
      },
      insert: vi.fn()
        .mockReturnValueOnce({ values: chatsInsertValues })
        .mockReturnValueOnce({ values: messagesInsertValues }),
      update: vi.fn(() => ({
        set: vi.fn(() => ({
          where: vi.fn(async () => undefined),
        })),
      })),
    }

    vi.stubGlobal('useDb', () => db)

    const response = await handler({
      body: {
        parts: [{ type: 'text', text: 'Research this' }],
        tools: [],
        reasoning: 'off',
        model: 'gpt-5.4-nano',
        research: {},
      },
    } as any)

    expect(response).toEqual({
      slug: 'chat-1',
      researchError: {
        message: 'Could not start the research job.',
        why: 'The research provider rejected the request.',
        fix: 'Try a different research level.',
      },
    })
  })

  it('rejects two search tools selected together', async () => {
    const handler = await getNewChatHandler()

    await expect(handler({
      body: {
        parts: [{ type: 'text', text: 'Hello' }],
        tools: ['web_search', 'web_search_brave'],
        reasoning: 'off',
      },
    } as any)).rejects.toEqual(expect.objectContaining({
      message: 'Invalid request body',
      why: expect.stringContaining(
        'Only one web search provider may be selected per message.',
      ),
    }))

    expect(mocks.validateMessageFilePolicy).not.toHaveBeenCalled()
  })

  it('rejects search combined with image generation', async () => {
    const handler = await getNewChatHandler()

    await expect(handler({
      body: {
        parts: [{ type: 'text', text: 'Hello' }],
        tools: ['web_search_exa', 'image_generation'],
        reasoning: 'off',
      },
    } as any)).rejects.toEqual(expect.objectContaining({
      message: 'Invalid request body',
      why: expect.stringContaining(
        'Web search and image generation cannot be combined.',
      ),
    }))

    expect(mocks.validateMessageFilePolicy).not.toHaveBeenCalled()
  })

  it('propagates a resolveResearchStartContext failure without inserting a chat row', async () => {
    mocks.resolveResearchStartContext.mockRejectedValue(
      Object.assign(
        new Error('This provider does not support deep research.'),
        { statusCode: 400 },
      ),
    )

    const handler = await getNewChatHandler()
    const chatsInsert = vi.fn()
    const db = {
      query: {
        projects: {
          findFirst: vi.fn(async () => null),
        },
      },
      insert: chatsInsert,
      update: vi.fn(() => ({
        set: vi.fn(() => ({
          where: vi.fn(async () => undefined),
        })),
      })),
    }

    vi.stubGlobal('useDb', () => db)

    await expect(handler({
      body: {
        parts: [{ type: 'text', text: 'Research this' }],
        tools: [],
        reasoning: 'off',
        model: 'gpt-5.4-nano',
        research: {},
      },
    } as any)).rejects.toThrow(
      'This provider does not support deep research.',
    )
    expect(chatsInsert).not.toHaveBeenCalled()
    expect(mocks.startResearchJobForChat).not.toHaveBeenCalled()
  })
})
