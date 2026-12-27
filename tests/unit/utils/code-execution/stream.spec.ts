import type { UIMessageChunk } from 'ai'
import type { KeyScope } from '~~/server/utils/keys/resolver'
import { describe, expect, it, vi } from 'vitest'
import anthropicChart from '../../../fixtures/code-execution/anthropic-chart.json'
import googleInlineFiles from '../../../fixtures/code-execution/google-inline-files.json'
import googleStdout from '../../../fixtures/code-execution/google-stdout.json'
import openaiCsv from '../../../fixtures/code-execution/openai-csv.json'
import { createProviderResourceTracker } from '~~/server/utils/code-execution/provider-cleanup'
import {
  buildUserImageNames,
  codeNamesUserImage,
  createCodeExecutionStream,
} from '~~/server/utils/code-execution/stream'
import { spaceKeyScope } from '~~/server/utils/keys/resolver'
import { createRunCodeSaveBridge } from '~~/server/utils/code-execution/save-files-tool'

const mocks = vi.hoisted(() => ({ recordKeyUsage: vi.fn() }))

vi.mock('~~/server/utils/keys/usage', () => ({
  recordKeyUsage: mocks.recordKeyUsage,
}))

type PersistFiles = NonNullable<
  Parameters<typeof createCodeExecutionStream>[0]['persistFiles']
>

const logger = { set: vi.fn() }
const rates = {
  openaiPerSessionUsd: 0.03,
  anthropicPerHourUsd: 0.05,
  anthropicFreeHoursPerMonth: 1550,
}

function toStream(chunks: unknown[]): ReadableStream<UIMessageChunk> {
  return new ReadableStream<UIMessageChunk>({
    start(controller) {
      for (const chunk of chunks) {
        controller.enqueue(chunk as UIMessageChunk)
      }

      controller.close()
    },
  })
}

async function collect(
  stream: ReadableStream<UIMessageChunk>,
): Promise<UIMessageChunk[]> {
  const chunks: UIMessageChunk[] = []
  const reader = stream.getReader()

  while (true) {
    const { done, value } = await reader.read()

    if (done) {
      await new Promise(resolve => setTimeout(resolve, 0))

      return chunks
    }

    chunks.push(value)
  }
}

function createDeleteFetcher() {
  return vi.fn(async () => new Response(null, { status: 204 }))
}

function createSetup(options: {
  provider: 'anthropic' | 'openai' | 'google'
  persistFiles?: PersistFiles
  filesEnabled?: boolean
  fetcher?: ReturnType<typeof createDeleteFetcher>
  saveBridge?: ReturnType<typeof createRunCodeSaveBridge>
  userImageNames?: string[]
  keyScope?: KeyScope
}) {
  const fetcher = options.fetcher ?? createDeleteFetcher()
  const tracker = createProviderResourceTracker({
    provider: options.provider,
    apiKey: 'user-key',
    logger,
    fetcher: fetcher as unknown as typeof fetch,
  })
  const persistFiles = options.persistFiles ?? vi.fn(async () => ({
    saved: [],
    skipped: [],
    provenanceMissing: 0,
  })) as unknown as PersistFiles
  const codeExecution = createCodeExecutionStream({
    provider: options.provider,
    modelId: 'test-model',
    userId: 1,
    apiKey: 'user-key',
    filesEnabled: options.filesEnabled ?? true,
    tracker,
    rates,
    logger,
    persistFiles,
    keyScope: options.keyScope,
    ...(options.saveBridge ? { saveBridge: options.saveBridge } : {}),
    ...(options.userImageNames
      ? { userImageNames: options.userImageNames }
      : {}),
  })

  return { codeExecution, fetcher, persistFiles, tracker }
}

function byType(chunks: UIMessageChunk[], type: string) {
  return chunks.filter(chunk => chunk.type === type)
}

