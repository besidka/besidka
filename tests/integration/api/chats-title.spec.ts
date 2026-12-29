import { beforeEach, describe, expect, it, vi } from 'vitest'
import { personalKeyScope } from '~~/server/utils/keys/resolver'

vi.mock('~~/server/utils/legal/consent', () => {
  return import('../../setup/mocks/legal-consent')
})

const mocks = vi.hoisted(() => ({
  generateChatTitle: vi.fn(async () => 'Generated title'),
  findModelPayer: vi.fn(async (): Promise<unknown> => null),
  loggerSet: vi.fn(),
  findSkillTitleSource: vi.fn(
    async (): Promise<{
      description: string
      builtinTitle: string | null
    } | null> => null,
  ),
}))

vi.mock('~~/server/utils/site/free-access-send', () => ({
  findModelPayer: mocks.findModelPayer,
}))

vi.mock('~~/server/utils/skills/runtime/invocation', () => ({
  findSkillTitleSource: mocks.findSkillTitleSource,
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

async function getTitleHandler() {
  const module = await import('../../../server/api/v1/chats/[slug]/title.patch')

  return module.default
}

async function getBuildMockChatTitle() {
  const module = await import('../../../server/api/v1/chats/[slug]/title.patch')

  return module.buildMockChatTitle
}

describe('chat title API', () => {
  beforeEach(() => {
    vi.resetModules()
    vi.clearAllMocks()
    mocks.generateChatTitle.mockResolvedValue('Generated title')
    mocks.findSkillTitleSource.mockResolvedValue(null)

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
    vi.stubGlobal('getRouterParams', (
      event: { params: unknown },
    ) => {
      return event.params
    })
    vi.stubGlobal('useUserSession', vi.fn().mockResolvedValue({
      user: { id: '1' },
    }))
    vi.stubGlobal('useChatProvider', () => ({
      provider: { id: 'openai' },
      model: { id: 'gpt-4.1-mini' },
    }))
    vi.stubGlobal('useOpenAI', vi.fn(async () => ({
      generateChatTitle: mocks.generateChatTitle,
    })))
    vi.stubGlobal('useGoogle', vi.fn(async () => ({
      generateChatTitle: mocks.generateChatTitle,
    })))
    useRuntimeConfig().researchMockEnabled = false
  })

  it('saves a generated title without bumping chat activity', async () => {
    const handler = await getTitleHandler()
    const set = vi.fn(() => ({
      where: vi.fn(() => ({
        returning: vi.fn(() => ({
          get: vi.fn(() => ({
            title: 'Generated title',
          })),
        })),
      })),
    }))
    const db = {
      query: {
        chats: {
          findFirst: vi.fn(async () => ({
            id: 'chat-1',
            title: null,
            organizationId: null,
            projectId: 'project-1',
            messages: [
              {
                parts: [{ type: 'text', text: 'Create a roadmap for Q2' }],
              },
            ],
          })),
        },
      },
      update: vi.fn(() => ({
        set,
      })),
    }

    vi.stubGlobal('useDb', () => db)

    const response = await handler({
      body: { model: 'openai:gpt-4.1-mini' },
      params: { slug: '01ARZ3NDEKTSV4RRFFQ69G5FAV' },
    } as any)

    expect(response).toBe('Generated title')
    expect(mocks.generateChatTitle).toHaveBeenCalledWith(
      'Create a roadmap for Q2',
    )
    expect(set).toHaveBeenCalledWith({
      title: 'Generated title',
    })
  })

  describe('a first message without text', () => {
    const skillPart = {
      type: 'data-skill-invocation',
      data: { skillId: 'skl1', name: 'secret-skill-name', version: 1 },
    }
    const filePart = {
      type: 'file',
      mediaType: 'text/csv',
      url: '/files/worklog.csv',
      filename: 'December worklog.csv',
    }
    const description = 'Build the monthly hours sheet from a worklog export'
    const skill = { description, builtinTitle: null }

    async function titleOf(
      parts: unknown[],
      chat: Record<string, unknown> = {},
      body: Record<string, unknown> = { model: 'openai:gpt-4.1-mini' },
    ) {
      const handler = await getTitleHandler()
      const set = vi.fn((values: { title: string }) => ({
        where: vi.fn(() => ({
          returning: vi.fn(() => ({ get: vi.fn(() => values) })),
        })),
      }))

      vi.stubGlobal('useDb', () => ({
        query: {
          chats: {
            findFirst: vi.fn(async () => ({
              id: 'chat-1',
              title: null,
              organizationId: null,
              projectId: null,
              messages: [{ parts }],
              ...chat,
            })),
          },
        },
        update: vi.fn(() => ({ set })),
      }))

      return await handler({
        body,
        params: { slug: '01ARZ3NDEKTSV4RRFFQ69G5FAV' },
      } as any)
    }

    it('titles a chat that holds only a skill from its description', async () => {
      mocks.findSkillTitleSource.mockResolvedValue(skill)

      expect(await titleOf([skillPart])).toBe('Generated title')
      expect(mocks.generateChatTitle).toHaveBeenCalledWith(description)
    })

    it('adds the attached file names and never the skill name', async () => {
      mocks.findSkillTitleSource.mockResolvedValue(skill)

      await titleOf([skillPart, filePart, { type: 'text', text: ' ' }])

      expect(mocks.generateChatTitle).toHaveBeenCalledWith(
        `${description}\n\nAttached files: December worklog.csv`,
      )
      expect(JSON.stringify(mocks.generateChatTitle.mock.calls))
        .not.toContain('secret-skill-name')
    })

    it('falls back to the first words of the description', async () => {
      mocks.findSkillTitleSource.mockResolvedValue(skill)
      mocks.generateChatTitle.mockRejectedValue(new Error('boom'))

      expect(await titleOf([skillPart, filePart]))
        .toBe('Build the monthly hours sheet from a worklog')
    })

    it('sends nothing to a gateway in a chat with Google data', async () => {
      mocks.findSkillTitleSource.mockResolvedValue(skill)

      const useGateway = vi.fn()

      vi.stubGlobal('useGateway', useGateway)

      expect(await titleOf(
        [skillPart, filePart],
        { googleDataAt: new Date() },
        { model: 'openai/gpt-5', gateway: 'openrouter' },
      )).toBe('Build the monthly hours sheet from a worklog')
      expect(useGateway).not.toHaveBeenCalled()
    })

    it('keeps file names from an allowed model in a chat with Google data', async () => {
      mocks.findSkillTitleSource.mockResolvedValue(skill)

      expect(await titleOf(
        [skillPart, filePart],
        { googleDataAt: new Date() },
        { model: 'gpt-5.4-mini' },
      )).toBe('Generated title')
      expect(mocks.generateChatTitle).toHaveBeenCalledWith(description)
    })

    it('follows the Google switch of a free model', async () => {
      mocks.findSkillTitleSource.mockResolvedValue(skill)

      for (const [offTool, title] of [
        ['google', 'Build the monthly hours sheet from a worklog'],
        ['connectors', 'Generated title'],
      ]) {
        mocks.findModelPayer.mockResolvedValueOnce({
          type: 'site', offOfferTools: new Set([offTool]),
        })

        expect(await titleOf(
          [skillPart],
          { googleDataAt: new Date() },
          { model: 'gpt-5.4-mini' },
        )).toBe(title)
      }

      expect(mocks.generateChatTitle).toHaveBeenCalledOnce()
    })

    it('uses the title of a built-in skill without a model', async () => {
      mocks.findSkillTitleSource.mockResolvedValue({
        description: 'Use when the user attached a Google Sheet',
        builtinTitle: 'Google Sheets',
      })

      expect(await titleOf(
        [skillPart, filePart],
        { googleDataAt: new Date() },
        { model: 'openai/gpt-5', gateway: 'openrouter' },
      )).toBe('Google Sheets')
      expect(mocks.generateChatTitle).not.toHaveBeenCalled()
    })

    it('keeps the default title when the skill cannot be read', async () => {
      expect(await titleOf([skillPart, filePart])).toBe('Untitled Chat')
      expect(mocks.generateChatTitle).not.toHaveBeenCalled()
    })

    it('keeps the default title for a message with only a file', async () => {
      expect(await titleOf([filePart])).toBe('Untitled Chat')
      expect(mocks.generateChatTitle).not.toHaveBeenCalled()
    })

    it('does not read the skill when the message has text', async () => {
      await titleOf([skillPart, { type: 'text', text: 'Hours for May' }])

      expect(mocks.findSkillTitleSource).not.toHaveBeenCalled()
      expect(mocks.generateChatTitle).toHaveBeenCalledWith('Hours for May')
    })
  })

  it('titles a chat that starts with a built-in command without a model', async () => {
    const handler = await getTitleHandler()
    const where = vi.fn(async () => undefined)
    const set = vi.fn(() => ({ where }))
    const db = {
      query: {
        chats: {
          findFirst: vi.fn(async () => ({
            id: 'chat-1',
            title: null,
            organizationId: null,
            projectId: null,
            messages: [{
              parts: [
                { type: 'data-command-invocation', data: { command: 'stats' } },
                { type: 'text', text: '7d private note' },
              ],
            }],
          })),
        },
      },
      update: vi.fn(() => ({ set })),
    }

    vi.stubGlobal('useDb', () => db)

    const response = await handler({
      body: { model: 'openai:gpt-4.1-mini' },
      params: { slug: '01ARZ3NDEKTSV4RRFFQ69G5FAV' },
    } as any)

    expect(response).toBe('Usage stats')
    expect(mocks.generateChatTitle).not.toHaveBeenCalled()
    expect(set).toHaveBeenCalledWith({ title: 'Usage stats' })
    expect(JSON.stringify(set.mock.calls)).not.toContain('private note')
  })

  it('substitutes the research assist model so titling never triggers a real research run', async () => {
    vi.stubGlobal('useChatProvider', () => ({
      provider: { id: 'openai' },
      model: {
        id: 'o4-mini-deep-research',
        research: {
          tier: 'quick',
          assistModel: 'gpt-5.4-nano',
          costEstimate: '~$1 / task',
          timeEstimate: '5-15 min',
          maxToolCalls: 30,
        },
      },
    }))

    const useOpenAiMock = vi.fn(async () => ({
      generateChatTitle: mocks.generateChatTitle,
    }))

    vi.stubGlobal('useOpenAI', useOpenAiMock)

    const handler = await getTitleHandler()
    const set = vi.fn(() => ({
      where: vi.fn(() => ({
        returning: vi.fn(() => ({
          get: vi.fn(() => ({
            title: 'Generated title',
          })),
        })),
      })),
    }))
    const db = {
      query: {
        chats: {
          findFirst: vi.fn(async () => ({
            id: 'chat-1',
            title: null,
            organizationId: null,
            projectId: 'project-1',
            messages: [
              { parts: [{ type: 'text', text: 'Research the best espresso machines' }] },
            ],
          })),
        },
      },
      update: vi.fn(() => ({ set })),
    }

    vi.stubGlobal('useDb', () => db)

    await handler({
      body: { model: 'openai:o4-mini-deep-research' },
      params: { slug: '01ARZ3NDEKTSV4RRFFQ69G5FAV' },
    } as any)

    expect(useOpenAiMock).toHaveBeenCalledWith(personalKeyScope(1), 'gpt-5.4-nano', [], 'off')
  })

  it('substitutes the research assist model for the google provider too', async () => {
    vi.stubGlobal('useChatProvider', () => ({
      provider: { id: 'google' },
      model: {
        id: 'deep-research-preview-04-2026',
        research: {
          tier: 'thorough',
          assistModel: 'gemini-flash-lite',
          costEstimate: '~$3 / task',
          timeEstimate: '15-30 min',
        },
      },
    }))

    const useGoogleMock = vi.fn(async () => ({
      generateChatTitle: mocks.generateChatTitle,
    }))

    vi.stubGlobal('useGoogle', useGoogleMock)

    const handler = await getTitleHandler()
    const set = vi.fn(() => ({
      where: vi.fn(() => ({
        returning: vi.fn(() => ({
          get: vi.fn(() => ({
            title: 'Generated title',
          })),
        })),
      })),
    }))
    const db = {
      query: {
        chats: {
          findFirst: vi.fn(async () => ({
            id: 'chat-1',
            title: null,
            organizationId: null,
            projectId: 'project-1',
            messages: [
              { parts: [{ type: 'text', text: 'Research the best espresso machines' }] },
            ],
          })),
        },
      },
      update: vi.fn(() => ({ set })),
    }

    vi.stubGlobal('useDb', () => db)

    await handler({
      body: { model: 'google:deep-research-preview-04-2026' },
      params: { slug: '01ARZ3NDEKTSV4RRFFQ69G5FAV' },
    } as any)

    expect(useGoogleMock).toHaveBeenCalledWith(
      personalKeyScope(1),
      'gemini-flash-lite',
      [],
      'off',
    )
  })

  it('titles a mock research chat from the topic without calling a model', async () => {
    useRuntimeConfig().researchMockEnabled = true

    const useOpenAiMock = vi.fn(async () => ({
      generateChatTitle: mocks.generateChatTitle,
    }))

    vi.stubGlobal('useOpenAI', useOpenAiMock)

    const handler = await getTitleHandler()
    const set = vi.fn(() => ({
      where: vi.fn(() => ({
        returning: vi.fn(() => ({
          get: vi.fn(() => ({
            title: 'Best espresso machines',
          })),
        })),
      })),
    }))
    const db = {
      query: {
        chats: {
          findFirst: vi.fn(async () => ({
            id: 'chat-1',
            title: null,
            organizationId: null,
            projectId: 'project-1',
            messages: [
              { parts: [{ type: 'text', text: 'mock: best espresso machines' }] },
            ],
          })),
        },
      },
      update: vi.fn(() => ({ set })),
    }

    vi.stubGlobal('useDb', () => db)

    const response = await handler({
      body: { model: 'openai:o4-mini-deep-research' },
      params: { slug: '01ARZ3NDEKTSV4RRFFQ69G5FAV' },
    } as any)

    expect(response).toBe('Best espresso machines')
    expect(set).toHaveBeenCalledWith({ title: 'best espresso machines' })
    expect(useOpenAiMock).not.toHaveBeenCalled()
    expect(mocks.generateChatTitle).not.toHaveBeenCalled()
  })

  it('does not use the mock title path when the topic has no mock: prefix', async () => {
    useRuntimeConfig().researchMockEnabled = true

    const handler = await getTitleHandler()
    const set = vi.fn(() => ({
      where: vi.fn(() => ({
        returning: vi.fn(() => ({
          get: vi.fn(() => ({
            title: 'Generated title',
          })),
        })),
      })),
    }))
    const db = {
      query: {
        chats: {
          findFirst: vi.fn(async () => ({
            id: 'chat-1',
            title: null,
            organizationId: null,
            projectId: 'project-1',
            messages: [
              { parts: [{ type: 'text', text: 'Create a roadmap for Q2' }] },
            ],
          })),
        },
      },
      update: vi.fn(() => ({ set })),
    }

    vi.stubGlobal('useDb', () => db)

    await handler({
      body: { model: 'openai:gpt-4.1-mini' },
      params: { slug: '01ARZ3NDEKTSV4RRFFQ69G5FAV' },
    } as any)

    expect(mocks.generateChatTitle).toHaveBeenCalledWith(
      'Create a roadmap for Q2',
    )
  })

  it('throws a 404 when the chat is deleted before the title is saved',
    async () => {
      const handler = await getTitleHandler()
      const set = vi.fn(() => ({
        where: vi.fn(() => ({
          returning: vi.fn(() => ({
            get: vi.fn(() => undefined),
          })),
        })),
      }))
      const db = {
        query: {
          chats: {
            findFirst: vi.fn(async () => ({
              id: 'chat-1',
              title: null,
              organizationId: null,
              projectId: 'project-1',
              messages: [
                {
                  parts: [{ type: 'text', text: 'Create a roadmap for Q2' }],
                },
              ],
            })),
          },
        },
        update: vi.fn(() => ({ set })),
      }

      vi.stubGlobal('useDb', () => db)

      await expect(handler({
        body: { model: 'openai:gpt-4.1-mini' },
        params: { slug: '01ARZ3NDEKTSV4RRFFQ69G5FAV' },
      } as any)).rejects.toMatchObject({
        status: 404,
        message: 'Chat not found.',
      })
      expect(set).toHaveBeenCalledWith({ title: 'Generated title' })
    })
})

describe('chat title API first message guards', () => {
  beforeEach(() => {
    vi.resetModules()
    vi.clearAllMocks()
    mocks.generateChatTitle.mockResolvedValue('Generated title')

    vi.stubGlobal('defineEventHandler', (handler: unknown) => handler)
    vi.stubGlobal('readValidatedBody', async (
      event: { body: unknown },
      parser: (body: unknown) => unknown,
    ) => {
      return parser(event.body)
    })
    vi.stubGlobal('getRouterParams', (
      event: { params: unknown },
    ) => {
      return event.params
    })
    vi.stubGlobal('useUserSession', vi.fn().mockResolvedValue({
      user: { id: '1' },
    }))
    vi.stubGlobal('useChatProvider', () => ({
      provider: { id: 'openai' },
      model: { id: 'gpt-4.1-mini' },
    }))
    vi.stubGlobal('useOpenAI', vi.fn(async () => ({
      generateChatTitle: mocks.generateChatTitle,
    })))
    useRuntimeConfig().researchMockEnabled = false
  })

  function createDbForParts(parts: unknown[]) {
    const set = vi.fn(() => ({
      where: vi.fn(() => ({
        returning: vi.fn(() => ({
          get: vi.fn(() => ({ title: 'saved' })),
        })),
      })),
    }))

    return {
      set,
      db: {
        query: {
          chats: {
            findFirst: vi.fn(async () => ({
              id: 'chat-1',
              title: null,
              organizationId: null,
              projectId: null,
              messages: [{ parts }],
            })),
          },
        },
        update: vi.fn(() => ({ set })),
      },
    }
  }

  async function runHandler(parts: unknown[]) {
    const handler = await getTitleHandler()
    const { db, set } = createDbForParts(parts)

    vi.stubGlobal('useDb', () => db)

    await handler({
      body: { model: 'openai:gpt-4.1-mini' },
      params: { slug: '01ARZ3NDEKTSV4RRFFQ69G5FAV' },
    } as any)

    return set
  }

  it('titles from the first text part when a file part comes first',
    async () => {
      await runHandler([
        { type: 'file', url: 'https://example.com/a.png' },
        { type: 'text', text: 'Describe this image' },
      ])

      expect(mocks.generateChatTitle)
        .toHaveBeenCalledWith('Describe this image')
    })

  it('uses the default title without a model call when there is no text',
    async () => {
      const set = await runHandler([
        { type: 'file', url: 'https://example.com/a.png' },
      ])

      expect(mocks.generateChatTitle).not.toHaveBeenCalled()
      expect(set).toHaveBeenCalledWith({ title: 'Untitled Chat' })
    })

  it('uses the default title for a whitespace-only message', async () => {
    const set = await runHandler([{ type: 'text', text: '   ' }])

    expect(mocks.generateChatTitle).not.toHaveBeenCalled()
    expect(set).toHaveBeenCalledWith({ title: 'Untitled Chat' })
  })

  it('uses the default title when generation returns an empty title',
    async () => {
      mocks.generateChatTitle.mockResolvedValue('')

      const set = await runHandler([{ type: 'text', text: 'Hello' }])

      expect(set).toHaveBeenCalledWith({ title: 'Untitled Chat' })
    })

  it('falls back to the leading words, not the mock builder, on error',
    async () => {
      mocks.generateChatTitle.mockRejectedValue(new Error('boom'))

      const set = await runHandler([
        { type: 'text', text: 'What is Cloudflare Workers?' },
      ])

      expect(set).toHaveBeenCalledWith({ title: 'What is Cloudflare Workers' })
    })
})

describe('chat title API gateway routing', () => {
  beforeEach(() => {
    vi.resetModules()
    vi.clearAllMocks()
    mocks.generateChatTitle.mockResolvedValue('Generated title')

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
    vi.stubGlobal('readValidatedBody', async (
      event: { body: unknown },
      parser: (body: unknown) => unknown,
    ) => {
      return parser(event.body)
    })
    vi.stubGlobal('getRouterParams', (
      event: { params: unknown },
    ) => {
      return event.params
    })
    vi.stubGlobal('useUserSession', vi.fn().mockResolvedValue({
      user: { id: '1' },
    }))
    vi.stubGlobal('useChatProvider', () => {
      throw new Error('useChatProvider must not be called on the gateway path')
    })
    useRuntimeConfig().researchMockEnabled = false
  })

  function createTitleDb(title = 'Generated title') {
    const set = vi.fn(() => ({
      where: vi.fn(() => ({
        returning: vi.fn(() => ({
          get: vi.fn(() => ({ title })),
        })),
      })),
    }))
    const db = {
      query: {
        chats: {
          findFirst: vi.fn(async () => ({
            id: 'chat-1',
            title: null,
            organizationId: null,
            projectId: 'project-1',
            messages: [
              { parts: [{ type: 'text', text: 'Create a roadmap for Q2' }] },
            ],
          })),
        },
      },
      update: vi.fn(() => ({ set })),
    }

    return { db, set }
  }

  it('generates a title through a gateway builder without touching the curated catalog', async () => {
    const useGatewayMock = vi.fn(async () => ({
      generateChatTitle: mocks.generateChatTitle,
    }))

    vi.stubGlobal('useGateway', useGatewayMock)

    const handler = await getTitleHandler()
    const { db, set } = createTitleDb()

    vi.stubGlobal('useDb', () => db)

    const response = await handler({
      body: {
        model: 'anthropic/claude-opus-5',
        gateway: 'openrouter',
      },
      params: { slug: '01ARZ3NDEKTSV4RRFFQ69G5FAV' },
    } as any)

    expect(response).toBe('Generated title')
    expect(useGatewayMock).toHaveBeenCalledWith(
      'openrouter',
      personalKeyScope(1),
      'anthropic/claude-opus-5',
      [],
      'off',
    )
    expect(mocks.generateChatTitle).toHaveBeenCalledWith(
      'Create a roadmap for Q2',
    )
    expect(set).toHaveBeenCalledWith({ title: 'Generated title' })
  })

  it('falls back to a truncated title and logs the failure when title '
    + 'generation throws, e.g. a Vercel free-tier restricted model',
  async () => {
    const restrictedError = Object.assign(new Error(
      'Free tier users do not have access to this model. Upgrade to '
      + 'paid credits for unrestricted access.',
    ), { statusCode: 403 })
    const useGatewayMock = vi.fn(async () => ({
      generateChatTitle: vi.fn(async () => {
        throw restrictedError
      }),
    }))

    vi.stubGlobal('useGateway', useGatewayMock)

    const handler = await getTitleHandler()
    const { db, set } = createTitleDb('Create a roadmap for Q2')

    vi.stubGlobal('useDb', () => db)

    const response = await handler({
      body: {
        model: 'google/gemini-3.1-flash-image',
        gateway: 'vercel',
      },
      params: { slug: '01ARZ3NDEKTSV4RRFFQ69G5FAV' },
    } as any)

    expect(response).toBe('Create a roadmap for Q2')
    expect(set).toHaveBeenCalledWith({ title: 'Create a roadmap for Q2' })
    expect(mocks.loggerSet).toHaveBeenCalledWith({
      attributes: {
        titleGeneration: {
          fallback: true,
          reason: 'error',
          error: expect.stringContaining('Free tier'),
          status: 403,
        },
      },
    })
  })

  it('generates a title through the cloudflare gateway builder', async () => {
    const useGatewayMock = vi.fn(async () => ({
      generateChatTitle: mocks.generateChatTitle,
    }))

    vi.stubGlobal('useGateway', useGatewayMock)

    const handler = await getTitleHandler()
    const { db, set } = createTitleDb()

    vi.stubGlobal('useDb', () => db)

    const response = await handler({
      body: {
        model: '@cf/meta/llama-3.3-70b-instruct',
        gateway: 'cloudflare',
      },
      params: { slug: '01ARZ3NDEKTSV4RRFFQ69G5FAV' },
    } as any)

    expect(response).toBe('Generated title')
    expect(useGatewayMock).toHaveBeenCalledWith(
      'cloudflare',
      personalKeyScope(1),
      '@cf/meta/llama-3.3-70b-instruct',
      [],
      'off',
    )
    expect(mocks.generateChatTitle).toHaveBeenCalledWith(
      'Create a roadmap for Q2',
    )
    expect(set).toHaveBeenCalledWith({ title: 'Generated title' })
  })
})

describe('chat title API openrouter plugin isolation', () => {
  beforeEach(() => {
    vi.unstubAllGlobals()
    vi.resetModules()
    vi.clearAllMocks()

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
    vi.stubGlobal('readValidatedBody', async (
      event: { body: unknown },
      parser: (body: unknown) => unknown,
    ) => {
      return parser(event.body)
    })
    vi.stubGlobal('getRouterParams', (
      event: { params: unknown },
    ) => {
      return event.params
    })
    vi.stubGlobal('useUserSession', vi.fn().mockResolvedValue({
      user: { id: '1' },
    }))
    vi.stubGlobal('useChatProvider', () => {
      throw new Error('useChatProvider must not be called on the gateway path')
    })
    useRuntimeConfig().researchMockEnabled = false
  })

  it('never carries the OpenRouter web plugin onto a generated title, so '
    + 'titles never trigger a second billable search', async () => {
    const set = vi.fn(() => ({
      where: vi.fn(() => ({
        returning: vi.fn(() => ({
          get: vi.fn(() => ({ title: 'Generated title' })),
        })),
      })),
    }))
    const db = {
      query: {
        chats: {
          findFirst: vi.fn(async () => ({
            id: 'chat-1',
            title: null,
            organizationId: null,
            projectId: 'project-1',
            messages: [
              { parts: [{ type: 'text', text: 'Create a roadmap for Q2' }] },
            ],
          })),
        },
        keys: {
          findFirst: vi.fn(async () => ({ apiKey: 'encrypted-key' })),
        },
      },
      update: vi.fn(() => ({ set })),
    }

    vi.stubGlobal('useDb', () => db)
    vi.stubGlobal('useDecryptText', vi.fn(async () => 'decrypted-key'))

    const useChatTitleMock = vi.fn(async () => 'Generated title')

    vi.stubGlobal('useChatTitle', useChatTitleMock)

    const { useGateway } = await import('../../../server/utils/gateways/index')

    vi.stubGlobal('useGateway', useGateway)

    const handler = await getTitleHandler()

    const response = await handler({
      body: {
        model: 'openai/gpt-5.4',
        gateway: 'openrouter',
      },
      params: { slug: '01ARZ3NDEKTSV4RRFFQ69G5FAV' },
    } as any)

    expect(response).toBe('Generated title')
    expect(useChatTitleMock).toHaveBeenCalledTimes(1)

    const titleInstance = useChatTitleMock.mock.calls[0]?.[0] as unknown as {
      settings: { plugins?: unknown[] }
    }

    expect(titleInstance.settings.plugins).toBeUndefined()
  })
})

describe('buildMockChatTitle', () => {
  it('strips the mock: prefix and collapses whitespace', async () => {
    const buildMockChatTitle = await getBuildMockChatTitle()

    expect(buildMockChatTitle('mock:   best   espresso machines')).toBe(
      'best espresso machines',
    )
  })

  it('is case-insensitive on the prefix', async () => {
    const buildMockChatTitle = await getBuildMockChatTitle()

    expect(buildMockChatTitle('MOCK: Best Espresso Machines')).toBe(
      'Best Espresso Machines',
    )
  })

  it('truncates topics longer than 60 characters with an ellipsis', async () => {
    const buildMockChatTitle = await getBuildMockChatTitle()
    const longTopic = `mock: ${'x'.repeat(80)}`

    const title = buildMockChatTitle(longTopic)

    expect(title.length).toBe(61)
    expect(title.endsWith('…')).toBe(true)
    expect(title.startsWith('x'.repeat(60))).toBe(true)
  })

  it('returns a fallback title when the topic is only the prefix', async () => {
    const buildMockChatTitle = await getBuildMockChatTitle()

    expect(buildMockChatTitle('mock:')).toBe('Mock research')
    expect(buildMockChatTitle('mock:   ')).toBe('Mock research')
  })
})
