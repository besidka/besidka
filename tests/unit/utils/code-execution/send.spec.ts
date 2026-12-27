import { stepCountIs, streamText, tool } from 'ai'
import type { ModelMessage } from 'ai'
import { MockLanguageModelV4, convertArrayToReadableStream } from 'ai/test'
import { z } from 'zod'
import { beforeEach, describe, expect, it, vi } from 'vitest'
import { personalKeyScope } from '~~/server/utils/keys/resolver'

const mocks = vi.hoisted(() => ({
  activeFlags: new Set<string>(),
  resolveSendFeatures: vi.fn(),
  getOwnedFiles: vi.fn(),
}))

vi.mock('~~/server/utils/features/send-features', () => ({
  resolveSendFeatures: mocks.resolveSendFeatures,
}))

vi.mock('~~/server/utils/files/file-governance', () => ({
  extractStorageKeyFromFileUrl: (url: string) => {
    return url.startsWith('/files/') ? url.slice('/files/'.length) : null
  },
  getOwnedFilesByStorageKeys: mocks.getOwnedFiles,
}))

vi.mock('evlog', () => ({
  createError: (input: { message?: string, status?: number }) => {
    return Object.assign(new Error(input.message), input)
  },
}))

const logger = { set: vi.fn() }

async function loadSend() {
  return await import('~~/server/utils/code-execution/send')
}

describe('resolveCodeExecutionGate', () => {
  beforeEach(() => {
    vi.clearAllMocks()
    mocks.activeFlags = new Set(['code-execution', 'code-execution.files'])
    mocks.resolveSendFeatures.mockImplementation(async () => ({
      isFeatureActive: (flag: string) => mocks.activeFlags.has(flag),
    }))
  })

  it('does nothing when the tool was not requested', async () => {
    const { resolveCodeExecutionGate } = await loadSend()

    expect(await resolveCodeExecutionGate({
      event: { context: {} },
      organizationId: null,
      requestedTools: ['web_search'],
      gatewayId: undefined,
      providerId: 'anthropic',
      logger,
    })).toEqual({
      tools: ['web_search'],
      active: false,
      filesActive: false,
    })
    expect(mocks.resolveSendFeatures).not.toHaveBeenCalled()
  })

  it('keeps the tool when the flag, role and opt-in resolve to active', async () => {
    const { resolveCodeExecutionGate } = await loadSend()
    const gate = await resolveCodeExecutionGate({
      event: { context: {} },
      organizationId: null,
      requestedTools: ['code_execution'],
      gatewayId: undefined,
      providerId: 'openai',
      logger,
    })

    expect(gate).toEqual({
      tools: ['code_execution'],
      active: true,
      filesActive: true,
    })
    expect(mocks.resolveSendFeatures).toHaveBeenCalledWith(
      { context: {} },
      ['code-execution', 'code-execution.files'],
      null,
      logger,
    )
  })

  it('is active without files when only the parent flag is on', async () => {
    mocks.activeFlags = new Set(['code-execution'])

    const { resolveCodeExecutionGate } = await loadSend()
    const gate = await resolveCodeExecutionGate({
      event: { context: {} },
      organizationId: null,
      requestedTools: ['code_execution'],
      gatewayId: undefined,
      providerId: 'google',
      logger,
    })

    expect(gate).toMatchObject({ active: true, filesActive: false })
  })

  it('drops the tool, and every other tool stays, when the feature is off', async () => {
    mocks.activeFlags = new Set()

    const { resolveCodeExecutionGate } = await loadSend()
    const gate = await resolveCodeExecutionGate({
      event: { context: {} },
      organizationId: null,
      requestedTools: ['web_search', 'code_execution'],
      gatewayId: undefined,
      providerId: 'anthropic',
      logger,
    })

    expect(gate).toEqual({
      tools: ['web_search'],
      active: false,
      filesActive: false,
    })
  })

  it.each(['deepseek', 'moonshotai', 'qwen', 'xai', undefined])(
    'refuses provider %s',
    async (providerId) => {
      const { resolveCodeExecutionGate } = await loadSend()

      await expect(resolveCodeExecutionGate({
        event: { context: {} },
        organizationId: null,
        requestedTools: ['code_execution'],
        gatewayId: undefined,
        providerId,
        logger,
      })).rejects.toMatchObject({ status: 400 })
    },
  )

  it('refuses Run code with Brave or Exa search on Gemini 2.5, where it must run alone', async () => {
    const { resolveCodeExecutionGate } = await loadSend()

    for (const tool of ['web_search_brave', 'web_search_exa'] as const) {
      await expect(resolveCodeExecutionGate({
        event: { context: {} },
        organizationId: null,
        requestedTools: ['code_execution', tool],
        gatewayId: undefined,
        providerId: 'google',
        modelId: 'gemini-2.5-flash-lite',
        logger,
      })).rejects.toMatchObject({ status: 400 })
    }

    await expect(resolveCodeExecutionGate({
      event: { context: {} },
      organizationId: null,
      requestedTools: ['code_execution', 'web_search_brave'],
      gatewayId: undefined,
      providerId: 'google',
      modelId: 'gemini-3.8-flash',
      logger,
    })).resolves.toMatchObject({ active: true })
  })

  it.each(['openrouter', 'vercel', 'cloudflare'])(
    'refuses gateway %s even for a provider that has a sandbox',
    async (gatewayId) => {
      const { resolveCodeExecutionGate } = await loadSend()

      await expect(resolveCodeExecutionGate({
        event: { context: {} },
        organizationId: null,
        requestedTools: ['code_execution'],
        gatewayId,
        providerId: 'anthropic',
        logger,
      })).rejects.toMatchObject({ status: 400 })
    },
  )
})