describe('createCodeExecutionStream', () => {
  it('compacts an Anthropic run, drops the encrypted payload and saves files at the end of the step', async () => {
    const persistFiles = vi.fn(async () => ({
      saved: [{
        fileId: 'file-row-1',
        url: '/files/abc.png?generated=1',
        filename: 'chart.png',
        mediaType: 'image/png',
        bytes: 1234,
      }],
      skipped: [{ filename: 'archive.zip', reason: 'type-not-allowed' }],
      provenanceMissing: 0,
    })) as unknown as PersistFiles
    const { codeExecution, fetcher } = createSetup({
      provider: 'anthropic',
      persistFiles,
    })
    const output = await collect(codeExecution.apply(toStream(anthropicChart)))
    const serialized = JSON.stringify(output)

    expect(serialized).not.toContain('ENCRYPTED-PAYLOAD-MUST-NOT-LEAK')
    expect(serialized).not.toContain('file_chart')
    expect(serialized).not.toContain('file_archive')

    const inputChunk = byType(output, 'tool-input-available')[0] as {
      input: Record<string, unknown>
    }

    expect(inputChunk.input).toEqual({
      language: 'python',
      code: expect.stringContaining('plt.savefig'),
    })

    const outputChunk = byType(output, 'tool-output-available')[0] as {
      output: Record<string, unknown>
    }

    expect(outputChunk.output).toEqual({
      stdout: '',
      stderr: '',
      returnCode: 0,
    })
    expect(persistFiles).toHaveBeenCalledTimes(1)
    expect(vi.mocked(persistFiles).mock.calls[0]?.[0].refs).toEqual([
      { provider: 'anthropic', fileId: 'file_chart' },
      { provider: 'anthropic', fileId: 'file_archive' },
    ])

    const fileChunk = byType(output, 'file')[0] as {
      url: string
      providerMetadata: { besidka: { filename: string } }
    }

    expect(fileChunk.url).toBe('/files/abc.png?generated=1')
    expect(fileChunk.providerMetadata.besidka.filename).toBe('chart.png')
    expect(byType(output, 'data-code-execution-files')[0]).toEqual({
      type: 'data-code-execution-files',
      data: {
        savedCount: 1,
        skipped: [{ filename: 'archive.zip', reason: 'type-not-allowed' }],
      },
    })
    expect(codeExecution.getSavedFileIds()).toEqual(['file-row-1'])
    expect(codeExecution.getEndOfStepFiles()).toEqual({
      saved: ['chart.png'],
      skipped: [{ filename: 'archive.zip', reason: 'type-not-allowed' }],
    })

    const savingChunks = byType(output, 'data-code-execution-saving')

    expect(savingChunks).toEqual([
      {
        type: 'data-code-execution-saving',
        id: 'code-execution-saving-1',
        data: { count: 2 },
      },
      {
        type: 'data-code-execution-saving',
        id: 'code-execution-saving-1',
        data: { count: 0 },
      },
    ])

    const finishIndex = output.findIndex(chunk => chunk.type === 'finish')
    const fileIndex = output.findIndex(chunk => chunk.type === 'file')
    const savingStartIndex = output.indexOf(savingChunks[0]!)
    const savingEndIndex = output.indexOf(savingChunks[1]!)

    expect(savingStartIndex).toBeLessThan(fileIndex)
    expect(savingEndIndex).toBeGreaterThan(fileIndex)
    expect(savingEndIndex).toBeLessThan(finishIndex)

    expect(fileIndex).toBeLessThan(finishIndex)
    expect(fetcher).toHaveBeenCalledTimes(2)
  })

  it('collects OpenAI container citations, hides them from the stream and deletes the container once at the end', async () => {
    const persistFiles = vi.fn(async () => ({
      saved: [{
        fileId: 'file-row-2',
        url: '/files/def.csv?generated=1',
        filename: 'out.csv',
        mediaType: 'text/csv',
        bytes: 9,
      }],
      skipped: [],
      provenanceMissing: 0,
    })) as unknown as PersistFiles
    const { codeExecution, fetcher } = createSetup({
      provider: 'openai',
      persistFiles,
    })
    const output = await collect(codeExecution.apply(toStream(openaiCsv)))
    const serialized = JSON.stringify(output)

    expect(byType(output, 'source-document')).toHaveLength(0)
    expect(serialized).not.toContain('cfile_01')
    expect(serialized).not.toContain('cntr_01')
    expect(serialized).not.toContain('ephemeral.png')
    expect(byType(output, 'tool-input-available')[0]).toMatchObject({
      input: { language: 'python' },
    })
    expect(
      (byType(output, 'tool-input-available')[0] as {
        input: Record<string, unknown>
      }).input,
    ).not.toHaveProperty('containerId')
    expect(byType(output, 'tool-output-available')[0]).toMatchObject({
      output: { stdout: '1', stderr: '', returnCode: null },
    })
    expect(vi.mocked(persistFiles).mock.calls[0]?.[0].refs).toEqual([{
      provider: 'openai',
      fileId: 'cfile_01',
      containerId: 'cntr_01',
      filename: 'out.csv',
    }])
    expect(fetcher).toHaveBeenCalledTimes(1)
    expect(fetcher.mock.calls[0]?.[0]).toBe(
      'https://api.openai.com/v1/containers/cntr_01',
    )
    expect(fetcher.mock.calls[0]?.[1]).toMatchObject({ method: 'DELETE' })
  })

  it('shows Gemini stdout and never tries to save a file', async () => {
    const { codeExecution, fetcher, persistFiles } = createSetup({
      provider: 'google',
    })
    const output = await collect(codeExecution.apply(toStream(googleStdout)))

    expect(byType(output, 'tool-output-available')[0]).toMatchObject({
      output: { stdout: '45\n', stderr: '', returnCode: 0 },
    })
    expect(persistFiles).not.toHaveBeenCalled()
    expect(fetcher).not.toHaveBeenCalled()
    expect(byType(output, 'file')).toHaveLength(0)
  })

  it('holds the inline files of a Gemini run and saves them at the end of the step (BES-585)', async () => {
    const persistFiles = vi.fn(async () => ({
      saved: [{
        fileId: 'file-row-1',
        url: '/files/abc.png?generated=1',
        filename: 'dice.png',
        mediaType: 'image/png',
        bytes: 1234,
      }],
      skipped: [],
      provenanceMissing: 0,
    }))
    const { codeExecution, fetcher } = createSetup({
      provider: 'google',
      persistFiles: persistFiles as unknown as PersistFiles,
    })
    const output = await collect(
      codeExecution.apply(toStream(googleInlineFiles)),
    )
    const input = persistFiles.mock.calls[0]?.at(0) as unknown as {
      refs: { filename: string }[]
    }

    expect(persistFiles).toHaveBeenCalledTimes(1)
    expect(input.refs.map(ref => ref.filename)).toEqual([
      'chart.png',
      'totals.csv',
      'chart-2.png',
      'left.png',
    ])
    expect(JSON.stringify(output)).not.toContain('base64')
    expect(byType(output, 'file')).toEqual([
      expect.objectContaining({ url: '/files/abc.png?generated=1' }),
    ])
    expect(fetcher).not.toHaveBeenCalled()
  })

  it('marks a Gemini image as edited only when its run opened the attached image', async () => {
    const edited: Record<string, boolean> = {}
    const { codeExecution } = createSetup({
      provider: 'google',
      persistFiles: vi.fn(async (input) => {
        for (const ref of input.refs) {
          edited[ref.filename] = input.isEditedRef(ref)
        }

        return { saved: [], skipped: [], provenanceMissing: 0 }
      }) as unknown as PersistFiles,
    })

    await collect(codeExecution.apply(toStream(googleInlineFiles)))

    expect(edited).toEqual({
      'chart.png': false,
      'totals.csv': false,
      'chart-2.png': false,
      'left.png': true,
    })
  })

  it('leaves the inline files of a Gemini reply alone when files are off or no code ran', async () => {
    const file = {
      type: 'file',
      mediaType: 'image/png',
      url: 'data:image/png;base64,AAAA',
    }
    const withoutFiles = createSetup({
      provider: 'google',
      filesEnabled: false,
    })
    const withoutRun = createSetup({ provider: 'google' })
    const [first, second] = [
      await collect(withoutFiles.codeExecution.apply(
        toStream(googleInlineFiles),
      )),
      await collect(withoutRun.codeExecution.apply(
        toStream([file, { type: 'finish-step' }, { type: 'finish' }]),
      )),
    ]

    expect(byType(first, 'file')).toHaveLength(4)
    expect(byType(second, 'file')).toEqual([file])
    expect(withoutFiles.persistFiles).not.toHaveBeenCalled()
    expect(withoutRun.persistFiles).not.toHaveBeenCalled()
  })

  it('turns a provider error result into a tool error', async () => {
    const { codeExecution } = createSetup({ provider: 'anthropic' })
    const output = await collect(codeExecution.apply(toStream([
      {
        type: 'tool-input-available',
        toolCallId: 't1',
        toolName: 'code_execution',
        input: { type: 'bash_code_execution', command: 'ls' },
      },
      {
        type: 'tool-output-available',
        toolCallId: 't1',
        output: {
          type: 'bash_code_execution_tool_result_error',
          error_code: 'unavailable',
        },
      },
      { type: 'finish' },
    ])))

    expect(byType(output, 'tool-output-error')[0]).toMatchObject({
      toolCallId: 't1',
      errorText: 'unavailable',
    })
    expect(byType(output, 'tool-output-available')).toHaveLength(0)
  })

  it('does not download files when code-execution.files is off but still deletes the provider copies', async () => {
    const { codeExecution, fetcher, persistFiles } = createSetup({
      provider: 'anthropic',
      filesEnabled: false,
    })
    const output = await collect(codeExecution.apply(toStream(anthropicChart)))

    expect(persistFiles).not.toHaveBeenCalled()
    expect(byType(output, 'file')).toHaveLength(0)
    expect(byType(output, 'data-code-execution-saving')).toHaveLength(0)
    expect(fetcher.mock.calls.map(call => call[0])).toEqual([
      'https://api.anthropic.com/v1/files/file_chart',
      'https://api.anthropic.com/v1/files/file_archive',
    ])
  })

  it('deletes the provider copies when the stream errors before finishing', async () => {
    const { codeExecution, fetcher, persistFiles } = createSetup({
      provider: 'anthropic',
    })
    const chunks = anthropicChart.filter((chunk) => {
      return chunk.type !== 'finish-step' && chunk.type !== 'finish'
    })

    await collect(codeExecution.apply(toStream([
      ...chunks,
      { type: 'error', errorText: 'boom' },
    ])))

    expect(persistFiles).not.toHaveBeenCalled()
    expect(fetcher.mock.calls.map(call => call[0])).toEqual([
      'https://api.anthropic.com/v1/files/file_chart',
      'https://api.anthropic.com/v1/files/file_archive',
    ])
  })

  it('keeps the stream alive and lists every file as not saved when storing the files throws', async () => {
    const persistFiles = vi.fn(async () => {
      throw new Error('policy lookup failed')
    }) as unknown as PersistFiles
    const { codeExecution, fetcher } = createSetup({
      provider: 'anthropic',
      persistFiles,
    })
    const output = await collect(codeExecution.apply(toStream(anthropicChart)))

    expect(output.at(-1)?.type).toBe('finish')
    expect(byType(output, 'file')).toHaveLength(0)
    expect(byType(output, 'data-code-execution-files')[0]).toEqual({
      type: 'data-code-execution-files',
      data: {
        savedCount: 0,
        skipped: [
          { filename: 'file', reason: 'download-failed' },
          { filename: 'file', reason: 'download-failed' },
        ],
      },
    })
    expect(fetcher).toHaveBeenCalledTimes(2)
  })

  it('delivers the finish chunk before it deletes anything at the provider', async () => {
    const order: string[] = []
    const fetcher = vi.fn(async () => {
      order.push('delete')

      return new Response(null, { status: 204 })
    })
    const { codeExecution } = createSetup({
      provider: 'anthropic',
      fetcher: fetcher as unknown as ReturnType<typeof createDeleteFetcher>,
    })
    const reader = codeExecution.apply(toStream(anthropicChart)).getReader()

    while (true) {
      const { done, value } = await reader.read()

      if (done) {
        break
      }

      order.push(value.type)
    }

    await new Promise(resolve => setTimeout(resolve, 0))

    expect(order.indexOf('finish')).toBeLessThan(order.indexOf('delete'))
  })

  it('logs the usage with the cost the rates allow', async () => {
    logger.set.mockClear()

    const { codeExecution } = createSetup({ provider: 'openai' })

    await collect(codeExecution.apply(toStream(openaiCsv)))

    const usageCall = logger.set.mock.calls.find((call) => {
      return call[0]?.attributes?.codeExecution
    })

    expect(usageCall?.[0].attributes.codeExecution).toMatchObject({
      provider: 'openai',
      calls: 1,
      containers: 1,
      cost: 0.03,
    })
  })

  it('never forwards the raw input deltas of a run, but still tracks the container they name', async () => {
    const { codeExecution, fetcher } = createSetup({ provider: 'openai' })
    const output = await collect(codeExecution.apply(toStream([
      { type: 'tool-input-start', toolCallId: 'c1', toolName: 'code_execution' },
      {
        type: 'tool-input-delta',
        toolCallId: 'c1',
        inputTextDelta: '{"containerId":"cntr_early","code":"x',
      },
      { type: 'abort' },
    ])))

    expect(byType(output, 'tool-input-delta')).toHaveLength(0)
    expect(JSON.stringify(output)).not.toContain('cntr_early')
    expect(fetcher.mock.calls[0]?.[0]).toBe(
      'https://api.openai.com/v1/containers/cntr_early',
    )
  })

  it('removes container file citations from the metadata of text chunks', async () => {
    const { codeExecution } = createSetup({ provider: 'openai' })
    const output = await collect(codeExecution.apply(toStream([
      {
        type: 'text-end',
        id: 't1',
        providerMetadata: {
          openai: {
            annotations: [{
              type: 'container_file_citation',
              container_id: 'cntr_9',
              file_id: 'cfile_9',
            }],
          },
        },
      },
      { type: 'finish' },
    ])))

    expect(JSON.stringify(output)).not.toContain('cntr_9')
    expect(JSON.stringify(output)).not.toContain('cfile_9')
  })

  it('leaves other tools and text untouched', async () => {
    const { codeExecution } = createSetup({ provider: 'anthropic' })
    const chunks = [
      { type: 'text-delta', id: 'a', delta: 'hello' },
      {
        type: 'tool-input-available',
        toolCallId: 'other',
        toolName: 'web_search_preview',
        input: { query: 'x' },
      },
      { type: 'finish' },
    ]
    const output = await collect(codeExecution.apply(toStream(chunks)))

    expect(output).toEqual(chunks)
  })

  it('saves the files made so far when the model calls save_run_code_files and hands the ids to the tool', async () => {
    const persistFiles = vi.fn(async () => ({
      saved: [{
        fileId: 'file-row-1',
        url: '/files/abc.png?generated=1',
        filename: 'chart.png',
        mediaType: 'image/png',
        bytes: 1234,
      }],
      skipped: [],
      provenanceMissing: 0,
    })) as unknown as PersistFiles
    const saveBridge = createRunCodeSaveBridge()
    const { codeExecution } = createSetup({
      provider: 'anthropic',
      persistFiles,
      saveBridge,
    })
    const saveCall = {
      type: 'tool-input-available',
      toolCallId: 'save-1',
      toolName: 'save_run_code_files',
      input: {},
    }
    const chunks = [
      ...anthropicChart.slice(0, 5),
      saveCall,
      ...anthropicChart.slice(8),
    ]
    const waiting = saveBridge.waitForSave('save-1')
    const output = await collect(codeExecution.apply(toStream(chunks)))
    const types = output.map(chunk => chunk.type)

    await expect(waiting).resolves.toEqual({
      saved: [{
        fileId: 'file-row-1',
        filename: 'chart.png',
        mediaType: 'image/png',
      }],
      skipped: [],
    })
    expect(persistFiles).toHaveBeenCalledTimes(1)
    expect(types.indexOf('tool-input-available', 4))
      .toBeLessThan(types.indexOf('file'))
    expect(types.indexOf('file')).toBeLessThan(types.indexOf('finish-step'))
    expect(byType(output, 'file')).toHaveLength(1)
  })

  it('answers the save tool with nothing when files are off', async () => {
    const saveBridge = createRunCodeSaveBridge()
    const { codeExecution, persistFiles } = createSetup({
      provider: 'anthropic',
      filesEnabled: false,
      saveBridge,
    })
    const waiting = saveBridge.waitForSave('save-1')

    await collect(codeExecution.apply(toStream([
      ...anthropicChart.slice(0, 5),
      {
        type: 'tool-input-available',
        toolCallId: 'save-1',
        toolName: 'save_run_code_files',
        input: {},
      },
      ...anthropicChart.slice(8),
    ])))

    await expect(waiting).resolves.toEqual({ saved: [], skipped: [] })
    expect(persistFiles).not.toHaveBeenCalled()
  })
})

