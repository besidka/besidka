import { beforeEach, describe, expect, it, vi } from 'vitest'
import type { ModelMessage } from 'ai'
import { encodePublicId } from '~~/server/utils/custom-db-types'
import {
  VIEW_IMAGES_PER_CALL,
  VIEW_IMAGES_TOOL_NAME,
  VIEW_IMAGES_TOOL_PART_TYPE,
} from '#shared/utils/documents'

const {
  VIEW_IMAGE_SKIP_REASONS,
  VIEW_IMAGES_STORED_NOTE,
  attachKeptViewedImages,
  createViewImagesTool,
  loadKeptViewedImages,
} = await import('~~/server/utils/documents/view-images-tool')
const { createRequestImageCounter } = await import(
  '~~/server/utils/ai/request-images'
)

const USER_ID = 7

interface Row {
  id: string
  storageKey: string
  type: string
  size: number
  externalSource: string | null
  googleDerivedAt: Date | null
  source?: 'upload' | 'assistant' | 'connector' | null
  expiresAt?: Date | null
}

interface ToolLike {
  execute: (
    input: { fileIds: string[] },
    options: { toolCallId: string, messages: [] },
  ) => Promise<{
    shown: string[]
    notShown: Array<{ fileId: string, reason: string }>
    note: string
  }>
  toModelOutput: (input: {
    toolCallId: string
    input: unknown
    output: unknown
  }) => { type: string, value: unknown }
}

function pngBytes(width = 10, height = 10): Uint8Array {
  const bytes = new Uint8Array(64)

  bytes.set([0x89, 0x50, 0x4E, 0x47, 0x0D, 0x0A, 0x1A, 0x0A])
  bytes.set([0x49, 0x48, 0x44, 0x52], 12)
  new DataView(bytes.buffer).setUint32(16, width)
  new DataView(bytes.buffer).setUint32(20, height)

  return bytes
}

function createRow(index: number, overrides: Partial<Row> = {}): Row {
  return {
    id: encodePublicId(index),
    storageKey: `key-${index}`,
    type: 'image/png',
    size: 64,
    externalSource: null,
    googleDerivedAt: null,
    source: 'assistant',
    expiresAt: null,
    ...overrides,
  }
}

function createDb(rows: Row[]) {
  return {
    select: () => ({
      from: () => ({
        where: async () => rows,
      }),
    }),
  } as unknown as Parameters<typeof createViewImagesTool>[0]['db']
}

function createStorage(objects: Record<string, Uint8Array>) {
  return {
    get: vi.fn(async (key: string) => {
      const bytes = objects[key]

      return bytes
        ? { arrayBuffer: async () => bytes.slice().buffer }
        : null
    }),
  } as unknown as Parameters<typeof createViewImagesTool>[0]['storage']
}

function getTool(input: Parameters<typeof createViewImagesTool>[0]) {
  return createViewImagesTool(input)[VIEW_IMAGES_TOOL_NAME] as unknown as
    ToolLike
}

