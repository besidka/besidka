import type { LanguageModelUsage, ModelMessage, UIMessageChunk } from 'ai'
import { describe, expect, it, vi } from 'vitest'
import {
  buildSkippedFilesSummaryMessages,
  mergeContinuationResults,
  readLastUserText,
  withSkippedFilesSummary,
} from '~~/server/utils/code-execution/skipped-files-summary'
import type { SearchAnswerContinuationRun } from '~~/server/utils/ai/search-answer-continuation'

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
      return chunks
    }

    chunks.push(value)
  }
}

const usage = {
  inputTokens: 10,
  outputTokens: 5,
  totalTokens: 15,
} as LanguageModelUsage

function createSummaryRun(chunks: unknown[]): SearchAnswerContinuationRun {
  return {
    stream: toStream(chunks),
    settle: async () => {
      return {
        usage,
        steps: [{ usage }],
        finishReason: 'stop',
      }
    },
  }
}

const replyChunks = [
  { type: 'start' },
  { type: 'text-start', id: 'a' },
  { type: 'text-delta', id: 'a', delta: 'All 25 files are ready.' },
  { type: 'text-end', id: 'a' },
  { type: 'finish', messageMetadata: { old: true } },
]

const skippedFiles = {
  saved: ['guide.pdf', 'tile_01.png'],
  skipped: [
    { filename: 'tile_21.png', reason: 'limit-reached' as const },
  ],
}

describe('withSkippedFilesSummary', () => {
  it('adds an honest note before finish when files were skipped', async () => {
    const startSummary = vi.fn(() => {
      return createSummaryRun([
        { type: 'text-start', id: 'summary' },
        { type: 'text-delta', id: 'summary', delta: '1 file was not saved.' },
        { type: 'error', errorText: 'ignored' },
      ])
    })
    const summary = withSkippedFilesSummary({
      stream: toStream(replyChunks),
      getFiles: () => skippedFiles,
      isPaused: () => false,
      startSummary,
      userText: 'Make 25 tiles and a PDF',
      buildFinishMessageMetadata: () => ({ summarized: true }),
    })
    const output = await collect(summary.stream)

    expect(startSummary).toHaveBeenCalledTimes(1)

    const messages = startSummary.mock.calls[0]?.[0] as unknown as
      ModelMessage[]

    expect(messages[1]).toEqual({
      role: 'assistant',
      content: 'All 25 files are ready.',
    })
    expect(String(messages[2]?.content)).toContain('tile_21.png')
    expect(String(messages[2]?.content)).toContain('guide.pdf')
    expect(output.map(chunk => chunk.type)).toEqual([
      'start',
      'text-start',
      'text-delta',
      'text-end',
      'text-start',
      'text-delta',
      'text-end',
      'finish',
    ])
    expect(output.at(-1)).toEqual({
      type: 'finish',
      messageMetadata: { summarized: true },
    })
    expect(summary.getOutcome()).toMatchObject({
      ran: true,
      producedText: true,
      skipped: 1,
      error: 'ignored',
    })
  })

  it('passes the reply through when nothing was skipped', async () => {
    const startSummary = vi.fn()
    const summary = withSkippedFilesSummary({
      stream: toStream(replyChunks),
      getFiles: () => ({ saved: ['a.png'], skipped: [] }),
      isPaused: () => false,
      startSummary,
      userText: '',
      buildFinishMessageMetadata: () => ({}),
    })
    const output = await collect(summary.stream)

    expect(startSummary).not.toHaveBeenCalled()
    expect(output).toEqual(replyChunks)
  })

  it('runs no step for a reply that waits for an approval or failed', async () => {
    const startSummary = vi.fn()
    const paused = withSkippedFilesSummary({
      stream: toStream(replyChunks),
      getFiles: () => skippedFiles,
      isPaused: () => true,
      startSummary,
      userText: '',
      buildFinishMessageMetadata: () => ({}),
    })

    await collect(paused.stream)

    const failed = withSkippedFilesSummary({
      stream: toStream([
        ...replyChunks.slice(0, -1),
        { type: 'error', errorText: 'boom' },
        replyChunks.at(-1),
      ]),
      getFiles: () => skippedFiles,
      isPaused: () => false,
      startSummary,
      userText: '',
      buildFinishMessageMetadata: () => ({}),
    })

    await collect(failed.stream)

    expect(startSummary).not.toHaveBeenCalled()
  })

  it('keeps the original finish when the summary throws', async () => {
    const summary = withSkippedFilesSummary({
      stream: toStream(replyChunks),
      getFiles: () => skippedFiles,
      isPaused: () => false,
      startSummary: () => {
        throw new Error('no key')
      },
      userText: '',
      buildFinishMessageMetadata: () => ({ summarized: true }),
    })
    const output = await collect(summary.stream)

    expect(output).toEqual(replyChunks)
    expect(summary.getOutcome()).toMatchObject({
      ran: true,
      producedText: false,
      error: 'no key',
    })
  })
})

describe('buildSkippedFilesSummaryMessages', () => {
  it('lists saved and skipped files with the reason', () => {
    const messages = buildSkippedFilesSummaryMessages({
      userText: 'Make tiles',
      replyText: 'Done.',
      files: skippedFiles,
    })

    expect(messages).toHaveLength(3)
    expect(messages[2]?.content).toContain(
      '- tile_21.png: file not saved: the reply reached its file limit',
    )
    expect(messages[2]?.content).toContain('Saved (2): guide.pdf, tile_01.png')
  })
})

describe('readLastUserText', () => {
  it('skips the round continue prompt', () => {
    const messages: ModelMessage[] = [
      {
        role: 'user',
        content: [
          { type: 'text', text: 'Make a guide' },
          { type: 'image', image: 'data:image/png;base64,AA' },
        ],
      },
      { role: 'assistant', content: 'Working' },
      { role: 'user', content: 'Continue' },
    ]

    expect(readLastUserText(messages, ['Continue'])).toBe('Make a guide')
  })
})

describe('mergeContinuationResults', () => {
  it('sums usage and joins steps', () => {
    const first = { usage, steps: [{ usage }], finishReason: 'stop' as const }

    expect(mergeContinuationResults(first, undefined)).toBe(first)

    const merged = mergeContinuationResults(first, first)

    expect(merged?.steps).toHaveLength(2)
    expect(merged?.usage.totalTokens).toBe(30)
  })
})
