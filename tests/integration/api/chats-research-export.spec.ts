import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import * as schema from '~~/server/db/schema'
import {
  createMemoryExtractionTestDb,
  type MemoryExtractionTestDb,
  seedChat,
  seedMessage,
  seedUser,
} from '../../setup/helpers/memory-extraction-db'
import { createMemoryBucket } from '../../setup/helpers/research-run'

const mocks = vi.hoisted(() => ({
  requireFeature: vi.fn(async (_event: unknown, _flag: string) => undefined),
  fetch: vi.fn(),
}))

vi.mock('cloudflare:workers', () => ({ env: {} }))

vi.mock('~~/server/utils/custom-db-types', async () => {
  const { publicIdMockFactory } = await import(
    '../../setup/helpers/public-id-mock'
  )

  return await publicIdMockFactory()
})

vi.mock('~~/server/utils/features/guards', async importOriginal => ({
  ...await importOriginal<Record<string, unknown>>(),
  requireFeature: mocks.requireFeature,
}))

vi.mock('~~/server/utils/documents/rate-limit', () => ({
  enforceDocumentRateLimit: async () => undefined,
}))

vi.mock('~~/server/utils/storage/guard', () => ({
  assertStorageAvailable: async () => undefined,
}))

vi.mock('~~/server/utils/logging/request-logger', () => ({
  useRequestLogger: () => ({ set: vi.fn() }),
}))

const REPORT_PARTS = [
  { type: 'text', text: '# Solar plan\n\nIt pays [1](https://example.com/a).' },
  {
    type: 'source-url',
    sourceId: '1',
    url: 'https://example.com/a',
    title: 'A page',
  },
  {
    type: 'data-research',
    data: { provider: 'google', level: 'quick', modelId: 'hosted-agent' },
  },
]

type Target = 'pdf' | 'docx' | 'artifact'

