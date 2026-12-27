import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import anthropicChart from '../../fixtures/code-execution/anthropic-chart.json'
import openaiCsv from '../../fixtures/code-execution/openai-csv.json'
import googleInlineFiles from '../../fixtures/code-execution/google-inline-files.json'
import googleStdout from '../../fixtures/code-execution/google-stdout.json'
import {
  keyProviderIdForGateway,
  readOpenRouterCost,
  readVercelGatewayCost,
  readVercelGenerationId,
} from '../../../server/utils/gateways/index'
import { personalKeyScope } from '~~/server/utils/keys/resolver'

vi.mock('~~/server/utils/legal/consent', () => {
  return import('../../setup/mocks/legal-consent')
})

// The first test imports the whole send route, over 5 s on a slow machine.
const FIRST_IMPORT_TIMEOUT_MS = 20_000

const mocks = vi.hoisted(() => ({
  streamTextOptions: [] as Array<Record<string, any>>,
  uiChunks: undefined as Array<Record<string, unknown>> | undefined,
  activeFlags: new Set<string>(),
  persistContainerFiles: vi.fn(),
  deleteCalls: [] as string[],
  uploadCalls: [] as string[],
  ownedFiles: vi.fn(),
  conversions: [] as Array<{ messages: any[] }>,
  chatMessages: [] as Array<Record<string, unknown>>,
  chatGoogleDataAt: null as Date | null,
  sendGoogleContent: { holdsGoogleContent: false, newMessage: false },
  runCodeRequestMode: 'ask' as 'blocked' | 'ask' | 'allow',
  fileRows: [] as Array<Record<string, unknown>>,
}))

function createMockUIMessageStream(messageId: string) {
  return new ReadableStream({
    start(controller) {
      const chunks = mocks.uiChunks ?? [
        { type: 'start', messageId },
        { type: 'text-start', id: 'text-1' },
        { type: 'text-delta', id: 'text-1', delta: 'Hi' },
        { type: 'text-end', id: 'text-1' },
        { type: 'finish' },
      ]

      for (const chunk of chunks) {
        controller.enqueue(chunk)
      }

      controller.close()
    },
  })
}

vi.mock('ai', async (importOriginal) => {
  const actual = await importOriginal<typeof import('ai')>()

  return {
    ...actual,
    createUIMessageStream: ({ execute }: { execute: Function }) => {
      const writer = { write: vi.fn(), merge: vi.fn() }
      const ready = execute({ writer })

      return { writer, ready }
    },
    createUIMessageStreamResponse: ({ stream }: { stream: unknown }) => stream,
    streamText: vi.fn((options: Record<string, any>) => {
      mocks.streamTextOptions.push(options)
      options.onEnd?.({ usage: { inputTokens: 1 }, steps: [] })

      return {
        consumeStream: vi.fn(),
        stream: new ReadableStream({ start(c) {
          c.close()
        } }),
        usage: Promise.resolve({ inputTokens: 1 }),
        steps: Promise.resolve([{ usage: { inputTokens: 1 } }]),
        finalStep: Promise.resolve({}),
      }
    }),
    toUIMessageStream: vi.fn((options) => {
      if (!options.generateMessageId) {
        return new ReadableStream({
          start(controller) {
            controller.enqueue({ type: 'text-start', id: 'summary' })
            controller.enqueue({
              type: 'text-delta',
              id: 'summary',
              delta: 'One file was not saved.',
            })
            controller.enqueue({ type: 'text-end', id: 'summary' })
            controller.close()
          },
        })
      }

      return createMockUIMessageStream(options.generateMessageId())
    }),
    smoothStream: vi.fn(() => undefined),
    convertToModelMessages: vi.fn(async (messages: Array<{ role: string }>) => {
      return messages.map((message) => {
        return { role: message.role, content: [{ type: 'text', text: 'x' }] }
      })
    }),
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
  log: { error: vi.fn(), warn: vi.fn(), info: vi.fn(), debug: vi.fn() },
  createError: (input: { status?: number, message?: string }) => {
    const exception = new Error(input.message || 'Error')

    Object.assign(exception, input)

    return exception
  },
}))

