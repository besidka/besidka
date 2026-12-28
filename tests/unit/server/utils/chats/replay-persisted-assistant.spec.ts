import { describe, expect, it } from 'vitest'
import { asSchema, readUIMessageStream, uiMessageChunkSchema } from 'ai'
import type { UIMessage } from 'ai'
import { joinSplitAnswerText } from '#shared/utils/split-answer-text'
import {
  buildContinuationReplayChunks,
  buildPersistedAssistantReplayChunks,
} from '~~/server/utils/chats/replay-persisted-assistant'

async function rebuildMessage(chunks: unknown[]): Promise<UIMessage> {
  let rebuilt: UIMessage | undefined

  for await (const message of readUIMessageStream({
    stream: new ReadableStream({
      start(controller) {
        for (const chunk of chunks) {
          controller.enqueue(chunk)
        }

        controller.close()
      },
    }) as never,
  })) {
    rebuilt = message
  }

  return rebuilt as UIMessage
}

function chunkTypes(chunks: Array<{ type: string }>): string[] {
  return chunks.map(chunk => chunk.type)
}

describe('buildPersistedAssistantReplayChunks', () => {
  const storedParts = [
    { type: 'step-start' },
    { type: 'reasoning', text: 'Reading the notes.', state: 'done' },
    { type: 'reasoning', text: '', state: 'done' },
    {
      type: 'tool-read_project_knowledge',
      toolCallId: 'call-read',
      state: 'output-available',
      input: { query: 'plan' },
      output: { results: [] },
      title: 'Read notes',
    },
    {
      type: 'tool-web_search_brave',
      toolCallId: 'call-search',
      state: 'output-error',
      input: { query: 'plan' },
      errorText: 'Brave rejected the saved API key.',
    },
    {
      type: 'dynamic-tool',
      toolName: 'lookup',
      toolCallId: 'call-dynamic',
      state: 'output-denied',
      input: { id: 1 },
    },
    { type: 'step-start' },
    {
      type: 'source-url',
      sourceId: 'source-1',
      url: 'https://example.com',
      title: 'Example',
    },
    { type: 'data-reply-stopped', id: 'stopped-1', data: { by: 'user' } },
    { type: 'text', text: 'Ribeye is ', state: 'done' },
    {
      type: 'text',
      text: 'fatter',
      state: 'done',
      providerMetadata: {
        anthropic: { citations: [{ url: 'https://example.com' }] },
      },
    },
    { type: 'text', text: '.', state: 'done' },
  ] as unknown as UIMessage['parts']

  it('rebuilds every stored part except reasoning without text', async () => {
    const chunks = buildPersistedAssistantReplayChunks({
      publicId: 'assistant-1',
      parts: storedParts,
      sendReasoning: true,
    })
    const rebuilt = await rebuildMessage(chunks)
    const rebuiltParts = rebuilt.parts.map((part) => {
      if (part.type !== 'reasoning') {
        return part
      }

      const { id: _replayId, ...reasoningPart } = part as { id?: string }

      return reasoningPart
    })

    expect(rebuiltParts).toEqual(storedParts.filter((part) => {
      return !(part.type === 'reasoning' && part.text === '')
    }))
  })

  it('keeps the citations that put a split answer back together', async () => {
    const rebuilt = await rebuildMessage(buildPersistedAssistantReplayChunks({
      publicId: 'assistant-1',
      parts: storedParts,
      sendReasoning: true,
    }))

    expect(joinSplitAnswerText(rebuilt.parts).filter((part) => {
      return part.type === 'text'
    })).toEqual([{ type: 'text', text: 'Ribeye is fatter.', state: 'done' }])
  })

  it('closes every step before the next one and before the finish', () => {
    const chunks = buildPersistedAssistantReplayChunks({
      publicId: 'assistant-1',
      parts: storedParts,
      sendReasoning: false,
    })
    const stepChunks = chunkTypes(chunks).filter((type) => {
      return type.endsWith('-step')
    })

    expect(stepChunks).toEqual([
      'start-step',
      'finish-step',
      'start-step',
      'finish-step',
    ])
    expect(chunks.at(-1)).toEqual({ type: 'finish' })
    expect(chunks.some(chunk => chunk.type === 'reasoning-start'))
      .toBe(false)
  })

  it('sends the usage and creation time as message metadata', () => {
    const usage = { model: 'gpt-5-mini', inputTokens: 1, outputTokens: 2 }
    const [startChunk] = buildPersistedAssistantReplayChunks({
      publicId: 'assistant-1',
      parts: [],
      sendReasoning: true,
      usage: usage as never,
      createdAt: new Date('2026-06-22T14:14:43Z'),
    })

    expect(startChunk).toEqual({
      type: 'start',
      messageId: 'assistant-1',
      messageMetadata: { usage, createdAt: '2026-06-22T14:14:43.000Z' },
    })
  })

  it('sends no metadata for a message without usage or time', () => {
    const [startChunk] = buildPersistedAssistantReplayChunks({
      publicId: 'assistant-1',
      parts: [],
      sendReasoning: true,
      usage: null,
      createdAt: null,
    })

    expect(startChunk).toEqual({ type: 'start', messageId: 'assistant-1' })
  })

  it('keeps a call that waits for approval as it was', () => {
    const chunks = buildPersistedAssistantReplayChunks({
      publicId: 'assistant-1',
      parts: [{
        type: 'tool-create_artifact',
        toolCallId: 'call-1',
        state: 'approval-requested',
        input: { title: 'Plan' },
        approval: { id: 'approval-1', requestReason: 'always-ask' },
      }] as unknown as UIMessage['parts'],
      sendReasoning: true,
    })

    expect(chunks.slice(1, -1)).toEqual([
      {
        type: 'tool-input-available',
        toolCallId: 'call-1',
        toolName: 'create_artifact',
        input: { title: 'Plan' },
      },
      {
        type: 'tool-approval-request',
        approvalId: 'approval-1',
        toolCallId: 'call-1',
        reason: 'always-ask',
      },
    ])
  })
})

