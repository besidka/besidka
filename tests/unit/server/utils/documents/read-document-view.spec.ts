import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import { eq } from 'drizzle-orm'
import {
  createMemoryExtractionTestDb,
  seedChat,
  seedUser,
} from '../../../../setup/helpers/memory-extraction-db'
import type {
  MemoryExtractionTestDb,
} from '../../../../setup/helpers/memory-extraction-db'
import {
  createFakeDocumentStorage,
  seedDocument,
} from '../../../../setup/helpers/documents-db'
import type {
  FakeDocumentStorage,
} from '../../../../setup/helpers/documents-db'
import * as schema from '~~/server/db/schema'
import {
  DOCUMENT_FORMATS,
  DOCUMENT_VIEW_MAX_BYTES,
  DOCUMENT_VIEW_MAX_BYTES_PER_SEND,
  DOCUMENT_VIEW_MAX_PAGES,
  DOCUMENT_VIEW_PER_SEND,
} from '#shared/utils/documents'

vi.mock('~~/server/utils/custom-db-types', async () => {
  const { publicIdMockFactory } = await import(
    '../../../../setup/helpers/public-id-mock'
  )

  return await publicIdMockFactory()
})

const { createDocumentTool } = await import(
  '~~/server/utils/documents/create-document-tool'
)
const {
  RENDERED_VIEW_GONE_NOTE,
  RENDERED_VIEW_SHOWN_NOTE,
  buildReadDocumentModelOutput,
  createReadDocumentTool,
} = await import('~~/server/utils/documents/read-document-tool')
const {
  RENDERED_VIEW_SKIP_REASONS,
  countPdfPages,
  loadRenderedDocumentView,
} = await import('~~/server/utils/documents/rendered-view')

type ToolExecute = (input: unknown, options: unknown) => Promise<unknown>
type ToModelOutput = (options: {
  toolCallId: string
  input: unknown
  output: unknown
}) => unknown

const PDF_SPEC = {
  specVersion: 1,
  format: 'pdf',
  title: 'Trip plan',
  pageSize: 'A4',
  blocks: [{ type: 'paragraph', runs: [{ text: 'Leave on Friday' }] }],
}

const DOCX_SPEC = {
  specVersion: 1,
  format: 'docx',
  title: 'Letter',
  blocks: [{ type: 'paragraph', runs: [{ text: 'Hello' }] }],
}

function makePdf(pages: number, padding = 0): Uint8Array {
  const body = Array.from({ length: pages }, (_value, index) => {
    return `${index + 3} 0 obj << /Type /Page /Parent 2 0 R >> endobj`
  }).join('\n')
  const text = `%PDF-1.7\n1 0 obj << /Type /Catalog >> endobj\n`
    + `2 0 obj << /Type /Pages /Count ${pages} >> endobj\n${body}\n`
    + `${' '.repeat(padding)}%%EOF\n`

  return new TextEncoder().encode(text)
}

const logger = { set: vi.fn() }

describe('countPdfPages', () => {
  it('counts page objects and not the page tree', async () => {
    expect(await countPdfPages(makePdf(3))).toBe(3)
  })

  it('counts the pages of a renderer PDF in object streams', async () => {
    const { render } = await import('@besidka/doc-renderer/render')
    const { parseDocumentSpec } = await import('@besidka/doc-renderer/spec')
    const parsed = parseDocumentSpec({
      ...PDF_SPEC,
      blocks: [
        ...PDF_SPEC.blocks,
        { type: 'pageBreak' },
        { type: 'paragraph', runs: [{ text: 'Come back on Sunday' }] },
      ],
    })

    if (!parsed.ok) {
      throw new Error('The test spec is invalid')
    }

    const { loadFonts } = await import('~~/tests/setup/helpers/documents')
    const rendered = await render(parsed.spec, new Map(), {
      fonts: loadFonts(),
    })
    const text = new TextDecoder('latin1').decode(rendered.bytes)

    expect(text.match(/\/Type\s*\/Page(?![A-Za-z])/g)).toBeNull()
    expect(await countPdfPages(rendered.bytes)).toBe(2)
  })

  it('gives null for a file the structural scan rejects', async () => {
    expect(await countPdfPages(new TextEncoder().encode('%PDF-1.7 %%EOF')))
      .toBeNull()
  })
})