describe('resolveContinuationFilesGate', () => {
  const gate = { tools: ['code_execution'], active: true, filesActive: true }

  it('keeps inputs and outputs on for a new send', async () => {
    const { resolveContinuationFilesGate } = await loadSend()

    expect(resolveContinuationFilesGate(gate as never, {
      isResume: false,
      isRunCodeResume: false,
    })).toMatchObject({ filesActive: true, outputFilesActive: true })
  })

  it('saves the files of an approval continuation without uploading the inputs again', async () => {
    const { resolveContinuationFilesGate } = await loadSend()

    expect(resolveContinuationFilesGate(gate as never, {
      isResume: true,
      isRunCodeResume: false,
    })).toMatchObject({ filesActive: false, outputFilesActive: true })
  })

  it('keeps both on for a Run code resume', async () => {
    const { resolveContinuationFilesGate } = await loadSend()

    expect(resolveContinuationFilesGate(gate as never, {
      isResume: true,
      isRunCodeResume: true,
    })).toMatchObject({ filesActive: true, outputFilesActive: true })
  })

  it('saves nothing when Run code or its files are off', async () => {
    const { resolveContinuationFilesGate } = await loadSend()

    expect(resolveContinuationFilesGate(
      { ...gate, active: false, filesActive: false } as never,
      { isResume: true, isRunCodeResume: false },
    )).toMatchObject({ outputFilesActive: false })
    expect(resolveContinuationFilesGate(
      { ...gate, filesActive: false } as never,
      { isResume: false, isRunCodeResume: false },
    )).toMatchObject({ outputFilesActive: false })
  })
})

describe('buildCodeExecutionInstruction', () => {
  it('is the base instruction without attachments', async () => {
    const { CODE_EXECUTION_INSTRUCTION, buildCodeExecutionInstruction }
      = await loadSend()

    expect(buildCodeExecutionInstruction()).toBe(CODE_EXECUTION_INSTRUCTION)
  })

  it('says a file reaches the user only through a link and cannot be saved '
    + 'to Drive in the same reply', async () => {
    const { CODE_EXECUTION_INSTRUCTION } = await loadSend()

    expect(CODE_EXECUTION_INSTRUCTION).toContain('only when your reply links')
    expect(CODE_EXECUTION_INSTRUCTION).toContain('sandbox:/mnt/data/<name>')
    expect(CODE_EXECUTION_INSTRUCTION).toContain('stored after the reply ends')
    expect(CODE_EXECUTION_INSTRUCTION).toContain('Save to Google Drive')
    expect(CODE_EXECUTION_INSTRUCTION).toContain('never write other')
  })

  it('does not offer code as a way around blocked documents', async () => {
    const { CODE_EXECUTION_INSTRUCTION } = await loadSend()

    expect(CODE_EXECUTION_INSTRUCTION)
      .toContain('block documents, do not make these files in code either')
  })

  it('names the attached files and tells the model to read them, not retype them', async () => {
    const { buildCodeExecutionInstruction } = await loadSend()
    const instruction = buildCodeExecutionInstruction([
      'cities.csv',
      '../etc/passwd',
    ])

    expect(instruction).toContain('cities.csv, passwd')
    expect(instruction).toContain('/mnt/data')
    expect(instruction).toContain('Do not retype or guess their content')
  })

  it('explains save_run_code_files only when the tool is offered', async () => {
    const {
      CODE_EXECUTION_SAVE_TOOL_INSTRUCTION,
      buildCodeExecutionInstruction,
    } = await loadSend()

    expect(buildCodeExecutionInstruction([], { canSaveMidReply: true }))
      .toContain(CODE_EXECUTION_SAVE_TOOL_INSTRUCTION)
    expect(buildCodeExecutionInstruction(['a.png']))
      .not.toContain('save_run_code_files. It returns')
  })
})