describe('POST /chats/[slug]/research/export', () => {
  let testDb: MemoryExtractionTestDb
  let storage: ReturnType<typeof createMemoryBucket>
  let userId: number
  let sessionUserId: number
  let chat: { id: string, slug: string }

  beforeEach(async () => {
    vi.clearAllMocks()
    mocks.requireFeature.mockResolvedValue(undefined)
    testDb = createMemoryExtractionTestDb()
    storage = createMemoryBucket()
    userId = await seedUser(testDb.db)
    sessionUserId = userId
    chat = await seedChat(testDb.db, userId)
    await seedMessage(
      testDb.db,
      chat.id,
      'assistant',
      REPORT_PARTS,
      new Date('2026-12-25T08:00:00Z'),
      { publicId: 'report-1' },
    )
    vi.stubGlobal('useDb', () => testDb.db)
    vi.stubGlobal('useFileStorage', () => storage.bucket)
    vi.stubGlobal('fetch', mocks.fetch)
    vi.stubGlobal('$fetch', mocks.fetch)
    vi.stubGlobal('useUserSession', async () => ({
      user: { id: String(sessionUserId) },
    }))
    vi.stubGlobal('getRouterParams', (event: { params: unknown }) => {
      return event.params
    })
    vi.stubGlobal('readValidatedBody', async (
      event: { body: unknown },
      parse: (body: unknown) => unknown,
    ) => parse(event.body))
  })

  afterEach(() => {
    testDb.close()
    vi.unstubAllGlobals()
  })

  async function exportReport(target: Target, messageId = 'report-1') {
    const { default: handler } = await import(
      '../../../server/api/v1/chats/[slug]/research/export.post'
    )

    return await (handler as unknown as (event: unknown) => Promise<any>)({
      params: { slug: chat.slug },
      body: { messageId, target },
      context: {},
    })
  }

  it('saves the report as the spec of a document', async () => {
    const result = await exportReport('docx')
    const [row] = await testDb.db.select().from(schema.documents)

    expect(result).toEqual({
      target: 'docx',
      documentId: row!.id,
      title: 'Solar plan',
    })
    expect(row).toMatchObject({
      userId,
      originChatId: chat.id,
      originMessagePublicId: 'report-1',
      createdVia: 'research',
      aiGenerated: true,
      originModel: 'hosted-agent',
      googleDerivedAt: null,
      status: 'spec_ready',
    })
    expect(storage.objects.get(row!.specR2Key!)).toContain('A page')
    expect(mocks.fetch).not.toHaveBeenCalled()
  })

  it('returns the same document again, one for each format', async () => {
    const first = await exportReport('docx')

    expect(await exportReport('docx')).toEqual(first)
    expect((await exportReport('pdf')).documentId)
      .not.toBe(first.documentId)
    expect(await testDb.db.select().from(schema.documents)).toHaveLength(2)
  })

  it('makes a new document when the earlier one failed', async () => {
    const first = await exportReport('pdf')

    await testDb.db.update(schema.documents).set({ status: 'failed' })

    expect((await exportReport('pdf')).documentId)
      .not.toBe(first.documentId)
  })

  it('makes one artifact with the report and its sources', async () => {
    const first = await exportReport('artifact')

    expect(first).toMatchObject({
      target: 'artifact',
      kind: 'markdown',
      title: 'Solar plan',
      version: 1,
    })
    expect(await exportReport('artifact')).toEqual(first)

    const rows = await testDb.db.select().from(schema.artifacts)

    expect(rows).toHaveLength(1)
    expect(rows[0]).toMatchObject({
      createdVia: 'research',
      originChatId: chat.id,
      originMessageId: 'report-1',
    })
  })

  it('lists the copies in the context of the chat for its owner', async () => {
    const document = await exportReport('docx')
    const artifact = await exportReport('artifact')
    const { loadOwnedChatContext } = await import(
      '../../../server/utils/chats/context/load-chat-context'
    )
    const context = await loadOwnedChatContext(
      testDb.db as never,
      userId,
      chat.slug,
      { includeArtifacts: true },
    )
    const exportIds = [
      `artifact:${artifact.artifactId}`,
      `document:${document.documentId}`,
    ]

    expect(context!.outputs.map(({ id }) => id))
      .toEqual(expect.arrayContaining(exportIds))
    expect(context!.outputs.find(({ id }) => id === exportIds[1]))
      .toMatchObject({
        kind: 'document',
        title: 'Solar plan',
        messageId: 'report-1',
        meta: { documentFormat: 'docx' },
      })

    const withoutArtifacts = await loadOwnedChatContext(
      testDb.db as never,
      userId,
      chat.slug,
    )

    expect(withoutArtifacts!.outputs.map(({ id }) => id))
      .not.toContain(exportIds[0])

    await testDb.db.update(schema.documents).set({ status: 'failed' })
    await testDb.db.update(schema.artifacts).set({ takedownAt: new Date() })

    const later = await loadOwnedChatContext(
      testDb.db as never,
      userId,
      chat.slug,
      { includeArtifacts: true },
    )

    expect(later!.outputs.map(({ id }) => id).filter((id) => {
      return exportIds.includes(id)
    })).toEqual([])
  })

  it('marks the copy of a report from a chat with Google data', async () => {
    await testDb.db.update(schema.chats).set({ googleDataAt: new Date() })
    await exportReport('docx')
    await exportReport('artifact')

    const [document] = await testDb.db.select().from(schema.documents)
    const [artifact] = await testDb.db.select().from(schema.artifacts)

    expect(document!.googleDerivedAt).toBeInstanceOf(Date)
    expect(artifact!.googleDerivedAt).toBeInstanceOf(Date)
  })

  it('refuses a message that is not a report', async () => {
    await seedMessage(
      testDb.db,
      chat.id,
      'assistant',
      [{ type: 'text', text: 'Hi' }],
      new Date(),
      { publicId: 'reply-1' },
    )

    await expect(exportReport('docx', 'reply-1'))
      .rejects.toMatchObject({ status: 404 })
    await expect(exportReport('docx', 'missing'))
      .rejects.toMatchObject({ status: 404 })
  })

  it('refuses a report of another user', async () => {
    sessionUserId = await seedUser(testDb.db)

    await expect(exportReport('artifact'))
      .rejects.toMatchObject({ status: 404 })
    expect(await testDb.db.select().from(schema.artifacts)).toHaveLength(0)
  })

  it.each([
    ['docx', ['research.export', 'documents', 'documents.docx']],
    ['pdf', ['research.export', 'documents', 'documents.pdf']],
    ['artifact', ['research.export', 'artifacts']],
  ] as const)('checks the features of %s', async (target, flags) => {
    await exportReport(target)

    expect(mocks.requireFeature.mock.calls.map(call => call[1]))
      .toEqual(flags)
  })
})