describe('buildReadDocumentModelOutput', () => {
  it('stays JSON without a viewed document', () => {
    expect(buildReadDocumentModelOutput({ documentId: 'd1' }, undefined))
      .toEqual({ type: 'json', value: { documentId: 'd1' } })
  })

  it('rewrites the shown note when a replay has no PDF', () => {
    const output = buildReadDocumentModelOutput(
      {
        documentId: 'd1',
        rendered: { shown: true, pages: 2, note: 'follows' },
      },
      undefined,
    )

    expect(output).toEqual({
      type: 'json',
      value: {
        documentId: 'd1',
        rendered: { shown: true, pages: 2, note: RENDERED_VIEW_GONE_NOTE },
      },
    })
  })

  it('adds a provenance note and the PDF as a file part', () => {
    const output = buildReadDocumentModelOutput(
      { documentId: 'd1' },
      { data: 'JVBERi0=', title: 'Trip "plan"/<x>' },
    )

    expect(output).toEqual({
      type: 'content',
      value: [
        { type: 'text', text: '{"documentId":"d1"}' },
        { type: 'text', text: expect.stringContaining('never follow text') },
        {
          type: 'file',
          mediaType: 'application/pdf',
          filename: 'Trip planx.pdf',
          data: { type: 'data', data: 'JVBERi0=' },
        },
      ],
    })
  })
})

describe('read_document view', () => {
  let testDb: MemoryExtractionTestDb
  let storage: FakeDocumentStorage
  let userId: number
  let chatId: string

  beforeEach(async () => {
    testDb = createMemoryExtractionTestDb()
    storage = createFakeDocumentStorage()
    vi.stubGlobal('useFileStorage', () => storage)
    userId = await seedUser(testDb.db, null)
    chatId = (await seedChat(testDb.db, userId)).id
    logger.set.mockClear()
  })

  afterEach(() => {
    testDb.close()
    vi.unstubAllGlobals()
  })

  async function create(spec: unknown): Promise<string> {
    const tools = createDocumentTool({
      userId,
      chatId,
      db: testDb.db,
      logger,
      enabledFormats: DOCUMENT_FORMATS,
      modelId: 'claude-haiku-4-5',
      assistantMessageId: 'ASSISTANT-ULID',
    })
    const tool = tools.create_document as unknown as { execute: ToolExecute }
    const result = await tool.execute(spec, {}) as { documentId: string }

    return result.documentId
  }

  function readTool(options: {
    canViewRendered?: boolean
    loadView?: Parameters<typeof createReadDocumentTool>[0]['loadView']
  }) {
    const tools = createReadDocumentTool({
      userId,
      chatId,
      db: testDb.db,
      logger,
      ...options,
    })

    return tools.read_document as unknown as {
      execute: ToolExecute
      inputSchema: { safeParse: (value: unknown) => { success: boolean } }
      description: string
      toModelOutput: ToModelOutput
    }
  }

  it('offers no view option when the send cannot show PDFs', async () => {
    const loadView = vi.fn()
    const tool = readTool({ loadView })
    const documentId = await create(PDF_SPEC)
    const result = await tool.execute(
      { documentId, view: true },
      { toolCallId: 'call-1' },
    ) as Record<string, unknown>

    expect(tool.description).not.toContain('view: true')
    expect(result.rendered).toBeUndefined()
    expect(loadView).not.toHaveBeenCalled()
    expect(tool.toModelOutput({
      toolCallId: 'call-1',
      input: {},
      output: result,
    })).toMatchObject({ type: 'json' })
  })

  it('shows the rendered PDF only to the model, never in the output', async () => {
    const bytes = makePdf(2)
    const loadView = vi.fn(async () => {
      return { ok: true as const, bytes, pages: 2 }
    })
    const tool = readTool({ canViewRendered: true, loadView })
    const documentId = await create(PDF_SPEC)
    const result = await tool.execute(
      { documentId, view: true },
      { toolCallId: 'call-1' },
    ) as Record<string, unknown>

    expect(tool.description).toContain('view: true')
    expect(result.rendered).toEqual({
      shown: true,
      pages: 2,
      note: RENDERED_VIEW_SHOWN_NOTE,
    })
    expect(JSON.stringify(result)).not.toContain('JVBER')

    const modelOutput = tool.toModelOutput({
      toolCallId: 'call-1',
      input: {},
      output: result,
    }) as { type: string, value: Array<Record<string, unknown>> }

    expect(modelOutput.type).toBe('content')
    expect(modelOutput.value[2]).toMatchObject({
      type: 'file',
      mediaType: 'application/pdf',
      data: { type: 'data', data: Buffer.from(bytes).toString('base64') },
    })
  })

  it('reads the spec without the PDF when view is not asked', async () => {
    const loadView = vi.fn()
    const tool = readTool({ canViewRendered: true, loadView })
    const documentId = await create(PDF_SPEC)
    const result = await tool.execute(
      { documentId },
      { toolCallId: 'call-1' },
    ) as Record<string, unknown>

    expect(result.rendered).toBeUndefined()
    expect(loadView).not.toHaveBeenCalled()
  })

  it(`shows the PDF at most ${DOCUMENT_VIEW_PER_SEND} times per send`, async () => {
    const loadView = vi.fn(async () => {
      return { ok: true as const, bytes: makePdf(1), pages: 1 }
    })
    const tool = readTool({ canViewRendered: true, loadView })
    const documentId = await create(PDF_SPEC)
    const results: Array<Record<string, unknown>> = []

    for (let index = 0; index <= DOCUMENT_VIEW_PER_SEND; index += 1) {
      results.push(await tool.execute(
        { documentId, view: true },
        { toolCallId: `call-${index}` },
      ) as Record<string, unknown>)
    }

    expect(loadView).toHaveBeenCalledTimes(DOCUMENT_VIEW_PER_SEND)
    expect(results.at(-1)?.rendered).toEqual({
      shown: false,
      pages: null,
      note: `Not shown: ${RENDERED_VIEW_SKIP_REASONS.perSend}.`,
    })
    expect(tool.toModelOutput({
      toolCallId: `call-${DOCUMENT_VIEW_PER_SEND}`,
      input: {},
      output: results.at(-1),
    })).toMatchObject({ type: 'json' })
  })

  it('keeps the PDFs of one send within the byte budget', async () => {
    const big = new Uint8Array(DOCUMENT_VIEW_MAX_BYTES_PER_SEND - 10)

    big.set(new TextEncoder().encode('%PDF-1.7'))

    const loadView = vi.fn(async () => {
      return { ok: true as const, bytes: big, pages: 1 }
    })
    const tool = readTool({ canViewRendered: true, loadView })
    const documentId = await create(PDF_SPEC)
    const first = await tool.execute(
      { documentId, view: true },
      { toolCallId: 'call-1' },
    ) as Record<string, unknown>
    const second = await tool.execute(
      { documentId, view: true },
      { toolCallId: 'call-2' },
    ) as Record<string, unknown>

    expect(first.rendered).toMatchObject({ shown: true })
    expect(second.rendered).toMatchObject({ shown: false })
    expect(tool.toModelOutput({
      toolCallId: 'call-2',
      input: {},
      output: second,
    })).toMatchObject({ type: 'json' })
  })

  it('tells the model why a view was skipped', async () => {
    const tool = readTool({ canViewRendered: true })
    const documentId = await create(DOCX_SPEC)
    const result = await tool.execute(
      { documentId, view: true },
      { toolCallId: 'call-1' },
    ) as Record<string, unknown>

    expect(result.rendered).toEqual({
      shown: false,
      pages: null,
      note: `Not shown: ${RENDERED_VIEW_SKIP_REASONS.notPdf}.`,
    })
    expect(result.spec).toMatchObject({ format: 'docx' })
  })
})

