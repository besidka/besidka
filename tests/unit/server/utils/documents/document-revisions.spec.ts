import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import { eq, inArray } from 'drizzle-orm'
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
  readDocument,
} from '../../../../setup/helpers/documents-db'
import type {
  FakeDocumentStorage,
} from '../../../../setup/helpers/documents-db'
import * as schema from '~~/server/db/schema'
import {
  DOCUMENT_DATA_PART_TYPE,
  DOCUMENT_FORMATS,
  DOCUMENT_READ_MAX_SPEC_BYTES,
} from '#shared/utils/documents'

vi.mock('~~/server/utils/custom-db-types', async () => {
  const { publicIdMockFactory } = await import(
    '../../../../setup/helpers/public-id-mock'
  )

  return await publicIdMockFactory()
})

const {
  DOCUMENT_TOOL_ERROR_CODES,
  createDocumentTool,
  splitRevisionOf,
} = await import('~~/server/utils/documents/create-document-tool')
const {
  DOCUMENT_READ_ERROR_CODES,
  createReadDocumentTool,
} = await import('~~/server/utils/documents/read-document-tool')
const { listChatDocuments } = await import(
  '~~/server/utils/documents/store'
)
const { buildDocumentsContextLine } = await import(
  '~~/server/capabilities/documents'
)

type ToolExecute = (input: unknown, options: unknown) => Promise<unknown>

const PDF_SPEC = {
  specVersion: 1,
  format: 'pdf',
  title: 'Trip plan',
  pageSize: 'A4',
  blocks: [
    { type: 'heading', level: 1, text: 'Trip plan' },
    { type: 'paragraph', runs: [{ text: 'Leave on Friday' }] },
  ],
}

function withText(text: string) {
  return {
    ...PDF_SPEC,
    blocks: [{ type: 'paragraph', runs: [{ text }] }],
  }
}

describe('splitRevisionOf', () => {
  it('takes revisionOf off the spec input', () => {
    expect(splitRevisionOf({ ...PDF_SPEC, revisionOf: ' doc-1 ' })).toEqual({
      revisionOf: 'doc-1',
      specInput: PDF_SPEC,
    })
  })

  it('treats a missing, null or empty value as a new document', () => {
    expect(splitRevisionOf(PDF_SPEC).revisionOf).toBeNull()
    expect(splitRevisionOf({ ...PDF_SPEC, revisionOf: null }).revisionOf)
      .toBeNull()
    expect(splitRevisionOf({ ...PDF_SPEC, revisionOf: '' }).revisionOf)
      .toBeNull()
  })
})