describe('selectCodeExecutionInputs', () => {
  function earlier(index: number, size = 100) {
    return {
      id: `f${index}`,
      name: `earlier-${index}.jpg`,
      storageKey: `earlier-${index}.jpg`,
      mediaType: 'image/jpeg',
      size,
    }
  }

  it('takes the current attachments first, then earlier files, once each',
    async () => {
      const { selectCodeExecutionInputs } = await loadSend()
      const current = [{
        storageKey: 'earlier-1.jpg',
        name: 'now.jpg',
        mediaType: 'image/jpeg',
        size: 100,
      }]

      expect(selectCodeExecutionInputs(current, [earlier(1), earlier(2)])
        .map(file => file.name)).toEqual(['now.jpg', 'earlier-2.jpg'])
    })

  it('shares the ten-file and 20 MB caps with the attachments', async () => {
    const { selectCodeExecutionInputs } = await loadSend()
    const many = Array.from({ length: 12 }, (_, index) => earlier(index))
    const large = [earlier(20, 15 * 1024 * 1024), earlier(21, 6 * 1024 * 1024)]

    expect(selectCodeExecutionInputs([], many)).toHaveLength(10)
    expect(selectCodeExecutionInputs([], [...large, earlier(22)])
      .map(file => file.name)).toEqual(['earlier-20.jpg', 'earlier-22.jpg'])
  })
})

describe('canRunCodeTakeEarlierFiles', () => {
  it('is true only for direct Anthropic and OpenAI with files on',
    async () => {
      const { canRunCodeTakeEarlierFiles } = await loadSend()

      expect(canRunCodeTakeEarlierFiles({
        gatewayId: null,
        providerId: 'anthropic',
        isFilesFeatureActive: true,
      })).toBe(true)
      expect(canRunCodeTakeEarlierFiles({
        gatewayId: null,
        providerId: 'openai',
        isFilesFeatureActive: true,
      })).toBe(true)
      expect(canRunCodeTakeEarlierFiles({
        gatewayId: null,
        providerId: 'google',
        isFilesFeatureActive: true,
      })).toBe(false)
      expect(canRunCodeTakeEarlierFiles({
        gatewayId: 'openrouter',
        providerId: 'anthropic',
        isFilesFeatureActive: true,
      })).toBe(false)
      expect(canRunCodeTakeEarlierFiles({
        gatewayId: null,
        providerId: 'anthropic',
        isFilesFeatureActive: false,
      })).toBe(false)
    })
})

describe('fitEarlierRunCodeFiles', () => {
  function earlier(index: number, size = 100) {
    return {
      id: `f${index}`,
      name: `earlier-${index}.jpg`,
      storageKey: `earlier-${index}.jpg`,
      mediaType: 'image/jpeg',
      size,
    }
  }

  beforeEach(() => {
    vi.clearAllMocks()
  })

  it('fits earlier files after the current attachments', async () => {
    const { fitEarlierRunCodeFiles } = await loadSend()
    const big = 19 * 1024 * 1024

    mocks.getOwnedFiles.mockResolvedValue(new Map([
      ['now.jpg', { id: 'n1', storageKey: 'now.jpg', size: big }],
    ]))

    const result = await fitEarlierRunCodeFiles({
      userId: 1,
      newMessageParts: [{
        type: 'file',
        url: '/files/now.jpg',
        filename: 'now.jpg',
        mediaType: 'image/jpeg',
      }],
      earlier: [earlier(1), earlier(2, 2 * 1024 * 1024)],
    })

    expect(result.fitting.map(file => file.name)).toEqual(['earlier-1.jpg'])
    expect(result.leftOut.map(file => file.name)).toEqual(['earlier-2.jpg'])
  })

  it('returns nothing to fit without earlier files', async () => {
    const { fitEarlierRunCodeFiles } = await loadSend()

    await expect(fitEarlierRunCodeFiles({
      userId: 1,
      newMessageParts: [],
      earlier: [],
    })).resolves.toEqual({ fitting: [], leftOut: [] })
    expect(mocks.getOwnedFiles).not.toHaveBeenCalled()
  })
})