vi.mock('~~/server/utils/files/assistant-files', () => ({
  getModelContextFileStorageKeys: vi.fn(() => []),
  getGeneratedImageFileIds: vi.fn(() => []),
  isKnownImageGenerationModel: vi.fn(() => true),
  buildModelContextMessages: vi.fn(
    (messages: unknown) => ({ messages, omittedFiles: [] }),
  ),
  sanitizeMessagesForModelContext: vi.fn((messages: unknown) => messages),
  normalizeAssistantMessagePartsForPersistence: vi.fn(
    async (input: { parts: unknown[] }) => input.parts,
  ),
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

vi.mock('~~/server/utils/files/file-governance', async (importOriginal) => {
  const actual = await importOriginal<
    typeof import('~~/server/utils/files/file-governance')
  >()

  return {
    ...actual,
    getOwnedFilesByStorageKeys: mocks.ownedFiles,
    validateMessageFilePolicy: vi.fn(async () => undefined),
  }
})

vi.mock('~~/server/utils/features/send-features', () => ({
  resolveSendFeatures: vi.fn(async () => ({
    isFeatureActive: (flag: string) => mocks.activeFlags.has(flag),
  })),
}))

vi.mock('~~/server/utils/code-execution/run-code-request', async (
  importOriginal,
) => {
  const actual = await importOriginal<
    typeof import('~~/server/utils/code-execution/run-code-request')
  >()

  return {
    ...actual,
    loadRunCodeRequestMode: vi.fn(async () => mocks.runCodeRequestMode),
  }
})

vi.mock('~~/server/utils/tool-approval/secret', () => ({
  useToolApprovalSecret: async () => 'test-tool-approval-secret',
}))

vi.mock('~~/server/utils/code-execution/persist-container-files', () => ({
  persistContainerFiles: mocks.persistContainerFiles,
}))

vi.mock('~~/server/utils/google/data-guard', async (importOriginal) => {
  const actual = await importOriginal<
    typeof import('~~/server/utils/google/data-guard')
  >()

  return {
    ...actual,
    resolveSendGoogleContent: vi.fn(async () => mocks.sendGoogleContent),
  }
})

async function getHandler() {
  const module = await import(
    '../../../server/api/v1/chats/[slug]/index.post'
  )

  return module.default
}

function createDb() {
  const insertValues = vi.fn()
  const insertGet = vi.fn(async () => ({
    id: 'message-db-id',
    publicId: 'db-generated-public-id',
  }))
  const keysFindFirst = vi.fn(async () => ({ apiKey: 'encrypted-key' }))

  insertValues.mockImplementation(() => ({
    returning: () => ({ get: insertGet }),
    onConflictDoNothing: () => ({ returning: () => ({ get: insertGet }) }),
  }))

  return {
    db: {
      query: {
        userSettings: {
          findFirst: vi.fn(async () => ({
            memoryEnabled: false,
            chatSearchEnabled: false,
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
            googleDataAt: mocks.chatGoogleDataAt,
            messages: mocks.chatMessages,
          })),
        },
        keys: { findFirst: keysFindFirst },
        messages: { findFirst: vi.fn(async () => ({ usage: undefined })) },
      },
      select: vi.fn(() => ({
        from: () => ({ where: async () => mocks.fileRows }),
      })),
      insert: vi.fn(() => ({ values: insertValues })),
      update: vi.fn(() => ({
        set: vi.fn(() => ({ where: vi.fn(async () => undefined) })),
      })),
      batch: vi.fn(async () => []),
    },
    insertValues,
    keysFindFirst,
  }
}

function baseBody(overrides: Record<string, unknown> = {}) {
  return {
    model: 'claude-haiku-5-5',
    tools: ['code_execution'],
    reasoning: 'off',
    messages: [{
      id: 'user-public-1',
      role: 'user',
      parts: [{ type: 'text', text: 'Plot it' }],
    }],
    ...overrides,
  }
}

function getAssistantInsert(insertValues: ReturnType<typeof vi.fn>) {
  return insertValues.mock.calls.find(([value]) => {
    return value.role === 'assistant'
  })?.[0]
}

async function runHandler(body: Record<string, unknown>) {
  const handler = await getHandler()
  const created = createDb()

  vi.stubGlobal('useDb', () => created.db)

  const result = await handler({
    params: { slug: '01ARZ3NDEKTSV4RRFFQ69G5FAV' },
    body,
  } as any)

  await result.ready

  return created
}

function withMessageId(chunks: unknown[]) {
  return chunks.map((chunk) => {
    return (chunk as { type: string }).type === 'start'
      ? { type: 'start', messageId: 'assistant-1' }
      : chunk
  }) as Array<Record<string, unknown>>
}

function stubProvider(providerId: string, tools: string[], modelId: string) {
  vi.stubGlobal('useChatProvider', vi.fn(() => ({
    provider: { id: providerId },
    model: {
      id: modelId,
      name: modelId,
      tools,
      toolCall: true,
      modalities: { input: ['text'], output: ['text'] },
    },
  })))
}

describe('chat send pipeline: provider code execution', () => {
  const useAnthropic = vi.fn()
  const useOpenAI = vi.fn()
  const useGoogle = vi.fn()

  beforeEach(async () => {
    vi.resetModules()
    vi.clearAllMocks()

    const { convertFilesForAI } = await import(
      '~~/server/utils/files/convert-files-for-ai'
    )

    mocks.streamTextOptions = []
    mocks.conversions = []
    mocks.uiChunks = undefined
    mocks.activeFlags = new Set(['code-execution', 'code-execution.files'])
    mocks.deleteCalls = []
    mocks.uploadCalls = []
    mocks.chatMessages = []
    mocks.fileRows = []
    mocks.chatGoogleDataAt = null
    mocks.sendGoogleContent = { holdsGoogleContent: false, newMessage: false }
    mocks.runCodeRequestMode = 'ask'
    mocks.ownedFiles.mockResolvedValue(
      new Map([['key1.csv', {
        id: 'f1',
        storageKey: 'key1.csv',
        size: 4,
        type: 'text/csv',
      }]]),
    )
    mocks.persistContainerFiles.mockResolvedValue({
      saved: [{
        fileId: 'file-row-1',
        url: '/files/abc.png?generated=1',
        filename: 'chart.png',
        mediaType: 'image/png',
        bytes: 10,
      }],
      skipped: [],
      provenanceMissing: 0,
    })

    useAnthropic.mockImplementation(async (
      _userId: string,
      _model: string,
      tools: string[],
    ) => ({
      instance: {},
      tools: tools.includes('code_execution')
        ? { tools: { code_execution: { id: 'anthropic.code_execution' } } }
        : {},
      providerOptions: {},
    }))
    useOpenAI.mockResolvedValue({
      instance: {},
      tools: { tools: { code_execution: { id: 'openai.code_interpreter' } } },
      providerOptions: {},
    })
    useGoogle.mockResolvedValue({
      instance: {},
      tools: { tools: { code_execution: { id: 'google.code_execution' } } },
      providerOptions: {},
    })

    vi.stubGlobal('useAnthropic', useAnthropic)
    vi.stubGlobal('useOpenAI', useOpenAI)
    vi.stubGlobal('useGoogle', useGoogle)
    vi.stubGlobal('fetch', vi.fn(async (url: string, init?: RequestInit) => {
      if (init?.method === 'DELETE') {
        mocks.deleteCalls.push(String(url))
      }

      if (init?.method === 'POST') {
        mocks.uploadCalls.push(String(url))

        return new Response(JSON.stringify({ id: 'file_in_1' }), {
          status: 200,
        })
      }

      return new Response(null, { status: 200 })
    }))
    vi.stubGlobal('useFileStorage', () => ({
      get: vi.fn(async (key: string) => ({
        arrayBuffer: async () => (
          key.endsWith('.text.md')
            ? new TextEncoder().encode('Quarterly numbers').buffer
            : new ArrayBuffer(4)
        ),
        text: async () => 'a,b',
      })),
    }))
    vi.stubGlobal('defineEventHandler', (handler: unknown) => handler)
    vi.stubGlobal('getRequestURL', () => {
      return new URL('http://localhost/api/v1/chats/test')
    })
    vi.stubGlobal('createError', (input: {
      statusCode?: number
      status?: number
      message?: string
    }) => {
      const exception = new Error(input.message || 'Error')

      Object.assign(exception, {
        statusCode: input.statusCode ?? input.status,
        ...input,
      })

      return exception
    })
    vi.stubGlobal('getRouterParams', (event: { params: unknown }) => {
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
      vi.fn().mockResolvedValue({ user: { id: '1' } }),
    )
    vi.stubGlobal('validateMessageFilePolicy', vi.fn(async () => undefined))
    vi.stubGlobal('convertFilesForAI', async (
      messages: Parameters<typeof convertFilesForAI>[0],
      options: Parameters<typeof convertFilesForAI>[1],
    ) => {
      const result = await convertFilesForAI(messages, options)

      mocks.conversions.push(result)

      return result
    })
    vi.stubGlobal('useEvent', () => ({}))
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
    vi.stubGlobal('useRuntimeConfig', vi.fn(() => ({
      public: {
        openaiCodeInterpreterCostPerSessionUsd: '0.03',
      },
    })))
    vi.stubGlobal('keyProviderIdForGateway', keyProviderIdForGateway)
    vi.stubGlobal('readOpenRouterCost', readOpenRouterCost)
    vi.stubGlobal('readVercelGatewayCost', readVercelGatewayCost)
    vi.stubGlobal('readVercelGenerationId', readVercelGenerationId)
  })

  describe('skill scripts in the Anthropic container', () => {
    const container = {
      skills: [{
        type: 'custom',
        providerReference: { anthropic: 'skill_01' },
        version: '1759178010',
      }],
    }

    afterEach(() => {
      vi.doUnmock('~~/server/utils/skills/send-container-options')
    })

    function mockScriptsRun(run: Record<string, unknown> | null) {
      vi.doMock('~~/server/utils/skills/send-container-options', async (
        importOriginal,
      ) => {
        const actual = await importOriginal<
          typeof import('~~/server/utils/skills/send-container-options')
        >()

        return {
          ...actual,
          prepareSkillScriptsForSend: vi.fn(async () => run ?? {
            gate: {
              isActive: false,
              isGrantMatched: false,
              skillNames: [],
              definitionHash: null,
              tools: {},
              approvalEntries: new Map(),
            },
            eligibleSkills: [],
            attach: async () => ({
              container: null,
              attachedCount: 0,
              failed: false,
            }),
          }),
        }
      })
    }

    it('sends container.skills and the sandbox line when the chat holds a grant', async () => {
      stubProvider('anthropic', ['code_execution'], 'claude-haiku-5-5')
      mockScriptsRun({
        gate: {
          isActive: true,
          isGrantMatched: true,
          skillNames: ['data-report'],
          definitionHash: 'hash',
          tools: {},
          approvalEntries: new Map(),
        },
        eligibleSkills: [],
        attach: vi.fn(async () => ({
          container,
          attachedCount: 1,
          failed: false,
        })),
      })

      await runHandler(baseBody())

      const options = mocks.streamTextOptions[0]!

      expect(options.providerOptions.anthropic.container).toEqual(container)
      expect(Object.keys(options.tools ?? {}))
        .not.toContain('run_skill_scripts')
      expect(String(options.instructions)).toContain(
        'scripts of these skills are available in the code sandbox: data-report',
      )
    }, FIRST_IMPORT_TIMEOUT_MS)

    it('registers the gate tool and attaches nothing before the user allowed it', async () => {
      stubProvider('anthropic', ['code_execution'], 'claude-haiku-5-5')

      const gateTool = {
        description: 'gate',
        inputSchema: {},
        requiresFollowUpTurn: true,
        execute: vi.fn(),
      }

      mockScriptsRun({
        gate: {
          isActive: true,
          isGrantMatched: false,
          skillNames: ['data-report'],
          definitionHash: 'hash',
          tools: { run_skill_scripts: gateTool },
          approvalEntries: new Map(),
        },
        eligibleSkills: [],
        attach: vi.fn(async () => ({
          container: null,
          attachedCount: 0,
          failed: false,
        })),
      })

      await runHandler(baseBody())

      const options = mocks.streamTextOptions[0]!

      expect(options.providerOptions.anthropic?.container).toBeUndefined()
      expect(Object.keys(options.tools ?? {})).toContain('run_skill_scripts')
      expect(String(options.instructions)).toContain('call run_skill_scripts')
    })

    it('leaves the send as it was when scripts do not apply', async () => {
      stubProvider('anthropic', ['code_execution'], 'claude-haiku-5-5')
      mockScriptsRun(null)

      await runHandler(baseBody())

      const options = mocks.streamTextOptions[0]!

      expect(options.providerOptions.anthropic?.container).toBeUndefined()
      expect(Object.keys(options.tools ?? {}))
        .not.toContain('run_skill_scripts')
      expect(String(options.instructions)).not.toContain('run_skill_scripts')
    })

    it('does not run for an OpenAI or Google send', async () => {
      const prepare = vi.fn()

      vi.doMock('~~/server/utils/skills/send-container-options', async (
        importOriginal,
      ) => {
        const actual = await importOriginal<
          typeof import('~~/server/utils/skills/send-container-options')
        >()

        return { ...actual, prepareSkillScriptsForSend: prepare }
      })
      prepare.mockImplementation(async (
        input: { isDirectAnthropic: boolean },
      ) => {
        expect(input.isDirectAnthropic).toBe(false)

        return {
          gate: {
            isActive: false,
            isGrantMatched: false,
            skillNames: [],
            definitionHash: null,
            tools: {},
            approvalEntries: new Map(),
          },
          eligibleSkills: [],
          attach: async () => ({
            container: null,
            attachedCount: 0,
            failed: false,
          }),
        }
      })
      stubProvider('openai', ['code_execution'], 'gpt-5.5')

      await runHandler(baseBody({ model: 'gpt-5.5' }))

      expect(prepare).toHaveBeenCalledTimes(1)
      expect(mocks.streamTextOptions[0]!.providerOptions.anthropic)
        .toBeUndefined()
    })
  })

  it('registers the tool for Anthropic, saves the files, persists a compact part and deletes provider copies', async () => {
    stubProvider('anthropic', ['code_execution'], 'claude-haiku-5-5')
    mocks.uiChunks = withMessageId(anthropicChart)

    const { insertValues } = await runHandler(baseBody())

    expect(useAnthropic).toHaveBeenCalledWith(
      personalKeyScope(1),
      'claude-haiku-5-5',
      ['code_execution'],
      'off',
    )
    expect(mocks.streamTextOptions[0]?.tools).toEqual({
      code_execution: expect.anything(),
      save_run_code_files: expect.anything(),
    })
    expect(mocks.streamTextOptions[0]?.toolChoice).toBeUndefined()
    expect(String(mocks.streamTextOptions[0]?.instructions))
      .toContain('call save_run_code_files')

    const assistant = getAssistantInsert(insertValues)
    const serialized = JSON.stringify(assistant?.parts)

    expect(assistant?.parts).toEqual(expect.arrayContaining([
      expect.objectContaining({
        type: 'tool-code_execution',
        state: 'output-available',
        input: expect.objectContaining({ language: 'python' }),
        output: { stdout: '', stderr: '', returnCode: 0 },
      }),
      expect.objectContaining({
        type: 'file',
        url: '/files/abc.png?generated=1',
        filename: 'chart.png',
      }),
    ]))
    expect(serialized).not.toContain('file_chart')
    expect(serialized).not.toContain('ENCRYPTED-PAYLOAD-MUST-NOT-LEAK')
    expect(mocks.deleteCalls).toEqual([
      'https://api.anthropic.com/v1/files/file_chart',
      'https://api.anthropic.com/v1/files/file_archive',
    ])
  })

  it('adds an honest note to the reply when files were skipped (BES-574)', async () => {
    stubProvider('anthropic', ['code_execution'], 'claude-haiku-5-5')
    mocks.uiChunks = withMessageId(anthropicChart)
    mocks.persistContainerFiles.mockResolvedValue({
      saved: [{
        fileId: 'file-row-1',
        url: '/files/abc.png?generated=1',
        filename: 'chart.png',
        mediaType: 'image/png',
        bytes: 10,
      }],
      skipped: [{ filename: 'archive.zip', reason: 'type-not-allowed' }],
      provenanceMissing: 0,
    })

    const { insertValues } = await runHandler(baseBody())

    expect(mocks.streamTextOptions).toHaveLength(2)

    const summaryOptions = mocks.streamTextOptions[1]!

    expect(summaryOptions.tools).toBeUndefined()
    expect(summaryOptions.instructions).toContain('were not saved')
    expect(JSON.stringify(summaryOptions.messages)).toContain('archive.zip')

    const assistant = getAssistantInsert(insertValues)

    expect(JSON.stringify(assistant?.parts))
      .toContain('One file was not saved.')
  })

  it('adds no note when every file was saved', async () => {
    stubProvider('anthropic', ['code_execution'], 'claude-haiku-5-5')
    mocks.uiChunks = withMessageId(anthropicChart)

    await runHandler(baseBody())

    expect(mocks.streamTextOptions).toHaveLength(1)
  })

  it('keeps OpenAI container ids out of the stored message and deletes the container', async () => {
    stubProvider('openai', ['code_execution'], 'gpt-6-luna')
    mocks.uiChunks = withMessageId(openaiCsv)

    const { insertValues } = await runHandler(baseBody({
      model: 'gpt-6-luna',
    }))
    const serialized = JSON.stringify(
      getAssistantInsert(insertValues)?.parts,
    )

    expect(serialized).not.toContain('cntr_01')
    expect(serialized).not.toContain('cfile_01')
    expect(serialized).not.toContain('container_file_citation')
    expect(mocks.deleteCalls).toEqual([
      'https://api.openai.com/v1/containers/cntr_01',
    ])
  })

  it('shows Gemini output and never touches provider files', async () => {
    stubProvider('google', ['code_execution'], 'gemini-3.8-flash')
    mocks.uiChunks = withMessageId(googleStdout)

    const { insertValues } = await runHandler(baseBody({
      model: 'gemini-3.8-flash',
    }))

    expect(getAssistantInsert(insertValues)?.parts).toEqual(
      expect.arrayContaining([
        expect.objectContaining({
          type: 'tool-code_execution',
          output: { stdout: '45\n', stderr: '', returnCode: 0 },
        }),
      ]),
    )
    expect(mocks.persistContainerFiles).not.toHaveBeenCalled()
    expect(mocks.deleteCalls).toEqual([])
  })

  it('saves the files Gemini returns inline and stores no image notice (BES-585)', async () => {
    stubProvider('google', ['code_execution'], 'gemini-3.8-flash')
    mocks.uiChunks = withMessageId(googleInlineFiles)
    mocks.persistContainerFiles.mockResolvedValueOnce({
      saved: [{
        fileId: 'file-row-1',
        url: '/files/dice.png?generated=1',
        filename: 'dice.png',
        mediaType: 'image/png',
        bytes: 10,
      }],
      skipped: [],
      provenanceMissing: 0,
    })

    const { insertValues } = await runHandler(baseBody({
      model: 'gemini-3.8-flash',
    }))
    const parts = getAssistantInsert(insertValues)?.parts
    const serialized = JSON.stringify(parts)

    expect(parts).toEqual(expect.arrayContaining([
      expect.objectContaining({
        type: 'file',
        filename: 'dice.png',
        url: '/files/dice.png?generated=1',
      }),
    ]))
    expect(serialized).not.toContain('could not be saved')
    expect(serialized).not.toContain('base64')
    expect(mocks.persistContainerFiles).toHaveBeenCalledTimes(1)
    expect(mocks.deleteCalls).toEqual([])
  })

  it('drops the tool, starts no session and spends nothing while the feature is off for the user', async () => {
    stubProvider('anthropic', ['code_execution'], 'claude-haiku-5-5')
    mocks.activeFlags = new Set()

    const { keysFindFirst } = await runHandler(baseBody())

    expect(useAnthropic).toHaveBeenCalledWith(
      personalKeyScope(1),
      'claude-haiku-5-5',
      [],
      'off',
    )
    expect(mocks.streamTextOptions[0]?.tools).toBeUndefined()
    expect(keysFindFirst).not.toHaveBeenCalled()
    expect(mocks.deleteCalls).toEqual([])
  })

  it('refuses the tool on a model that does not advertise it', async () => {
    stubProvider('anthropic', [], 'claude-haiku-5-5')

    await expect(runHandler(baseBody())).rejects.toMatchObject({
      status: 400,
    })
    expect(useAnthropic).not.toHaveBeenCalled()
  })

  it.each(['deepseek', 'moonshotai', 'qwen', 'xai'])(
    'refuses the tool for %s even if a model were to advertise it',
    async (providerId) => {
      stubProvider(providerId, ['code_execution'], 'some-model')

      await expect(runHandler(baseBody({ model: 'some-model' })))
        .rejects.toMatchObject({ status: 400 })
      expect(mocks.streamTextOptions).toHaveLength(0)
    },
  )

  it('rejects the tool for every gateway model', async () => {
    await expect(runHandler(baseBody({
      model: 'vercel:anthropic/claude-haiku-4.5',
    }))).rejects.toMatchObject({ status: 400 })
    expect(mocks.streamTextOptions).toHaveLength(0)
  })

  it('deletes the provider copies even when the stream fails before it finishes', async () => {
    stubProvider('anthropic', ['code_execution'], 'claude-haiku-5-5')
    mocks.uiChunks = withMessageId(
      anthropicChart.filter((chunk) => {
        return chunk.type !== 'finish-step' && chunk.type !== 'finish'
      }),
    )
    mocks.uiChunks.push({ type: 'error', errorText: 'provider failed' })

    await runHandler(baseBody())

    expect(mocks.persistContainerFiles).not.toHaveBeenCalled()
    expect(mocks.deleteCalls).toEqual([
      'https://api.anthropic.com/v1/files/file_chart',
      'https://api.anthropic.com/v1/files/file_archive',
    ])
  })

  describe('Office and JSON files with Run code', () => {
    const DOCX = 'application/vnd.openxmlformats-officedocument.wordprocessingml.document'

    function stubOwned(
      key: string,
      type: string,
      overrides: Record<string, unknown> = {},
    ) {
      mocks.ownedFiles.mockResolvedValue(new Map([[key, {
        id: 'f1',
        storageKey: key,
        size: 4,
        type,
        textStatus: null,
        textBytes: null,
        textVersion: null,
        ...overrides,
      }]]))
    }

    function bodyWith(
      key: string,
      mediaType: string,
      filename: string,
      overrides: Record<string, unknown> = {},
    ) {
      return baseBody({
        messages: [{
          id: 'user-public-1',
          role: 'user',
          parts: [
            { type: 'text', text: 'Use it' },
            { type: 'file', mediaType, filename, url: `/files/${key}` },
          ],
        }],
        ...overrides,
      })
    }

    function getModelContainerUploads() {
      const messages = mocks.streamTextOptions[0]?.messages as Array<{
        content: unknown
      }>

      return messages.flatMap((message) => {
        return Array.isArray(message.content) ? message.content : []
      }).filter((part: any) => part.providerOptions?.anthropic?.containerUpload)
    }

    function getConvertedParts() {
      return mocks.conversions[0]?.messages.flatMap((message) => {
        return message.parts
      }) as Array<Record<string, any>>
    }

    function getConvertedFileParts() {
      return getConvertedParts().filter(part => part.type === 'file')
    }

    function getConvertedText() {
      return getConvertedParts()
        .filter(part => part.type === 'text')
        .map(part => part.text)
        .join('\n')
    }

    it('uploads an Office file with no readable text on Anthropic and sends no raw part', async () => {
      stubProvider('anthropic', ['code_execution'], 'claude-haiku-5-5')
      stubOwned('plan.docx', DOCX, { textStatus: 'failed' })

      await runHandler(bodyWith('plan.docx', DOCX, 'plan.docx'))

      expect(mocks.uploadCalls).toEqual(['https://api.anthropic.com/v1/files'])
      expect(getConvertedFileParts()).toEqual([])
      expect(getConvertedText()).toContain('Available in the code sandbox')
      expect(getModelContainerUploads()).toHaveLength(1)
    })

    it('gives the model the extracted text and still uploads the file', async () => {
      stubProvider('anthropic', ['code_execution'], 'claude-haiku-5-5')
      stubOwned('plan.docx', DOCX, {
        textStatus: 'ready',
        textBytes: 17,
        textVersion: 1,
      })

      await runHandler(bodyWith('plan.docx', DOCX, 'plan.docx'))

      expect(mocks.uploadCalls).toEqual(['https://api.anthropic.com/v1/files'])
      expect(getConvertedText()).toContain('Quarterly numbers')
      expect(getConvertedFileParts()).toEqual([])
      expect(getModelContainerUploads()).toHaveLength(1)
    })

    it('uploads a re-attached JSON output for OpenAI and sends no raw part', async () => {
      stubProvider('openai', ['code_execution'], 'gpt-6-luna')
      stubOwned('out.json', 'application/json')

      await runHandler({
        ...bodyWith('out.json', 'application/json', 'out.json'),
        model: 'gpt-6-luna',
      })

      expect(mocks.uploadCalls).toEqual(['https://api.openai.com/v1/files'])
      expect(useOpenAI).toHaveBeenCalledWith(
        personalKeyScope(1),
        'gpt-6-luna',
        ['code_execution'],
        'off',
        expect.any(String),
        ['file_in_1'],
      )
      expect(getConvertedFileParts()).toEqual([])
    })

    it('keeps the Office part inline for Gemini, which takes attachments inline', async () => {
      stubProvider('google', ['code_execution'], 'gemini-3.1-pro')
      stubOwned('plan.docx', DOCX, { textStatus: 'failed' })

      await runHandler({
        ...bodyWith('plan.docx', DOCX, 'plan.docx'),
        model: 'gemini-3.1-pro',
      })

      expect(mocks.uploadCalls).toEqual([])
      expect(getConvertedFileParts()).toEqual([
        expect.objectContaining({ mediaType: DOCX }),
      ])
    })

    it('refuses an unreadable Office file when the sandbox gets no files', async () => {
      stubProvider('anthropic', ['code_execution'], 'claude-haiku-5-5')
      stubOwned('plan.docx', DOCX, { textStatus: 'failed' })
      mocks.activeFlags = new Set(['code-execution'])

      await expect(runHandler(bodyWith('plan.docx', DOCX, 'plan.docx')))
        .rejects.toMatchObject({ status: 400 })
      expect(mocks.uploadCalls).toEqual([])
    })

    it('refuses a JSON file without Run code', async () => {
      stubProvider('anthropic', ['code_execution'], 'claude-haiku-5-5')
      stubOwned('out.json', 'application/json')

      await expect(runHandler(bodyWith(
        'out.json',
        'application/json',
        'out.json',
        { tools: [] },
      ))).rejects.toMatchObject({
        status: 400,
        message: 'out.json cannot be sent to claude-haiku-5-5.',
      })
    })
  })

  describe('with an attached file', () => {
    function bodyWithAttachment() {
      return baseBody({
        messages: [{
          id: 'user-public-1',
          role: 'user',
          parts: [
            { type: 'text', text: 'Plot it' },
            {
              type: 'file',
              mediaType: 'text/csv',
              filename: 'data.csv',
              url: '/files/key1.csv',
            },
          ],
        }],
      })
    }

    it('uploads it for the container, hands it over as a container upload and deletes it after the turn', async () => {
      stubProvider('anthropic', ['code_execution'], 'claude-haiku-5-5')

      await runHandler(bodyWithAttachment())

      expect(mocks.uploadCalls).toEqual(['https://api.anthropic.com/v1/files'])

      const messages = mocks.streamTextOptions[0]?.messages as Array<{
        role: string
        content: Array<Record<string, any>>
      }>
      const lastContent = messages.at(-1)?.content

      expect(lastContent).toContainEqual(expect.objectContaining({
        type: 'file',
        data: { anthropic: 'file_in_1' },
        providerOptions: { anthropic: { containerUpload: true } },
      }))
      expect(mocks.deleteCalls).toContain(
        'https://api.anthropic.com/v1/files/file_in_1',
      )
      expect(String(mocks.streamTextOptions[0]?.instructions)).toContain(
        'files of the chat are available inside the sandbox: data.csv',
      )
    })

    it('hands Run code turned on by hand the files attached earlier in '
      + 'the chat', async () => {
      stubProvider('anthropic', ['code_execution'], 'claude-haiku-5-5')
      mocks.chatMessages = [{
        id: 20,
        publicId: 'user-earlier',
        role: 'user',
        parts: [{
          type: 'file',
          mediaType: 'image/webp',
          filename: 'photo.webp',
          url: '/files/photo-key.webp',
        }],
        createdAt: new Date('2026-12-10T10:00:00Z'),
      }, {
        id: 21,
        publicId: 'assistant-earlier',
        role: 'assistant',
        parts: [{ type: 'text', text: 'A red square.' }],
        createdAt: new Date('2026-12-10T10:00:05Z'),
      }]
      mocks.fileRows = [{
        id: 'file-photo',
        name: 'photo.webp',
        storageKey: 'photo-key.webp',
        type: 'image/webp',
        size: 2048,
        source: 'upload',
        expiresAt: null,
        originMessageId: null,
        externalSource: null,
        googleDerivedAt: null,
      }]

      await runHandler(baseBody())

      expect(mocks.uploadCalls).toEqual(['https://api.anthropic.com/v1/files'])
      expect(String(mocks.streamTextOptions[0]?.instructions)).toContain(
        'files of the chat are available inside the sandbox: photo.webp',
      )
    })

    it('uploads nothing while code-execution.files is off', async () => {
      stubProvider('anthropic', ['code_execution'], 'claude-haiku-5-5')
      mocks.activeFlags = new Set(['code-execution'])

      await runHandler(bodyWithAttachment())

      expect(mocks.uploadCalls).toEqual([])
      expect(mocks.deleteCalls).toEqual([])
    })

    it('deletes the upload when provider setup fails after it', async () => {
      stubProvider('anthropic', ['code_execution'], 'claude-haiku-5-5')
      useAnthropic.mockRejectedValueOnce(new Error('provider setup failed'))

      await runHandler(bodyWithAttachment())

      expect(mocks.uploadCalls).toHaveLength(1)
      expect(mocks.streamTextOptions).toHaveLength(0)
      expect(mocks.deleteCalls).toEqual([
        'https://api.anthropic.com/v1/files/file_in_1',
      ])
    })

    it('deletes the upload when the send fails after the stream started', async () => {
      stubProvider('anthropic', ['code_execution'], 'claude-haiku-5-5')
      mocks.uiChunks = [
        { type: 'start', messageId: 'assistant-1' },
        { type: 'error', errorText: 'provider failed' },
      ]

      await runHandler(bodyWithAttachment())

      expect(mocks.deleteCalls).toContain(
        'https://api.anthropic.com/v1/files/file_in_1',
      )
    })

    it('hands OpenAI the uploaded id as a container file and deletes it', async () => {
      stubProvider('openai', ['code_execution'], 'gpt-6-luna')

      await runHandler({ ...bodyWithAttachment(), model: 'gpt-6-luna' })

      expect(mocks.uploadCalls).toEqual(['https://api.openai.com/v1/files'])
      expect(useOpenAI).toHaveBeenCalledWith(
        personalKeyScope(1),
        'gpt-6-luna',
        ['code_execution'],
        'off',
        expect.any(String),
        ['file_in_1'],
      )
      expect(mocks.deleteCalls).toContain(
        'https://api.openai.com/v1/files/file_in_1',
      )
    })
  })

  describe('in a chat with Google content (BES-519)', () => {
    const XLSX = 'application/vnd.openxmlformats-officedocument.'
      + 'spreadsheetml.sheet'

    function attachedGoogleCopyBody() {
      mocks.ownedFiles.mockResolvedValue(new Map([['sheet.xlsx', {
        id: 'f-google',
        storageKey: 'sheet.xlsx',
        size: 4,
        type: XLSX,
        textStatus: null,
        textBytes: null,
        textVersion: null,
      }]]))
      mocks.sendGoogleContent = { holdsGoogleContent: true, newMessage: true }

      return baseBody({
        model: 'gpt-6-luna',
        messages: [{
          id: 'user-public-1',
          role: 'user',
          parts: [
            { type: 'text', text: 'Fix the totals' },
            {
              type: 'file',
              mediaType: XLSX,
              filename: 'Budget.xlsx',
              url: '/files/sheet.xlsx',
            },
          ],
        }],
      })
    }

    function gmailReadHistory() {
      return [
        {
          id: 10,
          publicId: 'user-earlier',
          role: 'user',
          parts: [{ type: 'text', text: 'Read the thread from Ann' }],
          createdAt: new Date('2026-11-29T10:00:00Z'),
        },
        {
          id: 11,
          publicId: 'assistant-earlier',
          role: 'assistant',
          parts: [
            {
              type: 'tool-google__gmail_read_thread',
              toolCallId: 'call-gmail',
              state: 'output-available',
              input: { threadId: 'thread-1' },
              output: {
                references: [{ id: 'thread-1', kind: 'gmail-thread' }],
                bodyRemoved: true,
              },
            },
            { type: 'text', text: 'Ann asked for the budget.' },
          ],
          createdAt: new Date('2026-11-29T10:00:05Z'),
        },
      ]
    }

    it('declares Run code and uploads an attached Google copy on direct '
      + 'OpenAI, and marks the output files as Google-derived', async () => {
      stubProvider('openai', ['code_execution'], 'gpt-6-luna')
      mocks.uiChunks = withMessageId(openaiCsv)

      await runHandler(attachedGoogleCopyBody())

      expect(mocks.uploadCalls).toEqual(['https://api.openai.com/v1/files'])
      expect(useOpenAI).toHaveBeenCalledWith(
        personalKeyScope(1),
        'gpt-6-luna',
        ['code_execution'],
        'off',
        expect.any(String),
        ['file_in_1'],
      )
      expect(mocks.streamTextOptions[0]?.tools).toHaveProperty(
        'code_execution',
      )
      expect(mocks.persistContainerFiles).toHaveBeenCalledWith(
        expect.objectContaining({ googleDerived: true }),
      )
    })

    it('declares Run code on Anthropic with only the sticky flag and no '
      + 'Google tool result in the chat', async () => {
      stubProvider('anthropic', ['code_execution'], 'claude-haiku-5-5')
      mocks.chatGoogleDataAt = new Date('2026-11-29T09:00:00Z')

      await runHandler(baseBody())

      expect(useAnthropic).toHaveBeenCalledWith(
        personalKeyScope(1),
        'claude-haiku-5-5',
        ['code_execution'],
        'off',
      )
    })

    it('offers no Run code once a Gmail read returned content earlier in '
      + 'the chat', async () => {
      stubProvider('openai', ['code_execution'], 'gpt-6-luna')
      useOpenAI.mockImplementation(async (
        _userId: string,
        _model: string,
        tools: string[],
      ) => ({
        instance: {},
        tools: tools.includes('code_execution')
          ? { tools: { code_execution: { id: 'openai.code_interpreter' } } }
          : {},
        providerOptions: {},
      }))
      mocks.chatGoogleDataAt = new Date('2026-11-29T10:00:05Z')
      mocks.chatMessages = gmailReadHistory()

      await runHandler(baseBody({ model: 'gpt-6-luna' }))

      expect(mocks.uploadCalls).toEqual([])
      expect(useOpenAI).toHaveBeenCalledWith(
        personalKeyScope(1),
        'gpt-6-luna',
        [],
        'off',
        expect.any(String),
      )
      expect(mocks.streamTextOptions[0]?.tools ?? {})
        .not.toHaveProperty('code_execution')
    })

    it('offers no Run code after a Gmail read even without the sticky flag, '
      + 'in a chat from before it', async () => {
      stubProvider('anthropic', ['code_execution'], 'claude-haiku-5-5')
      mocks.chatMessages = gmailReadHistory()

      await runHandler(baseBody())

      expect(useAnthropic).toHaveBeenCalledWith(
        personalKeyScope(1),
        'claude-haiku-5-5',
        [],
        'off',
      )
    })

    it('keeps Run code when the only Google tool result is the picked-file '
      + 'list', async () => {
      stubProvider('anthropic', ['code_execution'], 'claude-haiku-5-5')
      mocks.chatGoogleDataAt = new Date('2026-11-29T10:00:05Z')
      mocks.chatMessages = [{
        id: 11,
        publicId: 'assistant-earlier',
        role: 'assistant',
        parts: [{
          type: 'tool-google__drive_list_picked',
          toolCallId: 'call-list',
          state: 'output-available',
          input: {},
          output: {
            references: [{ id: 'file-1', kind: 'drive-file' }],
          },
        }],
        createdAt: new Date('2026-11-29T10:00:05Z'),
      }]

      await runHandler(baseBody())

      expect(useAnthropic).toHaveBeenCalledWith(
        personalKeyScope(1),
        'claude-haiku-5-5',
        ['code_execution'],
        'off',
      )
    })
  })
  describe('Run code on request (BES-527)', () => {
    it('offers request_run_code when Run code is available but off',
      async () => {
        stubProvider('anthropic', ['code_execution'], 'claude-haiku-5-5')
        mocks.activeFlags = new Set(['code-execution', 'tool-approvals'])

        await runHandler(baseBody({ tools: [] }))

        const options = mocks.streamTextOptions.at(-1)!

        expect(Object.keys(options.tools ?? {}))
          .toContain('request_run_code')
        expect(Object.keys(options.tools ?? {}))
          .not.toContain('code_execution')
      })

    it('does not offer it when the user turned Run code on, set it to '
      + 'Never, or approvals are off', async () => {
      stubProvider('anthropic', ['code_execution'], 'claude-haiku-5-5')
      mocks.activeFlags = new Set(['code-execution', 'tool-approvals'])

      await runHandler(baseBody())

      expect(Object.keys(mocks.streamTextOptions.at(-1)!.tools ?? {}))
        .not.toContain('request_run_code')

      mocks.runCodeRequestMode = 'blocked'
      await runHandler(baseBody({ tools: [] }))

      expect(Object.keys(mocks.streamTextOptions.at(-1)!.tools ?? {}))
        .not.toContain('request_run_code')

      mocks.runCodeRequestMode = 'ask'
      mocks.activeFlags = new Set(['code-execution'])
      await runHandler(baseBody({ tools: [] }))

      expect(Object.keys(mocks.streamTextOptions.at(-1)!.tools ?? {}))
        .not.toContain('request_run_code')
    })
  })

  describe('Run code set to Blocked (BES-639)', () => {
    it('drops Run code the user turned on, starts no session and spends '
      + 'nothing', async () => {
      stubProvider('anthropic', ['code_execution'], 'claude-haiku-5-5')
      mocks.activeFlags = new Set([
        'code-execution',
        'code-execution.files',
        'tool-approvals',
      ])
      mocks.runCodeRequestMode = 'blocked'

      const { keysFindFirst } = await runHandler(baseBody())

      expect(useAnthropic).toHaveBeenCalledWith(
        personalKeyScope(1),
        'claude-haiku-5-5',
        [],
        'off',
      )

      const toolNames = Object.keys(mocks.streamTextOptions.at(-1)?.tools ?? {})

      expect(toolNames).not.toContain('code_execution')
      expect(toolNames).not.toContain('request_run_code')
      expect(toolNames).not.toContain('save_run_code_files')
      expect(keysFindFirst).not.toHaveBeenCalled()
      expect(mocks.uploadCalls).toEqual([])
      expect(mocks.deleteCalls).toEqual([])
    })

    it.each(['ask', 'allow'] as const)(
      'keeps Run code the user turned on under %s',
      async (mode) => {
        stubProvider('anthropic', ['code_execution'], 'claude-haiku-5-5')
        mocks.activeFlags = new Set(['code-execution', 'tool-approvals'])
        mocks.runCodeRequestMode = mode

        await runHandler(baseBody())

        expect(useAnthropic).toHaveBeenCalledWith(
          personalKeyScope(1),
          'claude-haiku-5-5',
          ['code_execution'],
          'off',
        )
      },
    )

    it('keeps Run code the user turned on while approvals are off, where '
      + 'the setting does not show', async () => {
      stubProvider('anthropic', ['code_execution'], 'claude-haiku-5-5')
      mocks.activeFlags = new Set(['code-execution'])
      mocks.runCodeRequestMode = 'blocked'

      await runHandler(baseBody())

      expect(useAnthropic).toHaveBeenCalledWith(
        personalKeyScope(1),
        'claude-haiku-5-5',
        ['code_execution'],
        'off',
      )
    })
  })
})