describe('document versions', () => {
  let testDb: MemoryExtractionTestDb
  let storage: FakeDocumentStorage
  let userId: number
  let otherUserId: number
  let chatId: string
  let otherChatId: string
  const logger = { set: vi.fn() }

  beforeEach(async () => {
    testDb = createMemoryExtractionTestDb()
    storage = createFakeDocumentStorage()
    vi.stubGlobal('useFileStorage', () => storage)
    userId = await seedUser(testDb.db, null)
    otherUserId = await seedUser(testDb.db, null)
    chatId = (await seedChat(testDb.db, userId)).id
    otherChatId = (await seedChat(testDb.db, userId)).id
    logger.set.mockClear()
  })

  afterEach(() => {
    testDb.close()
    vi.unstubAllGlobals()
  })

  function createTool(
    options: { chat?: string, isGoogleDerived?: () => boolean } = {},
  ) {
    const tools = createDocumentTool({
      userId,
      chatId: options.chat ?? chatId,
      db: testDb.db,
      logger,
      enabledFormats: DOCUMENT_FORMATS,
      modelId: 'claude-haiku-4-5',
      provider: 'anthropic',
      assistantMessageId: 'ASSISTANT-ULID',
      isGoogleDerived: options.isGoogleDerived,
    })

    return tools.create_document as unknown as { execute: ToolExecute }
  }

  function readTool(
    options: {
      chat?: string
      user?: number
      isGoogleDerived?: () => boolean
    } = {},
  ) {
    const tools = createReadDocumentTool({
      userId: options.user ?? userId,
      chatId: options.chat ?? chatId,
      db: testDb.db,
      logger,
      isGoogleDerived: options.isGoogleDerived,
    })

    return tools.read_document as unknown as { execute: ToolExecute }
  }

  async function create(input: unknown, chat?: string) {
    return await createTool({ chat }).execute(input, {}) as {
      documentId: string
      revision?: number
      rootDocumentId?: string
    }
  }

  it('saves a new version of the same document', async () => {
    const first = await create(PDF_SPEC)
    const second = await create({
      ...withText('Leave on Saturday'),
      revisionOf: first.documentId,
    })

    expect(second).toMatchObject({
      rootDocumentId: first.documentId,
      revision: 2,
    })
    expect(await readDocument(testDb.db, second.documentId)).toMatchObject({
      rootDocumentId: first.documentId,
      revision: 2,
      originChatId: chatId,
    })
    expect(await readDocument(testDb.db, first.documentId)).toMatchObject({
      rootDocumentId: null,
      revision: null,
    })
  })

  it('numbers an edit of an older version after the newest one', async () => {
    const first = await create(PDF_SPEC)

    await create({ ...withText('v2'), revisionOf: first.documentId })

    const third = await create({
      ...withText('v3'),
      revisionOf: first.documentId,
    })

    expect(third.revision).toBe(3)
  })

  it('refuses another format, another chat\'s and another user\'s document',
    async () => {
      const first = await create(PDF_SPEC)
      const elsewhere = await create(PDF_SPEC, otherChatId)

      await expect(createTool().execute({
        specVersion: 1,
        format: 'docx',
        title: 'Letter',
        blocks: [{ type: 'paragraph', runs: [{ text: 'Hi' }] }],
        revisionOf: first.documentId,
      }, {})).rejects.toMatchObject({
        code: DOCUMENT_TOOL_ERROR_CODES.formatMismatch,
      })
      await expect(createTool().execute({
        ...PDF_SPEC,
        revisionOf: elsewhere.documentId,
      }, {})).rejects.toMatchObject({
        code: DOCUMENT_TOOL_ERROR_CODES.unknownDocument,
      })
      await expect(readTool({ user: otherUserId }).execute({
        documentId: first.documentId,
      }, {})).rejects.toMatchObject({
        code: DOCUMENT_READ_ERROR_CODES.notFound,
      })
    })

  it('lets a chat edit a document its messages show (a branch)',
    async () => {
      const elsewhere = await create(PDF_SPEC, otherChatId)

      await testDb.db.insert(schema.messages).values({
        chatId,
        role: 'assistant',
        parts: [{
          type: DOCUMENT_DATA_PART_TYPE,
          data: {
            documentId: elsewhere.documentId,
            format: 'pdf',
            title: 'Trip plan',
            specVersion: 1,
            status: 'ready',
          },
        }],
      } as typeof schema.messages.$inferInsert)

      const read = await readTool().execute({
        documentId: elsewhere.documentId,
      }, {})

      expect(read).toMatchObject({ documentId: elsewhere.documentId })
    })

  it('reads the newest version\'s spec', async () => {
    const first = await create(PDF_SPEC)
    const second = await create({
      ...withText('Leave on Saturday'),
      revisionOf: first.documentId,
    })
    const read = await readTool().execute({
      documentId: first.documentId,
    }, {}) as Record<string, unknown>

    expect(read).toMatchObject({
      documentId: second.documentId,
      format: 'pdf',
      revision: 2,
      spec: withText('Leave on Saturday'),
    })
  })

  it('keeps a version made in a branch out of the chat it came from',
    async () => {
      const first = await create(PDF_SPEC)

      await testDb.db.insert(schema.messages).values({
        chatId: otherChatId,
        role: 'assistant',
        parts: [{
          type: DOCUMENT_DATA_PART_TYPE,
          data: {
            documentId: first.documentId,
            format: 'pdf',
            title: 'Trip plan',
            specVersion: 1,
            status: 'ready',
          },
        }],
      } as typeof schema.messages.$inferInsert)

      const inBranch = await create({
        ...withText('Branch edit'),
        revisionOf: first.documentId,
      }, otherChatId)

      expect(inBranch.revision).toBe(2)

      const read = await readTool().execute({
        documentId: first.documentId,
      }, {}) as Record<string, unknown>

      expect(read).toMatchObject({
        documentId: first.documentId,
        revision: 1,
        spec: PDF_SPEC,
      })
      expect(read.note).toBeUndefined()

      const edited = await create({
        ...withText('Edit in the first chat'),
        revisionOf: read.documentId,
      })

      expect(edited).toMatchObject({
        rootDocumentId: first.documentId,
        revision: 3,
      })
    })

  it('says so when the newest version can no longer be read', async () => {
    const first = await create(PDF_SPEC)
    const second = await create({
      ...withText('Leave on Saturday'),
      revisionOf: first.documentId,
    })

    await testDb.db.update(schema.documents)
      .set({ specR2Key: null })
      .where(eq(schema.documents.id, second.documentId))

    const read = await readTool().execute({
      documentId: second.documentId,
    }, {}) as Record<string, unknown>

    expect(read).toMatchObject({ documentId: first.documentId, revision: 1 })
    expect(read.note).toContain('Version 2 of this document')
  })

  it('does not take a deleted newest version for lost work', async () => {
    const first = await create(PDF_SPEC)
    const second = await create({
      ...withText('Leave on Saturday'),
      revisionOf: first.documentId,
    })

    await testDb.db.update(schema.documents)
      .set({ specR2Key: null, status: 'failed', errorCode: 'file_deleted' })
      .where(eq(schema.documents.id, second.documentId))

    const read = await readTool().execute({
      documentId: second.documentId,
    }, {}) as Record<string, unknown>

    expect(read).toMatchObject({ documentId: first.documentId, revision: 1 })
    expect(read.note).toContain('Version 2 was saved and then deleted')
    expect(read.note).toContain('not add the changes of version 2 back')
    expect(Object.keys(read).indexOf('note'))
      .toBeLessThan(Object.keys(read).indexOf('spec'))
  })

  it('names the deleted newer versions in the context line', async () => {
    const first = await create(PDF_SPEC)
    const second = await create({
      ...withText('Leave on Saturday'),
      revisionOf: first.documentId,
    })
    const third = await create({
      ...withText('Leave on Sunday'),
      revisionOf: second.documentId,
    })

    expect(await buildDocumentsContextLine(testDb.db, { userId, chatId }))
      .not.toContain('deleted')

    await testDb.db.update(schema.documents)
      .set({ title: null, status: 'failed', errorCode: 'file_deleted' })
      .where(inArray(schema.documents.id, [
        second.documentId,
        third.documentId,
      ]))

    const line = await buildDocumentsContextLine(testDb.db, { userId, chatId })

    expect(line).toContain(
      `"Trip plan" (PDF, id ${first.documentId}, `
      + 'newer deleted versions: 2, 3)',
    )
    expect(line).toContain('never call them lost or missing')
  })

  it('still lists a document when all its versions are deleted', async () => {
    const only = await create(PDF_SPEC)

    await testDb.db.update(schema.documents)
      .set({ title: null, status: 'failed', errorCode: 'file_deleted' })
      .where(eq(schema.documents.id, only.documentId))

    const line = await buildDocumentsContextLine(testDb.db, { userId, chatId })

    expect(line).toContain(`"Untitled" (PDF, id ${only.documentId})`)
    expect(line).not.toContain('newer deleted versions')
  })

  it('withholds a Google-marked document outside a Google chat',
    async () => {
      const marked = await createTool({ isGoogleDerived: () => true })
        .execute(PDF_SPEC, {}) as { documentId: string }

      await expect(readTool({ isGoogleDerived: () => false }).execute({
        documentId: marked.documentId,
      }, {})).rejects.toMatchObject({
        code: DOCUMENT_READ_ERROR_CODES.googleWithheld,
      })
      await expect(readTool({ isGoogleDerived: () => true }).execute({
        documentId: marked.documentId,
      }, {})).resolves.toMatchObject({ documentId: marked.documentId })
    })

  it('keeps the Google mark on a new version of a marked document',
    async () => {
      const marked = await createTool({ isGoogleDerived: () => true })
        .execute(PDF_SPEC, {}) as { documentId: string }
      const next = await createTool({ isGoogleDerived: () => false })
        .execute({
          ...withText('v2'),
          revisionOf: marked.documentId,
        }, {}) as { documentId: string }

      expect(await readDocument(testDb.db, next.documentId)).toMatchObject({
        googleDerivedAt: expect.any(Date),
      })
    })

  it('refuses a spec over the read cap', async () => {
    const paragraphs = Math.ceil(DOCUMENT_READ_MAX_SPEC_BYTES / 3000) + 1
    const big = await create({
      ...PDF_SPEC,
      blocks: Array.from({ length: paragraphs }, () => {
        return { type: 'paragraph', runs: [{ text: 'x'.repeat(3000) }] }
      }),
    })

    await expect(readTool().execute({
      documentId: big.documentId,
    }, {})).rejects.toMatchObject({
      code: DOCUMENT_READ_ERROR_CODES.tooLarge,
    })
  })

  it('lists a document a branch shows, and the branch\'s own version',
    async () => {
      const parent = await create(PDF_SPEC, otherChatId)

      await testDb.db.insert(schema.messages).values({
        chatId,
        role: 'assistant',
        parts: [{
          type: DOCUMENT_DATA_PART_TYPE,
          data: {
            documentId: parent.documentId,
            format: 'pdf',
            title: 'Trip plan',
            specVersion: 1,
            status: 'ready',
          },
        }],
      } as typeof schema.messages.$inferInsert)

      const shown = await buildDocumentsContextLine(testDb.db, {
        userId,
        chatId,
      })

      expect(shown).toContain(parent.documentId)

      const inBranch = await create({
        ...withText('Branch edit'),
        revisionOf: parent.documentId,
      })
      const listed = await listChatDocuments(testDb.db, {
        userId,
        chatId,
        limit: 10,
      })

      expect(listed.map(document => document.id))
        .toEqual([inBranch.documentId])
      expect(await listChatDocuments(testDb.db, {
        userId,
        chatId: otherChatId,
        limit: 10,
      })).toEqual([expect.objectContaining({ id: parent.documentId })])
    })

  it('looks shown documents up in chunks under the D1 parameter limit',
    async () => {
      const shownElsewhere = await create(PDF_SPEC, otherChatId)
      const shownIds = [
        ...Array.from({ length: 119 }, (_value, index) => {
          return `pub-${100000 + index}`
        }),
        shownElsewhere.documentId,
      ]

      await testDb.db.insert(schema.messages).values({
        chatId,
        role: 'assistant',
        parts: shownIds.map((documentId) => {
          return {
            type: DOCUMENT_DATA_PART_TYPE,
            data: {
              documentId,
              format: 'pdf',
              title: 'Trip plan',
              specVersion: 1,
              status: 'ready',
            },
          }
        }),
      } as typeof schema.messages.$inferInsert)

      const selectSpy = vi.spyOn(testDb.db, 'select')
      const listed = await listChatDocuments(testDb.db, {
        userId,
        chatId,
        limit: 10,
      })

      expect(listed.map(document => document.id))
        .toEqual([shownElsewhere.documentId])
      expect(selectSpy).toHaveBeenCalledTimes(4)
      selectSpy.mockRestore()
    })

  it('lists only the newest version of each document', async () => {
    const first = await create(PDF_SPEC)
    const second = await create({
      ...withText('v2'),
      revisionOf: first.documentId,
    })
    const other = await create({ ...PDF_SPEC, title: 'Packing list' })
    const listed = await listChatDocuments(testDb.db, {
      userId,
      chatId,
      limit: 10,
    })

    expect(listed.map(document => document.id).sort())
      .toEqual([second.documentId, other.documentId].sort())

    const line = await buildDocumentsContextLine(testDb.db, { userId, chatId })

    expect(line).toContain('version 2')
    expect(line).toContain('read_document')
    expect(line).not.toContain(first.documentId)

    const withoutReading = await buildDocumentsContextLine(testDb.db, {
      userId,
      chatId,
      blockedPermissions: ['native__read_documents'],
    })
    const withoutWriting = await buildDocumentsContextLine(testDb.db, {
      userId,
      chatId,
      blockedPermissions: ['native__write_documents'],
    })

    expect(withoutReading).toContain('version 2')
    expect(withoutReading).not.toContain('read_document')
    expect(withoutWriting).toContain('read_document')
    expect(withoutWriting).not.toContain('create_document')
  })
})
