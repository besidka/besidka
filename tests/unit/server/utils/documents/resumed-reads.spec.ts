import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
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
import { DOCUMENT_READ_MAX_SPEC_BYTES } from '#shared/utils/documents'

vi.mock('~~/server/utils/custom-db-types', async () => {
  const { publicIdMockFactory } = await import(
    '../../../../setup/helpers/public-id-mock'
  )

  return await publicIdMockFactory()
})

const {
  DOCUMENT_SPEC_NOT_KEPT_NOTE,
  DOCUMENT_SPEC_REPEATED_NOTE,
  RESUMED_DOCUMENT_READS_MAX,
  loadResumedDocumentReads,
} = await import('~~/server/utils/documents/resumed-reads')
const { rewriteDocumentToolParts } = await import(
  '~~/server/utils/documents/message-parts'
)
const { buildResumedAssistantMessages } = await import(
  '~~/server/utils/tool-approval/continuation'
)

const SPEC = {
  specVersion: 1,
  format: 'xlsx',
  title: 'Creative hours',
  sheets: [{
    name: 'Hours',
    columns: [{ header: 'Hours', type: 'number' }],
    rows: [[8]],
  }],
}

describe('loadResumedDocumentReads', () => {
  let testDb: MemoryExtractionTestDb
  let storage: FakeDocumentStorage
  let userId: number
  let chatId: string
  let otherChatId: string
  const logger = { set: vi.fn() }

  beforeEach(async () => {
    testDb = createMemoryExtractionTestDb()
    storage = createFakeDocumentStorage()
    vi.stubGlobal('useFileStorage', () => storage)
    userId = await seedUser(testDb.db, null)
    chatId = (await seedChat(testDb.db, userId)).id
    otherChatId = (await seedChat(testDb.db, userId)).id
    logger.set.mockClear()
  })

  afterEach(() => {
    testDb.close()
    vi.unstubAllGlobals()
  })

  async function seed(
    key: string,
    options: {
      chat?: string
      specText?: string
      googleDerivedAt?: Date
    } = {},
  ) {
    storage.objects.set(key, options.specText ?? JSON.stringify(SPEC))

    return await seedDocument(testDb.db, {
      userId,
      format: 'xlsx',
      title: 'Creative hours',
      originChatId: options.chat ?? chatId,
      specR2Key: key,
      ...(options.googleDerivedAt
        ? { googleDerivedAt: options.googleDerivedAt }
        : {}),
    })
  }

  function storedRead(toolCallId: string, documentId: string) {
    return {
      type: 'tool-read_document',
      toolCallId,
      state: 'output-available',
      input: { documentId },
      output: {
        documentId,
        format: 'xlsx',
        title: 'Creative hours',
        revision: 1,
      },
    }
  }

  function load(parts: unknown[], isGoogleDerived = false) {
    return loadResumedDocumentReads({
      db: testDb.db,
      userId,
      chatId,
      parts,
      isGoogleDerived: () => isGoogleDerived,
      logger,
    })
  }

  it('gives the model the spec that D1 does not keep', async () => {
    const row = await seed('spec-1')
    const parts = rewriteDocumentToolParts([{
      ...storedRead('call-1', row.id),
      output: {
        ...storedRead('call-1', row.id).output,
        spec: SPEC,
      },
    }] as never)

    expect(JSON.stringify(parts)).not.toContain('sheets')

    const { modelMessage, storedMessage } = buildResumedAssistantMessages({
      messageId: 'message-1',
      parts,
      decisions: [],
      stashedResults: await load(parts),
    })

    expect(modelMessage.parts[0]).toMatchObject({
      toolCallId: 'call-1',
      output: { documentId: row.id, revision: 1, spec: SPEC },
    })
    expect(JSON.stringify(storedMessage)).not.toContain('sheets')
  })

  it('gives the spec of one version once, in its newest call', async () => {
    const row = await seed('spec-1')
    const results = await load([
      storedRead('call-1', row.id),
      storedRead('call-2', row.id),
    ])

    expect(results.get('call-1')?.output).toEqual({
      ...storedRead('call-1', row.id).output,
      note: DOCUMENT_SPEC_REPEATED_NOTE,
    })
    expect(results.get('call-2')?.output).toMatchObject({ spec: SPEC })
    expect(storage.get).toHaveBeenCalledTimes(1)
  })

  function documentPart(
    documentId: string,
    rootDocumentId: string,
    revision: number,
  ) {
    return {
      type: 'data-document',
      data: {
        documentId,
        format: 'xlsx',
        title: 'Creative hours',
        specVersion: 1,
        status: 'spec_ready',
        rootDocumentId,
        revision,
      },
    }
  }

  it('names a newer version the same reply already made', async () => {
    const row = await seed('spec-1')
    const other = await seed('spec-2')
    const results = await load([
      documentPart(row.id, row.id, 1),
      storedRead('call-1', row.id),
      documentPart('doc-v2', row.id, 2),
      documentPart('doc-v3', row.id, 3),
      documentPart('doc-other', other.id, 9),
      storedRead('call-2', other.id),
    ])

    expect(results.get('call-1')?.output).toMatchObject({
      spec: SPEC,
      note: expect.stringMatching(/^Version 3 .*documentId doc-v3\./),
    })
    expect(results.get('call-2')?.output).not.toHaveProperty('note')
  })

  it('never logs a piece of a broken spec', async () => {
    const row = await seed('spec-1', { specText: 'SECRET CELL {' })

    await load([storedRead('call-1', row.id)])

    expect(JSON.stringify(logger.set.mock.calls)).toContain('"failed":1')
    expect(JSON.stringify(logger.set.mock.calls)).not.toContain('SECRET')
  })

  it('withholds Google content unless the send holds Google data',
    async () => {
      const row = await seed('spec-1', { googleDerivedAt: new Date() })
      const parts = [storedRead('call-1', row.id)]
      const withheld = await load(parts)

      expect(withheld.get('call-1')?.output).toEqual({
        ...storedRead('call-1', row.id).output,
        note: DOCUMENT_SPEC_NOT_KEPT_NOTE,
      })
      expect(storage.get).not.toHaveBeenCalled()

      const allowed = await load(parts, true)

      expect(allowed.get('call-1')?.output).toMatchObject({ spec: SPEC })
    })

  it('leaves the note for a document of another chat, a deleted spec, a '
    + 'spec over the cap and a failed read', async () => {
    const elsewhere = await seed('spec-1', { chat: otherChatId })
    const deleted = await seed('spec-2')
    const large = await seed('spec-3', {
      specText: JSON.stringify('x'.repeat(DOCUMENT_READ_MAX_SPEC_BYTES)),
    })
    const broken = await seed('spec-4', { specText: '{' })

    storage.objects.delete('spec-2')

    const results = await load([
      storedRead('call-1', elsewhere.id),
      storedRead('call-2', deleted.id),
      storedRead('call-3', large.id),
      storedRead('call-4', broken.id),
    ])

    for (const toolCallId of ['call-1', 'call-2', 'call-3', 'call-4']) {
      const output = results.get(toolCallId)?.output

      expect(output).toMatchObject({ note: DOCUMENT_SPEC_NOT_KEPT_NOTE })
      expect(output).not.toHaveProperty('spec')
    }
  })

  it('reads only the newest documents of a long reply', async () => {
    const rows = []

    for (let index = 0; index <= RESUMED_DOCUMENT_READS_MAX; index += 1) {
      rows.push(await seed(`spec-${index}`))
    }

    const results = await load(rows.map((row, index) => {
      return storedRead(`call-${index}`, row.id)
    }))

    expect(results.get('call-0')?.output).not.toHaveProperty('spec')
    expect(results.get(`call-${RESUMED_DOCUMENT_READS_MAX}`)?.output)
      .toHaveProperty('spec')
    expect(storage.get).toHaveBeenCalledTimes(RESUMED_DOCUMENT_READS_MAX)
  })

  it('ignores failed reads and other tools', async () => {
    const results = await load([
      { type: 'text', text: 'Hi' },
      { type: 'tool-google__drive_read_file', toolCallId: 'call-1' },
      {
        ...storedRead('call-2', 'doc'),
        state: 'output-error',
        output: undefined,
      },
    ])

    expect(results.size).toBe(0)
    expect(logger.set).not.toHaveBeenCalled()
  })
})