describe('replay chunks on the wire', () => {
  it('pass the schema the client validates each chunk against', async () => {
    const parts = [
      { type: 'step-start' },
      { type: 'reasoning', text: 'Thinking.', state: 'done' },
      {
        type: 'tool-web_search',
        toolCallId: 'call-provider',
        state: 'output-available',
        input: { query: 'plan' },
        output: { sources: [] },
        providerExecuted: true,
      },
      {
        type: 'tool-read_chat',
        toolCallId: 'call-preliminary',
        state: 'output-available',
        input: {},
        output: { chatId: 'chat-1' },
        preliminary: true,
      },
      {
        type: 'dynamic-tool',
        toolName: 'lookup',
        toolCallId: 'call-dynamic',
        state: 'output-error',
        input: { id: 1 },
      },
      {
        type: 'tool-create_artifact',
        toolCallId: 'call-denied',
        state: 'output-denied',
        input: { title: 'Plan' },
      },
      { type: 'data-tool-budget', data: { round: 1 } },
      { type: 'data-reply-stopped', id: 'stopped-1', data: {} },
      { type: 'text', text: 'Done.', state: 'done' },
    ] as unknown as UIMessage['parts']
    const chunks = buildPersistedAssistantReplayChunks({
      publicId: 'assistant-1',
      parts,
      sendReasoning: true,
      usage: { model: 'gpt-5-mini' } as never,
      createdAt: '2026-06-22T14:14:43.000Z',
    })
    const schema = asSchema(uiMessageChunkSchema)

    for (const chunk of JSON.parse(JSON.stringify(chunks))) {
      const result = await schema.validate!(chunk)

      expect(result.success, JSON.stringify(chunk)).toBe(true)
    }

    expect((await schema.validate!({ type: 'tool-output-available' })).success)
      .toBe(false)
  })
})