describe('edited-with-AI marking per run (BES-577)', () => {
  function withCode(chunks: unknown[], code: string): unknown[] {
    return chunks.map((chunk) => {
      const record = chunk as { type: string, input?: Record<string, unknown> }

      return record.type === 'tool-input-available'
        ? { ...record, input: { ...record.input, code } }
        : chunk
    })
  }

  async function markedRefs(code: string, userImageNames: string[]) {
    const persistFiles = vi.fn(async () => ({
      saved: [],
      skipped: [],
      provenanceMissing: 0,
    })) as unknown as PersistFiles
    const { codeExecution } = createSetup({
      provider: 'anthropic',
      persistFiles,
      userImageNames,
    })

    await collect(codeExecution.apply(toStream(withCode(anthropicChart, code))))

    const call = vi.mocked(persistFiles).mock.calls[0]?.[0]

    return call?.refs.map((ref) => {
      return call.isEditedRef?.(ref) === true
    })
  }

  it('marks the images of a run whose code opens the user\'s photo', async () => {
    expect(await markedRefs(
      'from PIL import Image\nImage.open(\'Holiday Photo.JPG\').crop((0, 0, 9, 9))',
      ['Holiday Photo.JPG'],
    )).toEqual([true, true])
  })

  it('keeps the generated mark for a run that draws without the photo', async () => {
    expect(await markedRefs(
      'import matplotlib.pyplot as plt\nplt.savefig(\'chart.png\')',
      ['Holiday Photo.JPG'],
    )).toEqual([false, false])
  })

  it('matches only the whole file name, never a word that looks alike', () => {
    const names = buildUserImageNames(['image.png', 'Photo.PNG', 'notes'])

    expect(names).toEqual(['image.png', 'photo.png'])
    expect(codeNamesUserImage(
      { code: 'from PIL import Image\nImage.new("RGB", (9, 9))' },
      names,
    )).toBe(false)
    expect(codeNamesUserImage(
      { code: 'img = Image.open("/mnt/data/image.png")' },
      names,
    )).toBe(true)
    expect(codeNamesUserImage({ code: 'open(\'PHOTO.png\')' }, names))
      .toBe(true)
    expect(codeNamesUserImage({ command: 'cp photo.png out/' }, names))
      .toBe(true)
    expect(codeNamesUserImage({ code: 'open("my_photo.png")' }, names))
      .toBe(false)
    expect(codeNamesUserImage({ code: 'open("photo.png")' }, [])).toBe(false)
  })
})

describe('the usage of an organization', () => {
  const keyScope = spaceKeyScope(1, 3, 'chat')

  async function run(
    provider: 'anthropic' | 'openai',
    chunks: unknown[],
  ) {
    mocks.recordKeyUsage.mockReset()

    const { codeExecution } = createSetup({ provider, keyScope })

    await collect(codeExecution.apply(toStream(chunks)))

    return mocks.recordKeyUsage.mock.calls.map(([usage]) => usage)
  }

  it('counts the runs of a reply', async () => {
    expect(await run('openai', openaiCsv)).toEqual([{
      scope: keyScope,
      provider: 'openai',
      feature: 'run-code',
      model: 'test-model',
      requests: expect.any(Number),
      cost: 0.03,
    }])
  })

  it('does not call a run free when its price is unknown', async () => {
    expect(await run('anthropic', anthropicChart))
      .toMatchObject([{ feature: 'run-code', cost: null }])
  })

  it('counts nothing for a reply without code', async () => {
    expect(await run('openai', [])).toEqual([])
  })
})