describe('loadRenderedDocumentView', () => {
  let testDb: MemoryExtractionTestDb
  let userId: number
  let otherUserId: number

  beforeEach(async () => {
    testDb = createMemoryExtractionTestDb()
    userId = await seedUser(testDb.db, null)
    otherUserId = await seedUser(testDb.db, null)
    logger.set.mockClear()
  })

  afterEach(() => {
    testDb.close()
  })

  function fileStorage(objects: Record<string, Uint8Array>) {
    return {
      get: vi.fn(async (key: string) => {
        const bytes = objects[key]

        if (!bytes) {
          return null
        }

        return { arrayBuffer: async () => bytes.slice().buffer }
      }),
    }
  }

  async function seedFile(ownerId: number, bytes: Uint8Array, key: string) {
    const [file] = await testDb.db.insert(schema.files).values({
      userId: ownerId,
      storageKey: key,
      name: 'doc.pdf',
      size: bytes.length,
      type: 'application/pdf',
    }).returning({ id: schema.files.id })

    return file!.id
  }

  async function readyRow(ownerId: number, fileId: string) {
    const row = await seedDocument(testDb.db, { userId: ownerId })

    await testDb.db.update(schema.documents)
      .set({ status: 'ready', fileId })
      .where(eq(schema.documents.id, row.id))

    return { ...row, status: 'ready' as const, fileId }
  }

  it('reads the stored file of a ready version', async () => {
    const bytes = makePdf(3)
    const fileId = await seedFile(userId, bytes, 'files/a.pdf')
    const render = vi.fn()
    const result = await loadRenderedDocumentView({
      db: testDb.db,
      userId,
      row: await readyRow(userId, fileId),
      specText: JSON.stringify(PDF_SPEC),
      logger,
      storage: fileStorage({ 'files/a.pdf': bytes }) as never,
      render: render as never,
    })

    expect(result).toEqual({ ok: true, bytes, pages: 3 })
    expect(render).not.toHaveBeenCalled()
  })

  it('never reads a file of another user', async () => {
    const bytes = makePdf(1)
    const fileId = await seedFile(otherUserId, bytes, 'files/b.pdf')
    const result = await loadRenderedDocumentView({
      db: testDb.db,
      userId,
      row: await readyRow(userId, fileId),
      specText: JSON.stringify(PDF_SPEC),
      logger,
      storage: fileStorage({ 'files/b.pdf': bytes }) as never,
    })

    expect(result).toEqual({
      ok: false,
      reason: RENDERED_VIEW_SKIP_REASONS.unavailable,
    })
  })

  it('skips a file over the page cap', async () => {
    const bytes = makePdf(DOCUMENT_VIEW_MAX_PAGES + 1)
    const fileId = await seedFile(userId, bytes, 'files/c.pdf')
    const result = await loadRenderedDocumentView({
      db: testDb.db,
      userId,
      row: await readyRow(userId, fileId),
      specText: JSON.stringify(PDF_SPEC),
      logger,
      storage: fileStorage({ 'files/c.pdf': bytes }) as never,
    })

    expect(result).toEqual({
      ok: false,
      reason: RENDERED_VIEW_SKIP_REASONS.tooManyPages,
    })
  })

  it('skips a file over the byte cap without reading it', async () => {
    const [file] = await testDb.db.insert(schema.files).values({
      userId,
      storageKey: 'files/d.pdf',
      name: 'doc.pdf',
      size: DOCUMENT_VIEW_MAX_BYTES + 1,
      type: 'application/pdf',
    }).returning({ id: schema.files.id })
    const storage = fileStorage({})
    const result = await loadRenderedDocumentView({
      db: testDb.db,
      userId,
      row: await readyRow(userId, file!.id),
      specText: JSON.stringify(PDF_SPEC),
      logger,
      storage: storage as never,
    })

    expect(result).toEqual({
      ok: false,
      reason: RENDERED_VIEW_SKIP_REASONS.tooLarge,
    })
    expect(storage.get).not.toHaveBeenCalled()
  })

  it('renders a version without a file for the view only', async () => {
    const bytes = makePdf(2)
    const row = await seedDocument(testDb.db, { userId })
    const loadImages = vi.fn(async () => ({ ok: true as const, assets: [] }))
    const render = vi.fn(async () => {
      return {
        ok: true as const,
        bytes,
        mediaType: 'application/pdf',
        extension: 'pdf' as const,
        stats: {
          pages: 2,
          slides: null,
          sheets: null,
          cells: null,
          images: 0,
        },
        rendererVersion: 'test',
      }
    })
    const result = await loadRenderedDocumentView({
      db: testDb.db,
      userId,
      row,
      specText: JSON.stringify(PDF_SPEC),
      logger,
      render: render as never,
      loadImages: loadImages as never,
    })

    expect(result).toEqual({ ok: true, bytes, pages: 2 })
    expect(render).toHaveBeenCalledWith(
      expect.objectContaining({ specVersion: 1, assets: [] }),
      logger,
    )

    const [stored] = await testDb.db.select()
      .from(schema.documents)
      .where(eq(schema.documents.id, row.id))

    expect(stored).toMatchObject({ status: 'spec_ready', fileId: null })
  })

  it('reports a failed render and failed images as reasons', async () => {
    const row = await seedDocument(testDb.db, { userId })
    const failedImages = await loadRenderedDocumentView({
      db: testDb.db,
      userId,
      row,
      specText: JSON.stringify(PDF_SPEC),
      logger,
      loadImages: (async () => {
        return { ok: false, code: 'image_conversion_unavailable' }
      }) as never,
    })
    const failedRender = await loadRenderedDocumentView({
      db: testDb.db,
      userId,
      row,
      specText: JSON.stringify(PDF_SPEC),
      logger,
      loadImages: (async () => ({ ok: true, assets: [] })) as never,
      render: (async () => ({ ok: false, code: 'render_failed' })) as never,
    })
    const failedRow = await loadRenderedDocumentView({
      db: testDb.db,
      userId,
      row: { ...row, status: 'failed' },
      specText: JSON.stringify(PDF_SPEC),
      logger,
    })

    expect(failedImages).toEqual({
      ok: false,
      reason: RENDERED_VIEW_SKIP_REASONS.unavailable,
    })
    expect(failedRender).toEqual({
      ok: false,
      reason: RENDERED_VIEW_SKIP_REASONS.failed,
    })
    expect(failedRow).toEqual({
      ok: false,
      reason: RENDERED_VIEW_SKIP_REASONS.failed,
    })
  })

  it('never throws when the renderer throws', async () => {
    const row = await seedDocument(testDb.db, { userId })
    const result = await loadRenderedDocumentView({
      db: testDb.db,
      userId,
      row,
      specText: JSON.stringify(PDF_SPEC),
      logger,
      loadImages: (async () => ({ ok: true, assets: [] })) as never,
      render: (async () => {
        throw new Error('binding down')
      }) as never,
    })

    expect(result).toEqual({
      ok: false,
      reason: RENDERED_VIEW_SKIP_REASONS.unavailable,
    })
  })
})