describe('appendAnthropicContainerUploads', () => {
  const messages: ModelMessage[] = [
    { role: 'user', content: 'first' },
    { role: 'assistant', content: 'answer' },
    { role: 'user', content: [{ type: 'text', text: 'plot it' }] },
  ]

  it('adds a container upload block to the last user message only', async () => {
    const { appendAnthropicContainerUploads } = await loadSend()
    const result = appendAnthropicContainerUploads(messages, ['file_1'])

    expect(result[0]).toEqual(messages[0])
    expect(result[2]).toEqual({
      role: 'user',
      content: [
        { type: 'text', text: 'plot it' },
        {
          type: 'file',
          data: { anthropic: 'file_1' },
          mediaType: 'application/octet-stream',
          providerOptions: { anthropic: { containerUpload: true } },
        },
      ],
    })
  })

  it('turns a plain string message into parts', async () => {
    const { appendAnthropicContainerUploads } = await loadSend()
    const result = appendAnthropicContainerUploads(
      [{ role: 'user', content: 'plain' }],
      ['file_1'],
    )

    expect((result[0]?.content as unknown[])[0]).toEqual({
      type: 'text',
      text: 'plain',
    })
  })

  it('returns the messages untouched without uploads', async () => {
    const { appendAnthropicContainerUploads } = await loadSend()

    expect(appendAnthropicContainerUploads(messages, [])).toBe(messages)
  })
})

describe('withAnthropicContainerForwarding', () => {
  it('adds the container id of the last step to the next step', async () => {
    const { withAnthropicContainerForwarding } = await loadSend()
    const prepareStep = vi.fn(async () => ({
      providerOptions: { anthropic: { cacheControl: { type: 'ephemeral' } } },
    }))
    const wrapped = withAnthropicContainerForwarding({ prepareStep })
    const result = await wrapped.prepareStep({
      steps: [
        { providerMetadata: { anthropic: { container: { id: 'cntr_old' } } } },
        { providerMetadata: { anthropic: { container: { id: 'cntr_new' } } } },
      ],
    }) as { providerOptions: Record<string, Record<string, unknown>> }

    expect(result.providerOptions.anthropic).toEqual({
      cacheControl: { type: 'ephemeral' },
      container: { id: 'cntr_new' },
    })
  })

  it('passes the original result through while no step has a container', async () => {
    const { withAnthropicContainerForwarding } = await loadSend()
    const original = { instructions: 'final' }
    const wrapped = withAnthropicContainerForwarding({
      prepareStep: async () => original,
    })

    expect(await wrapped.prepareStep({ steps: [{}] })).toBe(original)
  })
})

describe('skill containers across the steps of a tool loop', () => {
  const usage = {
    inputTokens: { total: 1, noCache: 1 },
    outputTokens: { total: 1, text: 1 },
  }

  it('keeps the attached skills next to the forwarded container id', async () => {
    const { withAnthropicContainerForwarding } = await loadSend()
    const seenOptions: Array<Record<string, Record<string, unknown>>> = []
    let call = 0
    const model = new MockLanguageModelV4({
      doStream: async (options) => {
        seenOptions.push(
          options.providerOptions as Record<string, Record<string, unknown>>,
        )
        call += 1

        const parts = call === 1
          ? [
            { type: 'stream-start', warnings: [] },
            {
              type: 'tool-call',
              toolCallId: 'call_1',
              toolName: 'echo',
              input: '{}',
            },
            {
              type: 'finish',
              finishReason: { unified: 'tool-calls', raw: 'tool_use' },
              usage,
              providerMetadata: {
                anthropic: { container: { id: 'cntr_1' } },
              },
            },
          ]
          : [
            { type: 'stream-start', warnings: [] },
            { type: 'text-start', id: 't1' },
            { type: 'text-delta', id: 't1', delta: 'done' },
            { type: 'text-end', id: 't1' },
            {
              type: 'finish',
              finishReason: { unified: 'stop', raw: 'end_turn' },
              usage,
            },
          ]

        return {
          stream: convertArrayToReadableStream(parts as never),
        }
      },
    })
    const container = {
      skills: [{
        type: 'custom',
        providerReference: { anthropic: 'skill_01' },
        version: '1759178010',
      }],
    }
    const loop = withAnthropicContainerForwarding({
      stopWhen: stepCountIs(3),
      prepareStep: async () => undefined,
    })
    const result = streamText({
      model,
      messages: [{ role: 'user', content: 'run it' }],
      tools: {
        echo: tool({
          description: 'echo',
          inputSchema: z.object({}),
          execute: async () => 'ok',
        }),
      },
      providerOptions: {
        anthropic: { cacheControl: { type: 'ephemeral' }, container },
      },
      ...loop,
    })

    await result.consumeStream()

    expect(seenOptions).toHaveLength(2)
    expect(seenOptions[0]!.anthropic!.container).toEqual(container)
    expect(seenOptions[1]!.anthropic).toMatchObject({
      cacheControl: { type: 'ephemeral' },
      container: { id: 'cntr_1', skills: container.skills },
    })
  })
})