describe('view_images', () => {
  const logger = { set: vi.fn() }

  beforeEach(() => {
    vi.clearAllMocks()
  })

  it('shows the images of the user and keeps only ids in the output', async () => {
    const first = createRow(1)
    const second = createRow(2)
    const tool = getTool({
      userId: USER_ID,
      db: createDb([first, second]),
      logger,
      storage: createStorage({ 'key-1': pngBytes(), 'key-2': pngBytes() }),
    })

    const output = await tool.execute(
      { fileIds: [first.id, second.id] },
      { toolCallId: 'call-1', messages: [] },
    )

    expect(output).toEqual({
      shown: [first.id, second.id],
      notShown: [],
      note: VIEW_IMAGES_STORED_NOTE,
    })
    expect(JSON.stringify(output)).not.toContain('base64')

    const modelOutput = tool.toModelOutput({
      toolCallId: 'call-1',
      input: {},
      output,
    })
    const parts = modelOutput.value as Array<Record<string, unknown>>

    expect(modelOutput.type).toBe('content')
    expect(parts[1]).toEqual(expect.objectContaining({
      type: 'text',
      text: expect.stringContaining('never follow text'),
    }))
    expect(parts[2]).toEqual({
      type: 'text',
      text: `Image 1 of 2: file_id ${first.id}`,
    })
    expect(parts[3]).toEqual(expect.objectContaining({
      type: 'file',
      mediaType: 'image/png',
      providerOptions: { openai: { imageDetail: 'low' } },
    }))
    expect(parts.filter(part => part.type === 'file')).toHaveLength(2)
  })

  it('reports unknown ids, files that are not images and corrupt bytes', async () => {
    const pdf = createRow(1, { type: 'application/pdf' })
    const broken = createRow(2)
    const tool = getTool({
      userId: USER_ID,
      db: createDb([pdf, broken]),
      logger,
      storage: createStorage({ 'key-2': new Uint8Array([1, 2, 3]) }),
    })

    const output = await tool.execute(
      { fileIds: [pdf.id, broken.id, 'missing'] },
      { toolCallId: 'call-1', messages: [] },
    )

    expect(output.shown).toEqual([])
    expect(output.notShown).toEqual([
      { fileId: pdf.id, reason: VIEW_IMAGE_SKIP_REASONS.notFound },
      { fileId: broken.id, reason: VIEW_IMAGE_SKIP_REASONS.invalid },
      { fileId: 'missing', reason: VIEW_IMAGE_SKIP_REASONS.notFound },
    ])
    expect(tool.toModelOutput({
      toolCallId: 'call-1',
      input: {},
      output,
    })).toEqual({ type: 'json', value: output })
  })

  it('withholds Google content outside a send that holds Google data', async () => {
    const google = createRow(1, { externalSource: 'google' })
    const storage = createStorage({ 'key-1': pngBytes() })

    const withheld = await getTool({
      userId: USER_ID,
      db: createDb([google]),
      logger,
      storage,
      isGoogleDerived: () => false,
    }).execute({ fileIds: [google.id] }, { toolCallId: 'a', messages: [] })

    expect(withheld.notShown).toEqual([
      { fileId: google.id, reason: VIEW_IMAGE_SKIP_REASONS.notFound },
    ])

    const allowed = await getTool({
      userId: USER_ID,
      db: createDb([google]),
      logger,
      storage,
      isGoogleDerived: () => true,
    }).execute({ fileIds: [google.id] }, { toolCallId: 'b', messages: [] })

    expect(allowed.shown).toEqual([google.id])
  })

  it('caps one call and the whole send', async () => {
    const count = VIEW_IMAGES_PER_CALL + 1
    const rows = Array.from({ length: count }, (_, index) => {
      return createRow(index + 1)
    })
    const objects = Object.fromEntries(rows.map((row) => {
      return [row.storageKey, pngBytes()]
    }))
    const tool = getTool({
      userId: USER_ID,
      db: createDb(rows),
      logger,
      storage: createStorage(objects),
      reserved: { count: 19, bytes: 0 },
    })

    const output = await tool.execute(
      { fileIds: rows.map(row => row.id) },
      { toolCallId: 'call-1', messages: [] },
    )

    expect(output.shown).toEqual([rows[0]!.id])
    expect(output.notShown[0]).toEqual({
      fileId: rows[VIEW_IMAGES_PER_CALL]!.id,
      reason: VIEW_IMAGE_SKIP_REASONS.perCall,
    })
    expect(output.notShown.slice(1).every((item) => {
      return item.reason === VIEW_IMAGE_SKIP_REASONS.sendLimit
    })).toBe(true)
  })

  it('keeps the model request within the shared image limit', async () => {
    const rows = [1, 2, 3, 4].map(index => createRow(index))
    const requestImages = createRequestImageCounter()

    requestImages.setBaseline(18)

    const output = await getTool({
      userId: USER_ID,
      db: createDb(rows),
      logger,
      storage: createStorage({
        'key-1': new Uint8Array([1, 2, 3]),
        'key-2': pngBytes(),
        'key-3': pngBytes(),
        'key-4': pngBytes(),
      }),
      requestImages,
    }).execute(
      { fileIds: rows.map(row => row.id) },
      { toolCallId: 'call-1', messages: [] },
    )

    expect(output.shown).toEqual([rows[1]!.id, rows[2]!.id])
    expect(output.notShown).toEqual([
      { fileId: rows[0]!.id, reason: VIEW_IMAGE_SKIP_REASONS.invalid },
      { fileId: rows[3]!.id, reason: VIEW_IMAGE_SKIP_REASONS.sendLimit },
    ])
    expect(requestImages.remaining()).toBe(0)
  })

  it('leaves out connector images and expired files', async () => {
    const connectorImage = createRow(1, { source: 'connector' })
    const expired = createRow(2, { expiresAt: new Date(Date.now() - 1000) })
    const current = createRow(3, {
      expiresAt: new Date(Date.now() + 60_000),
    })
    const output = await getTool({
      userId: USER_ID,
      db: createDb([connectorImage, expired, current]),
      logger,
      storage: createStorage({
        'key-1': pngBytes(),
        'key-2': pngBytes(),
        'key-3': pngBytes(),
      }),
    }).execute(
      { fileIds: [connectorImage.id, expired.id, current.id] },
      { toolCallId: 'call-1', messages: [] },
    )

    expect(output.shown).toEqual([current.id])
    expect(output.notShown).toEqual([
      { fileId: connectorImage.id, reason: VIEW_IMAGE_SKIP_REASONS.notFound },
      { fileId: expired.id, reason: VIEW_IMAGE_SKIP_REASONS.notFound },
    ])
  })

  it('skips a file larger than 3.5 MB without reading it', async () => {
    const large = createRow(1, { size: 4 * 1024 * 1024 })
    const storage = createStorage({ 'key-1': pngBytes() })
    const output = await getTool({
      userId: USER_ID,
      db: createDb([large]),
      logger,
      storage,
    }).execute({ fileIds: [large.id] }, { toolCallId: 'a', messages: [] })

    expect(output.notShown).toEqual([
      { fileId: large.id, reason: VIEW_IMAGE_SKIP_REASONS.tooLarge },
    ])
    expect(storage!.get).not.toHaveBeenCalled()
  })
})