describe('replay chunks for parts with missing fields', () => {
  const sparseParts = [
    { type: 'step-start' },
    {
      type: 'tool-read_chat',
      toolCallId: 'call-no-output',
      state: 'output-available',
    },
    {
      type: 'tool-create_artifact',
      toolCallId: 'call-denied',
      state: 'output-denied',
    },
    {
      type: 'tool-web_search_brave',
      toolCallId: 'call-no-input',
      state: 'output-error',
      errorText: 'Failed.',
    },
    { type: 'data-tool-budget' },
    { type: 'text', text: 'Done.', state: 'done' },
  ] as unknown as UIMessage['parts']

  it('pass the client schema after a JSON round trip', async () => {
    const chunks = buildPersistedAssistantReplayChunks({
      publicId: 'assistant-1',
      parts: sparseParts,
      sendReasoning: true,
    })
    const schema = asSchema(uiMessageChunkSchema)

    for (const chunk of JSON.parse(JSON.stringify(chunks))) {
      const result = await schema.validate!(chunk)

      expect(result.success, JSON.stringify(chunk)).toBe(true)
    }
  })

  it('sends null for a missing input, output or data', () => {
    const chunks = buildContinuationReplayChunks({
      publicId: 'assistant-1',
      answeredApprovalIds: new Set(['approval-1']),
      parts: [
        {
          type: 'tool-create_artifact',
          toolCallId: 'call-1',
          state: 'output-available',
          approval: { id: 'approval-1', approved: true },
        },
        ...sparseParts,
      ] as unknown as UIMessage['parts'],
    })

    expect(chunks).toContainEqual({
      type: 'tool-output-available',
      toolCallId: 'call-1',
      output: null,
    })
    expect(chunks).toContainEqual(expect.objectContaining({
      type: 'tool-input-available',
      toolCallId: 'call-no-input',
      input: null,
    }))
    expect(chunks).toContainEqual({ type: 'data-tool-budget', data: null })
  })
})

describe('data parts that are not replayed', () => {
  it('leaves out the missing files notice and keeps other data parts', () => {
    const chunks = buildPersistedAssistantReplayChunks({
      publicId: 'assistant-1',
      parts: [
        {
          type: 'data-missing-files',
          id: 'missing-1',
          data: { count: 1, filenames: ['a.pdf'] },
        },
        { type: 'data-tool-budget', id: 'budget-1', data: { round: 1 } },
        { type: 'text', text: 'Done.' },
      ] as unknown as UIMessage['parts'],
      sendReasoning: true,
    })

    expect(chunkTypes(chunks)).not.toContain('data-missing-files')
    expect(chunkTypes(chunks)).toContain('data-tool-budget')
  })
})

describe('buildContinuationReplayChunks', () => {
  it('sends the answered call and the parts stored after it', () => {
    const chunks = buildContinuationReplayChunks({
      publicId: 'assistant-1',
      answeredApprovalIds: new Set(['approval-1']),
      parts: [
        {
          type: 'tool-create_artifact',
          toolCallId: 'call-1',
          state: 'output-available',
          input: {},
          output: { ok: true },
          approval: { id: 'approval-1', approved: true },
        },
        { type: 'step-start' },
        {
          type: 'tool-read_chat',
          toolCallId: 'call-2',
          state: 'output-available',
          input: { chatId: 'chat-1' },
          output: { chatId: 'chat-1' },
        },
        { type: 'text', text: 'Saved.' },
      ] as unknown as UIMessage['parts'],
    })

    expect(chunkTypes(chunks)).toEqual([
      'start',
      'tool-output-available',
      'start-step',
      'tool-input-available',
      'tool-output-available',
      'text-start',
      'text-delta',
      'text-end',
      'finish-step',
      'finish',
    ])
  })
})