describe('startCodeExecutionSession', () => {
  const fileParts = [
    { type: 'text' },
    {
      type: 'file',
      url: '/files/key1.csv',
      filename: 'data.csv',
      mediaType: 'text/csv',
    },
  ]

  beforeEach(() => {
    vi.clearAllMocks()
    mocks.getOwnedFiles.mockResolvedValue(
      new Map([['key1.csv', { id: 'f1', storageKey: 'key1.csv', size: 4 }]]),
    )
    vi.stubGlobal('useDb', () => ({
      query: {
        keys: { findFirst: vi.fn(async () => ({ apiKey: 'encrypted' })) },
      },
    }))
    vi.stubGlobal('useDecryptText', vi.fn(async () => 'user-key'))
    vi.stubGlobal('useFileStorage', () => ({
      get: vi.fn(async () => ({ arrayBuffer: async () => new ArrayBuffer(4) })),
    }))
  })

  it('uploads attachments, tracks them and deletes them on cleanup', async () => {
    const { startCodeExecutionSession } = await loadSend()
    const fetcher = vi.fn(async (_url: string, init?: RequestInit) => {
      return init?.method === 'POST'
        ? new Response(JSON.stringify({ id: 'file_up' }), { status: 200 })
        : new Response(null, { status: 200 })
    })
    const session = await startCodeExecutionSession({
      scope: personalKeyScope(3),
      provider: 'anthropic',
      filesActive: true,
      newMessageParts: fileParts,
      logger,
      fetcher: fetcher as unknown as typeof fetch,
    })

    expect(session.uploadedFileIds).toEqual(['file_up'])
    expect(session.outputFilesActive).toBe(true)
    expect(session.tracker.hasPending()).toBe(true)

    await session.tracker.cleanup()

    expect(fetcher.mock.calls.at(-1)?.[0])
      .toBe('https://api.anthropic.com/v1/files/file_up')
    expect(fetcher.mock.calls.at(-1)?.[1]).toMatchObject({ method: 'DELETE' })
  })

  it('names the user\'s images the sandbox got', async () => {
    const { startCodeExecutionSession } = await loadSend()
    const imageParts = [
      { type: 'text' },
      {
        type: 'file',
        url: '/files/key2.png',
        filename: 'photo.png',
        mediaType: 'image/png',
      },
    ]
    const fetcher = vi.fn(async () => {
      return new Response(JSON.stringify({ id: 'file_up' }), { status: 200 })
    })

    mocks.getOwnedFiles.mockResolvedValue(
      new Map([['key2.png', { id: 'f2', storageKey: 'key2.png', size: 4 }]]),
    )

    const withImage = await startCodeExecutionSession({
      scope: personalKeyScope(3),
      provider: 'anthropic',
      filesActive: true,
      newMessageParts: imageParts,
      logger,
      fetcher: fetcher as unknown as typeof fetch,
    })
    const gemini = await startCodeExecutionSession({
      scope: personalKeyScope(3),
      provider: 'google',
      filesActive: true,
      newMessageParts: imageParts,
      logger,
      fetcher: fetcher as unknown as typeof fetch,
    })
    const filesOff = await startCodeExecutionSession({
      scope: personalKeyScope(3),
      provider: 'google',
      filesActive: false,
      outputFilesActive: true,
      newMessageParts: imageParts,
      logger,
      fetcher: fetcher as unknown as typeof fetch,
    })

    expect(filesOff.outputFilesActive).toBe(true)

    const callsBeforeContinuation = fetcher.mock.calls.length
    const continuation = await startCodeExecutionSession({
      scope: personalKeyScope(3),
      provider: 'anthropic',
      filesActive: false,
      outputFilesActive: true,
      newMessageParts: imageParts,
      logger,
      fetcher: fetcher as unknown as typeof fetch,
    })

    expect(continuation.userImageNames).toEqual(['photo.png'])
    expect(continuation.uploadedFileIds).toEqual([])
    expect(fetcher.mock.calls.length).toBe(callsBeforeContinuation)

    mocks.getOwnedFiles.mockResolvedValue(
      new Map([['key1.csv', { id: 'f1', storageKey: 'key1.csv', size: 4 }]]),
    )

    const withCsv = await startCodeExecutionSession({
      scope: personalKeyScope(3),
      provider: 'anthropic',
      filesActive: true,
      newMessageParts: fileParts,
      logger,
      fetcher: fetcher as unknown as typeof fetch,
    })

    const withEarlierImage = await startCodeExecutionSession({
      scope: personalKeyScope(3),
      provider: 'anthropic',
      filesActive: true,
      newMessageParts: fileParts,
      earlierFiles: [{
        id: 'earlier',
        name: 'old-photo.jpg',
        storageKey: 'old-photo.jpg',
        mediaType: 'image/jpeg',
        size: 4,
      }],
      logger,
      fetcher: fetcher as unknown as typeof fetch,
    })

    expect(withEarlierImage.userImageNames).toEqual(['old-photo.jpg'])
    expect(withImage.userImageNames).toEqual(['photo.png'])
    expect(gemini.userImageNames).toEqual([])
    expect(filesOff.userImageNames).toEqual([])
    expect(withCsv.userImageNames).toEqual([])
  })

  it('uploads nothing for Gemini or without code-execution.files', async () => {
    const { startCodeExecutionSession } = await loadSend()
    const fetcher = vi.fn()

    for (const [provider, filesActive] of [
      ['google', true],
      ['anthropic', false],
    ] as const) {
      const session = await startCodeExecutionSession({
        scope: personalKeyScope(3),
        provider,
        filesActive,
        newMessageParts: fileParts,
        logger,
        fetcher: fetcher as unknown as typeof fetch,
      })

      expect(session.uploadedFileIds).toEqual([])
    }

    expect(fetcher).not.toHaveBeenCalled()
  })

  it('refuses without a saved key for the provider', async () => {
    vi.stubGlobal('useDb', () => ({
      query: { keys: { findFirst: vi.fn(async () => undefined) } },
    }))

    const { startCodeExecutionSession } = await loadSend()

    await expect(startCodeExecutionSession({
      scope: personalKeyScope(3),
      provider: 'openai',
      filesActive: true,
      newMessageParts: fileParts,
      logger,
    })).rejects.toMatchObject({ status: 401 })
  })

  it('reads only the files inside the 10 file and 20 MB cap, never the rest', async () => {
    const big = 15 * 1024 * 1024
    const keys = ['a.csv', 'b.csv', 'c.csv']

    mocks.getOwnedFiles.mockResolvedValue(new Map(
      keys.map((key, index) => {
        return [key, { id: key, storageKey: key, size: index < 2 ? big : 1 }]
      }),
    ))

    const read = vi.fn(async () => ({
      arrayBuffer: async () => new ArrayBuffer(4),
    }))

    vi.stubGlobal('useFileStorage', () => ({ get: read }))

    const { startCodeExecutionSession } = await loadSend()
    const fetcher = vi.fn(async () => {
      return new Response(JSON.stringify({ id: 'file_up' }), { status: 200 })
    })

    await startCodeExecutionSession({
      scope: personalKeyScope(3),
      provider: 'anthropic',
      filesActive: true,
      newMessageParts: keys.map((key) => {
        return {
          type: 'file',
          url: `/files/${key}`,
          filename: key,
          mediaType: 'text/csv',
        }
      }),
      logger,
      fetcher: fetcher as unknown as typeof fetch,
    })

    expect(read.mock.calls.map(call => (call as unknown[])[0]))
      .toEqual(['a.csv', 'c.csv'])
  })

  it('never uploads a file the user does not own', async () => {
    mocks.getOwnedFiles.mockResolvedValue(new Map())

    const { startCodeExecutionSession } = await loadSend()
    const fetcher = vi.fn()
    const session = await startCodeExecutionSession({
      scope: personalKeyScope(3),
      provider: 'anthropic',
      filesActive: true,
      newMessageParts: fileParts,
      logger,
      fetcher: fetcher as unknown as typeof fetch,
    })

    expect(session.uploadedFileIds).toEqual([])
    expect(fetcher).not.toHaveBeenCalled()
  })
})