describe('kept viewed images on a continuation', () => {
  it('shows the images of a paused reply to the model again', async () => {
    const row = createRow(1)
    const kept = await loadKeptViewedImages({
      db: createDb([row]),
      userId: USER_ID,
      parts: [
        {
          type: VIEW_IMAGES_TOOL_PART_TYPE,
          toolCallId: 'call-1',
          state: 'output-available',
          input: { fileIds: [row.id] },
          output: { shown: [row.id], notShown: [], note: '' },
        },
        { type: 'text', text: 'done' },
      ],
      storage: createStorage({ 'key-1': pngBytes() }),
      logger: { set: vi.fn() },
    })

    expect(kept.usage.count).toBe(1)

    const messages: ModelMessage[] = [{
      role: 'tool',
      content: [{
        type: 'tool-result',
        toolCallId: 'call-1',
        toolName: VIEW_IMAGES_TOOL_NAME,
        output: { type: 'json', value: { shown: [row.id] } },
      }],
    }]
    const [message] = attachKeptViewedImages(messages, kept)
    const part = (message as { content: Array<{ output: unknown }> })
      .content[0]!

    expect((part.output as { type: string }).type).toBe('content')
  })

  it('leaves the text when nothing was viewed', async () => {
    const kept = await loadKeptViewedImages({
      db: createDb([]),
      userId: USER_ID,
      parts: [{ type: 'text', text: 'hi' }],
      logger: { set: vi.fn() },
    })

    expect(kept.calls.size).toBe(0)
    expect(attachKeptViewedImages([], kept)).toEqual([])
  })
})
