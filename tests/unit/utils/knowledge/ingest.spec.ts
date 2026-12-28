import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import { sha256Hex } from '#shared/utils/knowledge-hash'
import { countKnowledgeChars } from '#shared/utils/project-knowledge-budget'
import { getKnowledgeRelativePathIssue } from '#shared/utils/project-knowledge-path'
import { KNOWLEDGE_LIMITS } from '#shared/utils/project-knowledge-policy'
import {
  knowledgeItemCreateSchema,
} from '#shared/utils/project-knowledge-schemas'
import { encodePublicId } from '~~/server/utils/custom-db-types'
import {
  assertKnowledgeRelativePath,
  commitKnowledgeProject,
  commitKnowledgeRequest,
  createKnowledgeNote,
  findKnowledgeRemovalTargets,
  hashKnowledgeText,
  ingestKnowledgeItems,
  removeKnowledgeItems,
  updateKnowledgeItemMetadata,
  updateKnowledgeMode,
  updateKnowledgeNote,
} from '~~/server/utils/knowledge/ingest'
import { knowledgeItemTextKey } from '~~/server/utils/knowledge/storage-keys'
import { createKnowledgeApiHarness } from '../../../setup/helpers/knowledge-api'
import type { KnowledgeApiHarness } from '../../../setup/helpers/knowledge-api'

const mocks = vi.hoisted(() => ({
  invalidateStorageCache: vi.fn(),
  commitKnowledgeChange: vi.fn(),
  ensureKnowledgePackFresh: vi.fn(),
  loggerSet: vi.fn(),
}))

vi.mock('evlog', () => ({
  createError: (input: {
    message: string
    status?: number
    why?: string
    fix?: string
  }) => {
    const exception = new Error(input.message)

    Object.assign(exception, input)

    return exception
  },
  useLogger: () => ({ set: vi.fn() }),
  createRequestLogger: () => ({ set: vi.fn(), emit: vi.fn() }),
  log: { error: vi.fn(), warn: vi.fn(), info: vi.fn(), debug: vi.fn() },
}))

vi.mock('~~/server/api/v1/storage/index.get', () => ({
  invalidateStorageCache: mocks.invalidateStorageCache,
}))

vi.mock('~~/server/utils/knowledge/pack', () => ({
  commitKnowledgeChange: mocks.commitKnowledgeChange,
  ensureKnowledgePackFresh: mocks.ensureKnowledgePackFresh,
}))

const OWNER = 1
const STRANGER = 2
const PROJECT = 10
const OTHER_PROJECT = 11
const HASH_A = 'a'.repeat(64)
const HASH_B = 'b'.repeat(64)
const FILE_EXPIRY_SECONDS = 1_900_000_000

type BatchInput = Parameters<typeof ingestKnowledgeItems>[1]
type BatchItem = BatchInput['items'][number]

describe('knowledge ingestion', () => {
  let harness: KnowledgeApiHarness

  function context(
    userId: number = OWNER,
    projectId: number = PROJECT,
  ) {
    return {
      userId,
      actorId: userId,
      storageUserId: userId,
      projectId,
      organizationId: null,
      isGiven: false,
      logger: { set: mocks.loggerSet },
    }
  }

  function fileItem(overrides: Partial<BatchItem> = {}): BatchItem {
    return {
      title: 'Guide',
      mediaType: 'text/markdown',
      extractor: 'text',
      extractStatus: 'ready',
      text: 'hello world',
      ...overrides,
    } as BatchItem
  }

  async function ingest(
    items: BatchItem[],
    options: { commit?: boolean, userId?: number, projectId?: number } = {},
  ) {
    return await ingestKnowledgeItems(
      context(options.userId, options.projectId),
      { items, commit: options.commit },
    )
  }

  function itemRows(projectId: number = PROJECT) {
    return harness.testDb.sqlite.prepare(
      'select * from project_knowledge_items where project_id = ?'
      + ' order by id',
    ).all(projectId) as Array<Record<string, any>>
  }

  function objectKeys(): string[] {
    return [...harness.bucket.objects.keys()].sort()
  }

  async function expectRejection(
    action: Promise<unknown>,
    expected: { status: number, message?: string },
  ) {
    await expect(action).rejects.toMatchObject(expected)
  }

  beforeEach(() => {
    vi.clearAllMocks()
    harness = createKnowledgeApiHarness()
    harness.install()
    harness.testDb.insertProject({ id: PROJECT, userId: OWNER })
    harness.testDb.insertProject({ id: OTHER_PROJECT, userId: OWNER })
    harness.testDb.insertStorage({ userId: OWNER })
    mocks.invalidateStorageCache.mockResolvedValue(undefined)
    mocks.commitKnowledgeChange.mockImplementation(async (input: {
      userId: number
      projectId: number
      removeItemIds?: number[]
    }) => {
      for (const itemId of input.removeItemIds ?? []) {
        harness.testDb.sqlite.prepare(
          'delete from project_knowledge_items'
          + ' where id = ? and project_id = ? and user_id = ?',
        ).run(itemId, input.projectId, input.userId)
      }

      harness.testDb.sqlite.prepare(
        'update projects set knowledge_version'
        + ' = coalesce(knowledge_version, 0) + 1 where id = ?',
      ).run(input.projectId)

      const row = harness.testDb.getProjectRow(input.projectId)!

      return {
        version: row.knowledge_version,
        packVersion: row.knowledge_pack_version,
      }
    })
  })

  afterEach(() => {
    harness.close()
  })

  describe('ingestKnowledgeItems', () => {
    it('stores rows and text objects with server-computed sizes', async () => {
      const text = 'Привіт world\nsecond line'
      const result = await ingest([fileItem({ text })])
      const [row] = itemRows()
      const counts = countKnowledgeChars(text)

      expect(result.items).toHaveLength(1)
      expect(result.skipped).toEqual([])
      expect(result.items[0]).toMatchObject({
        kind: 'file',
        title: 'Guide',
        fileId: null,
        textBytes: new TextEncoder().encode(text).length,
        latinChars: counts.latinChars,
        cyrillicChars: counts.cyrillicChars,
        otherChars: counts.otherChars,
        extractor: 'text',
        extractStatus: 'ready',
      })
      expect(row).toMatchObject({
        user_id: OWNER,
        project_id: PROJECT,
        text_bytes: new TextEncoder().encode(text).length,
        latin_chars: counts.latinChars,
        cyrillic_chars: counts.cyrillicChars,
      })
      expect(objectKeys()).toEqual([
        knowledgeItemTextKey(OWNER, PROJECT, row!.id),
      ])
      expect(harness.bucket.objects.get(objectKeys()[0]!)).toBe(text)
      expect(mocks.invalidateStorageCache).toHaveBeenCalledWith(
        OWNER,
        expect.anything(),
      )
    })

    it('never trusts client counts or sizes', async () => {
      const item = {
        ...fileItem({ text: 'abc' }),
        latinChars: 9999,
        cyrillicChars: 9999,
        otherChars: 9999,
        textBytes: 9999,
      } as BatchItem

      await ingest([item])

      expect(itemRows()[0]).toMatchObject({
        text_bytes: 3,
        latin_chars: 3,
        cyrillic_chars: 0,
        other_chars: 0,
      })
    })

    it('writes the text objects one after another', async () => {
      await ingest([
        fileItem({ title: 'One', text: 'one' }),
        fileItem({ title: 'Two', text: 'two' }),
        fileItem({ title: 'Three', text: 'three' }),
      ])

      expect(harness.bucket.getMaxInFlight()).toBe(1)
      expect(objectKeys()).toHaveLength(3)
    })

    it('bumps the version without building when commit is not set', async () => {
      harness.testDb.sqlite.prepare(
        'update projects set knowledge_version = 4,'
        + ' knowledge_pack_version = 4 where id = ?',
      ).run(PROJECT)

      const result = await ingest([fileItem()])

      expect(mocks.commitKnowledgeChange).not.toHaveBeenCalled()
      expect(result).toMatchObject({ version: 5, packVersion: 4 })
    })

    it('rebuilds a current pack on an empty commit after uncommitted batches', async () => {
      harness.testDb.sqlite.prepare(
        'update projects set knowledge_version = 4,'
        + ' knowledge_pack_version = 4 where id = ?',
      ).run(PROJECT)
      mocks.ensureKnowledgePackFresh.mockImplementation(async () => {
        const row = harness.testDb.getProjectRow(PROJECT)!

        harness.testDb.sqlite.prepare(
          'update projects set knowledge_pack_version = ? where id = ?',
        ).run(row.knowledge_version, PROJECT)
      })

      await ingest([fileItem({ title: 'One', contentHash: HASH_A })])
      await ingest([fileItem({ title: 'Two', text: 'two', contentHash: HASH_B })])

      expect(harness.testDb.getProjectRow(PROJECT)).toMatchObject({
        knowledge_version: 6,
        knowledge_pack_version: 4,
      })

      const result = await commitKnowledgeRequest(
        context(),
        { remove: [], folderId: null },
      )

      expect(mocks.ensureKnowledgePackFresh).toHaveBeenCalledOnce()
      expect(mocks.ensureKnowledgePackFresh).toHaveBeenCalledWith(
        expect.objectContaining({ ignoreBuildInterval: true }),
      )
      expect(mocks.commitKnowledgeChange).not.toHaveBeenCalled()
      expect(result).toMatchObject({ version: 6, packVersion: 6 })
    })

    it('does not bump when every item of an uncommitted batch is a duplicate', async () => {
      harness.testDb.sqlite.prepare(
        'update projects set knowledge_version = 4,'
        + ' knowledge_pack_version = 4 where id = ?',
      ).run(PROJECT)
      harness.testDb.insertItem({
        userId: OWNER,
        projectId: PROJECT,
        contentHash: HASH_A,
      })

      const result = await ingest([fileItem({ contentHash: HASH_A })])

      expect(result.skipped).toEqual([{ index: 0, reason: 'duplicate' }])
      expect(result).toMatchObject({ version: 4, packVersion: 4 })
    })

    it('does not double-bump when commit is true', async () => {
      harness.testDb.sqlite.prepare(
        'update projects set knowledge_version = 4,'
        + ' knowledge_pack_version = 4 where id = ?',
      ).run(PROJECT)

      const result = await ingest([fileItem()], { commit: true })

      expect(mocks.commitKnowledgeChange).toHaveBeenCalledOnce()
      expect(result.version).toBe(5)
    })

    it('rolls the rows back and answers 500 when the bump fails', async () => {
      const failingDb = harness.testDb.db as unknown as {
        update: () => unknown
      }
      const originalUpdate = failingDb.update.bind(failingDb)

      failingDb.update = () => {
        failingDb.update = originalUpdate

        throw new Error('D1 is down')
      }

      await expectRejection(
        ingest([fileItem()]),
        { status: 500, message: 'Failed to update the project knowledge index' },
      )

      expect(harness.testDb.countItems(PROJECT)).toBe(0)
      expect(objectKeys()).toEqual([])
    })

    it('runs the commit flow once when commit is true', async () => {
      const result = await ingest(
        [fileItem({ title: 'One' }), fileItem({ title: 'Two', text: 'two' })],
        { commit: true },
      )

      expect(mocks.commitKnowledgeChange).toHaveBeenCalledOnce()
      expect(mocks.commitKnowledgeChange).toHaveBeenCalledWith(
        expect.objectContaining({ userId: OWNER, projectId: PROJECT }),
      )
      expect(result.version).toBe(1)
    })

    it('does not touch D1 or R2 when the batch fails commit', async () => {
      mocks.commitKnowledgeChange.mockRejectedValue(new Error('build down'))

      await expectRejection(
        ingest([fileItem()], { commit: true }),
        { status: 500 },
      )

      expect(itemRows()).toHaveLength(1)
      expect(objectKeys()).toHaveLength(1)
    })

    it('skips a duplicate content hash and reports its index', async () => {
      harness.testDb.insertItem({
        userId: OWNER,
        projectId: PROJECT,
        contentHash: HASH_A,
      })

      const result = await ingest([
        fileItem({ title: 'Existing', contentHash: HASH_A }),
        fileItem({ title: 'Fresh', contentHash: HASH_B, text: 'fresh' }),
        fileItem({ title: 'Again', contentHash: HASH_B, text: 'fresh' }),
      ])

      expect(result.skipped).toEqual([
        { index: 0, reason: 'duplicate' },
        { index: 2, reason: 'duplicate' },
      ])
      expect(result.items.map((item) => {
        return item.title
      })).toEqual(['Fresh'])
      expect(harness.testDb.countItems(PROJECT)).toBe(2)
      expect(objectKeys()).toHaveLength(1)
    })

    it('writes no rows or objects when every item is a duplicate', async () => {
      harness.testDb.insertItem({
        userId: OWNER,
        projectId: PROJECT,
        contentHash: HASH_A,
      })

      const result = await ingest([fileItem({ contentHash: HASH_A })])

      expect(result.items).toEqual([])
      expect(result.skipped).toEqual([{ index: 0, reason: 'duplicate' }])
      expect(harness.bucket.calls).toEqual([])
      expect(mocks.commitKnowledgeChange).not.toHaveBeenCalled()
      expect(mocks.invalidateStorageCache).not.toHaveBeenCalled()
    })

    it('still commits when commit is true and every item is a duplicate', async () => {
      harness.testDb.insertItem({
        userId: OWNER,
        projectId: PROJECT,
        contentHash: HASH_A,
      })

      const result = await ingest(
        [fileItem({ contentHash: HASH_A })],
        { commit: true },
      )

      expect(result.items).toEqual([])
      expect(result.skipped).toEqual([{ index: 0, reason: 'duplicate' }])
      expect(mocks.commitKnowledgeChange).toHaveBeenCalledOnce()
      expect(result.version).toBe(1)
      expect(harness.bucket.calls).toEqual([])
    })

    it('settles the pack when a committing batch only repeats an uncommitted one', async () => {
      const first = await ingest([fileItem({ contentHash: HASH_A })])

      expect(first.version).toBe(1)
      expect(mocks.commitKnowledgeChange).not.toHaveBeenCalled()

      const second = await ingest(
        [fileItem({ contentHash: HASH_A })],
        { commit: true },
      )

      expect(second.items).toEqual([])
      expect(second.skipped).toEqual([{ index: 0, reason: 'duplicate' }])
      expect(second.version).toBe(1)
      expect(mocks.commitKnowledgeChange).not.toHaveBeenCalled()
      expect(mocks.ensureKnowledgePackFresh).toHaveBeenCalledOnce()
      expect(mocks.ensureKnowledgePackFresh).toHaveBeenCalledWith(
        expect.objectContaining({ ignoreBuildInterval: true }),
      )
      expect(harness.testDb.getProjectRow(PROJECT)?.knowledge_version)
        .toBe(1)
    })

    it('leaves the expiry of a skipped item file untouched', async () => {
      harness.testDb.insertFile({
        id: 5,
        userId: OWNER,
        expiresAt: FILE_EXPIRY_SECONDS,
      })
      harness.testDb.insertFile({
        id: 6,
        userId: OWNER,
        expiresAt: FILE_EXPIRY_SECONDS,
      })
      harness.testDb.insertItem({
        userId: OWNER,
        projectId: PROJECT,
        contentHash: HASH_A,
      })

      const result = await ingest([
        fileItem({ contentHash: HASH_A, fileId: encodePublicId(5) }),
        fileItem({
          title: 'Fresh',
          contentHash: HASH_B,
          text: 'fresh',
          fileId: encodePublicId(6),
        }),
      ])

      expect(result.skipped).toEqual([{ index: 0, reason: 'duplicate' }])
      expect(result.items).toHaveLength(1)
      expect(harness.testDb.getFileRow(5)?.expires_at)
        .toBe(FILE_EXPIRY_SECONDS)
      expect(harness.testDb.getFileRow(6)?.expires_at).toBeNull()
    })

    it('does not answer 409 for a skipped item whose file is already linked', async () => {
      harness.testDb.insertFile({ id: 5, userId: OWNER })
      await ingest([fileItem({
        fileId: encodePublicId(5),
        contentHash: HASH_A,
      })])

      const result = await ingest([
        fileItem({ fileId: encodePublicId(5), contentHash: HASH_A }),
      ])

      expect(result.items).toEqual([])
      expect(result.skipped).toEqual([{ index: 0, reason: 'duplicate' }])
    })

    it('treats the same hash in another project as new', async () => {
      harness.testDb.insertItem({
        userId: OWNER,
        projectId: OTHER_PROJECT,
        contentHash: HASH_A,
      })

      const result = await ingest([fileItem({ contentHash: HASH_A })])

      expect(result.skipped).toEqual([])
      expect(result.items).toHaveLength(1)
    })

    it('recomputes nothing for a no-text item and writes no object', async () => {
      harness.testDb.insertFile({
        id: 5,
        userId: OWNER,
        type: 'application/pdf',
        size: 4096,
        name: 'scan.pdf',
        expiresAt: FILE_EXPIRY_SECONDS,
      })

      const result = await ingest([
        fileItem({
          fileId: encodePublicId(5),
          title: undefined,
          mediaType: undefined,
          extractor: 'client-unpdf',
          extractStatus: 'no-text',
          text: '',
          pageCount: 3,
        }),
      ])

      expect(result.items[0]).toMatchObject({
        title: 'scan.pdf',
        mediaType: 'application/pdf',
        sizeBytes: 4096,
        textBytes: 0,
        extractStatus: 'no-text',
        pageCount: 3,
        fileId: encodePublicId(5),
      })
      expect(harness.bucket.calls).toEqual([])
    })

    it('links a library file and clears its expiry in the same batch', async () => {
      harness.testDb.insertFile({
        id: 5,
        userId: OWNER,
        type: 'application/pdf',
        expiresAt: FILE_EXPIRY_SECONDS,
      })

      expect(harness.testDb.getFileRow(5)?.expires_at)
        .toBe(FILE_EXPIRY_SECONDS)

      await ingest([fileItem({ fileId: encodePublicId(5) })])

      expect(harness.testDb.getFileRow(5)?.expires_at).toBeNull()
      expect(itemRows()[0]).toMatchObject({ file_id: 5, kind: 'file' })
    })

    it('accepts an image original', async () => {
      harness.testDb.insertFile({
        id: 6,
        userId: OWNER,
        type: 'image/png',
        name: 'diagram.png',
      })

      const result = await ingest([
        fileItem({ fileId: encodePublicId(6), text: 'diagram caption' }),
      ])

      expect(result.items[0]).toMatchObject({ mediaType: 'image/png' })
    })

    it('refuses a copy of a Google Drive file with 400', async () => {
      harness.testDb.insertFile({ id: 7, userId: OWNER })
      harness.testDb.sqlite
        .prepare('update files set external_source = \'google\' where id = ?')
        .run(7)

      await expectRejection(
        ingest([fileItem({ fileId: encodePublicId(7), text: 'drive text' })]),
        { status: 400 },
      )

      expect(harness.testDb.countItems()).toBe(0)
      expect(harness.bucket.calls).toEqual([])
    })

    it('refuses a file made in a chat that holds Google data', async () => {
      harness.testDb.insertFile({ id: 8, userId: OWNER })
      harness.testDb.sqlite
        .prepare('update files set google_derived_at = 1 where id = ?')
        .run(8)

      await expectRejection(
        ingest([fileItem({ fileId: encodePublicId(8), text: 'derived' })]),
        { status: 400 },
      )

      expect(harness.testDb.countItems()).toBe(0)
      expect(harness.bucket.calls).toEqual([])
    })

    it('rejects a file that is already linked to the project with 409', async () => {
      harness.testDb.insertFile({ id: 5, userId: OWNER })
      await ingest([fileItem({ fileId: encodePublicId(5) })])

      await expectRejection(
        ingest([fileItem({ fileId: encodePublicId(5), text: 'again' })]),
        { status: 409 },
      )

      expect(harness.testDb.countItems(PROJECT)).toBe(1)
      expect(objectKeys()).toHaveLength(1)
    })

    it('rejects the same file twice in one batch with 409', async () => {
      harness.testDb.insertFile({ id: 5, userId: OWNER })

      await expectRejection(
        ingest([
          fileItem({ fileId: encodePublicId(5) }),
          fileItem({ fileId: encodePublicId(5), text: 'twice' }),
        ]),
        { status: 409 },
      )

      expect(harness.testDb.countItems()).toBe(0)
      expect(harness.bucket.calls).toEqual([])
    })

    it('lets a file be linked to a second project', async () => {
      harness.testDb.insertFile({
        id: 5,
        userId: OWNER,
        expiresAt: FILE_EXPIRY_SECONDS,
      })
      await ingest([fileItem({ fileId: encodePublicId(5) })])

      const result = await ingest(
        [fileItem({ fileId: encodePublicId(5), text: 'second' })],
        { projectId: OTHER_PROJECT },
      )

      expect(result.items).toHaveLength(1)
      expect(harness.testDb.getFileRow(5)?.expires_at).toBeNull()
    })

    it('rejects another user file with 404 and leaves it untouched', async () => {
      harness.testDb.insertFile({
        id: 7,
        userId: STRANGER,
        expiresAt: FILE_EXPIRY_SECONDS,
      })

      await expectRejection(
        ingest([fileItem({ fileId: encodePublicId(7) })]),
        { status: 404 },
      )

      expect(harness.testDb.countItems()).toBe(0)
      expect(harness.testDb.getFileRow(7)?.expires_at)
        .toBe(FILE_EXPIRY_SECONDS)
      expect(harness.bucket.calls).toEqual([])
    })

    it('rejects a missing or malformed file id with 404', async () => {
      await expectRejection(
        ingest([fileItem({ fileId: encodePublicId(99) })]),
        { status: 404 },
      )
      await expectRejection(
        ingest([fileItem({ fileId: 'not-a-public-id' })]),
        { status: 404 },
      )
    })

    it('rejects a file that is not a PDF or an image', async () => {
      harness.testDb.insertFile({ id: 8, userId: OWNER, type: 'text/plain' })
      harness.testDb.insertFile({ id: 9, userId: OWNER, type: 'audio/mpeg' })

      await expectRejection(
        ingest([fileItem({ fileId: encodePublicId(8) })]),
        { status: 400 },
      )
      await expectRejection(
        ingest([fileItem({ fileId: encodePublicId(9) })]),
        { status: 400 },
      )

      expect(harness.testDb.countItems()).toBe(0)
    })

    it('rejects a batch that would pass the item cap with 422', async () => {
      for (
        let count = 0;
        count < KNOWLEDGE_LIMITS.maxItemsPerProject - 1;
        count++
      ) {
        harness.testDb.insertItem({ userId: OWNER, projectId: PROJECT })
      }

      await expect(
        ingest([fileItem({ title: 'A' }), fileItem({ title: 'B' })]),
      ).rejects.toMatchObject({
        status: 422,
        why: expect.stringContaining('500'),
        fix: expect.any(String),
      })

      expect(harness.bucket.calls).toEqual([])
      expect(harness.testDb.countItems(PROJECT))
        .toBe(KNOWLEDGE_LIMITS.maxItemsPerProject - 1)

      const result = await ingest([fileItem({ title: 'Last' })])

      expect(result.items).toHaveLength(1)
    })

    it('rejects a batch that would pass the project text cap with 422', async () => {
      harness.testDb.insertItem({
        userId: OWNER,
        projectId: PROJECT,
        textBytes: KNOWLEDGE_LIMITS.maxProjectTextBytes - 5,
      })

      await expect(
        ingest([fileItem({ text: '123456' })]),
      ).rejects.toMatchObject({
        status: 422,
        why: expect.stringContaining('bytes'),
        fix: expect.any(String),
      })

      expect(harness.bucket.calls).toEqual([])

      const result = await ingest([fileItem({ text: '12345' })])

      expect(result.items).toHaveLength(1)
    })

    it('counts text bytes, not characters, against the project cap', async () => {
      harness.testDb.insertItem({
        userId: OWNER,
        projectId: PROJECT,
        textBytes: KNOWLEDGE_LIMITS.maxProjectTextBytes - 5,
      })

      await expectRejection(
        ingest([fileItem({ text: 'ЄЄЄ' })]),
        { status: 422 },
      )
    })

    it('rejects an upload over the remaining quota with the upload wording', async () => {
      harness.testDb.sqlite.prepare('delete from storages').run()
      harness.testDb.insertStorage({ userId: OWNER, storage: 100 })
      harness.testDb.insertFile({ id: 5, userId: OWNER, size: 60 })

      await expect(
        ingest([fileItem({ text: 'x'.repeat(41) })]),
      ).rejects.toMatchObject({
        status: 413,
        message: 'Storage is full',
        code: 'storage_full',
        why: '60 B of 100 B used',
        fix: 'Free space on the Storage page',
        link: '/profile/storage',
      })

      expect(harness.testDb.countItems()).toBe(0)
      expect(harness.bucket.calls).toEqual([])

      const result = await ingest([fileItem({ text: 'x'.repeat(40) })])

      expect(result.items).toHaveLength(1)
    })

    it('counts existing knowledge text in the quota', async () => {
      harness.testDb.sqlite.prepare('delete from storages').run()
      harness.testDb.insertStorage({ userId: OWNER, storage: 100 })
      harness.testDb.insertItem({
        userId: OWNER,
        projectId: OTHER_PROJECT,
        textBytes: 90,
      })

      await expectRejection(
        ingest([fileItem({ text: 'x'.repeat(11) })]),
        { status: 413 },
      )
    })

    it('rolls back rows, objects and file expiry when a text write fails', async () => {
      harness.testDb.insertFile({
        id: 5,
        userId: OWNER,
        expiresAt: FILE_EXPIRY_SECONDS,
      })
      harness.bucket.failPutAt = 3

      await expectRejection(
        ingest([
          fileItem({ title: 'One', text: 'one' }),
          fileItem({ title: 'Two', text: 'two' }),
          fileItem({
            title: 'Three',
            text: 'three',
            fileId: encodePublicId(5),
          }),
        ]),
        { status: 500 },
      )

      expect(harness.testDb.countItems()).toBe(0)
      expect(objectKeys()).toEqual([])
      expect(harness.testDb.getFileRow(5)?.expires_at)
        .toBe(FILE_EXPIRY_SECONDS)
      expect(mocks.invalidateStorageCache).toHaveBeenCalled()
      expect(mocks.commitKnowledgeChange).not.toHaveBeenCalled()
    })

    it('rolls back when the first text write fails', async () => {
      harness.bucket.failPutAt = 1

      await expectRejection(ingest([fileItem()]), { status: 500 })

      expect(harness.testDb.countItems()).toBe(0)
      expect(objectKeys()).toEqual([])
    })

    it('keeps other projects untouched when rolling back', async () => {
      harness.testDb.insertItem({
        userId: OWNER,
        projectId: OTHER_PROJECT,
        title: 'Keep me',
      })
      harness.bucket.failPutAt = 2

      await expectRejection(
        ingest([fileItem({ title: 'One' }), fileItem({ title: 'Two' })]),
        { status: 500 },
      )

      expect(harness.testDb.countItems(OTHER_PROJECT)).toBe(1)
      expect(harness.testDb.countItems(PROJECT)).toBe(0)
    })

    it('maps a race-time unique violation to 409 and leaves nothing behind', async () => {
      harness.beforeBatchHooks.push(() => {
        harness.testDb.insertItem({
          userId: OWNER,
          projectId: PROJECT,
          contentHash: HASH_A,
          title: 'Won the race',
        })
      })

      await expectRejection(
        ingest([
          fileItem({ title: 'Fresh', contentHash: HASH_B, text: 'fresh' }),
          fileItem({ title: 'Racy', contentHash: HASH_A, text: 'racy' }),
        ]),
        { status: 409 },
      )

      expect(harness.testDb.countItems(PROJECT)).toBe(1)
      expect(harness.bucket.calls).toEqual([])
    })

    it('maps a race-time linked file to 409 and keeps the file expiry', async () => {
      harness.testDb.insertFile({
        id: 5,
        userId: OWNER,
        expiresAt: FILE_EXPIRY_SECONDS,
      })
      harness.beforeBatchHooks.push(() => {
        harness.testDb.insertItem({
          userId: OWNER,
          projectId: PROJECT,
          fileId: 5,
        })
      })

      await expectRejection(
        ingest([fileItem({ fileId: encodePublicId(5) })]),
        { status: 409 },
      )

      expect(harness.testDb.countItems(PROJECT)).toBe(1)
      expect(harness.testDb.getFileRow(5)?.expires_at)
        .toBe(FILE_EXPIRY_SECONDS)
    })

    it('normalizes titles and paths to NFC and keeps them out of R2 keys', async () => {
      const combiningAcute = String.fromCharCode(0x301)
      const decomposed = `cafe${combiningAcute}.md`
      const composed = 'café.md'
      const result = await ingest([
        fileItem({
          title: decomposed,
          relativePath: `docs/${decomposed}`,
          folderId: 'folder-1',
        }),
      ])

      expect(result.items[0]).toMatchObject({
        title: composed,
        relativePath: `docs/${composed}`,
        folderId: 'folder-1',
      })
      expect(objectKeys()[0]).toMatch(/^knowledge\/u1\/p10\/items\/\d+\.md$/)
    })

    it.each([
      '../secret.md',
      'docs/../secret.md',
      '/etc/passwd',
      'docs\\guide.md',
      'docs//guide.md',
      './guide.md',
      'docs/',
      `docs/${String.fromCharCode(0)}guide.md`,
      `docs/guide${String.fromCharCode(10)}.md`,
    ])('rejects the path %j with 400', async (relativePath) => {
      await expectRejection(
        ingest([fileItem({ relativePath })]),
        { status: 400 },
      )

      expect(harness.testDb.countItems()).toBe(0)
      expect(harness.bucket.calls).toEqual([])
    })
  })

  describe('assertKnowledgeRelativePath', () => {
    it('accepts a plain nested path and normalizes to NFC', () => {
      expect(assertKnowledgeRelativePath('docs/api/guide.md'))
        .toBe('docs/api/guide.md')
      expect(assertKnowledgeRelativePath(
        `cafe${String.fromCharCode(0x301)}/a.md`,
      )).toBe('caf\u00e9/a.md')
    })

    it('rejects a path over the length cap with the shared issue text', () => {
      const longPath = 'a/'.repeat(KNOWLEDGE_LIMITS.maxRelativePathChars)

      expect(() => assertKnowledgeRelativePath(longPath)).toThrowError(
        expect.objectContaining({
          status: 400,
          why: expect.stringContaining('at most'),
        }),
      )
    })

    const candidates = [
      'docs/guide.md',
      'a/b/c/d.txt',
      '../secret.md',
      'docs/../secret.md',
      '/etc/passwd',
      'docs\\guide.md',
      'docs//guide.md',
      './guide.md',
      'docs/',
      '',
      `docs/${String.fromCharCode(0)}guide.md`,
      `docs/guide${String.fromCharCode(10)}.md`,
      `docs/${String.fromCharCode(0x2028)}x.md`,
    ]

    it.each(candidates)('agrees with the zod schema on %j', (relativePath) => {
      const zodResult = knowledgeItemCreateSchema.safeParse({
        title: 'Guide',
        mediaType: 'text/markdown',
        extractor: 'text',
        extractStatus: 'ready',
        text: 'hello',
        relativePath,
      })

      if (zodResult.success) {
        expect(assertKnowledgeRelativePath(relativePath)).toBe(relativePath)

        return
      }

      expect(() => assertKnowledgeRelativePath(relativePath)).toThrowError(
        expect.objectContaining({
          status: 400,
          why: getKnowledgeRelativePathIssue(relativePath),
        }),
      )
    })

    it('rejects invisible formatting characters', () => {
      for (const code of [0x200B, 0x200D, 0x202E, 0xFEFF]) {
        expect(() => {
          return assertKnowledgeRelativePath(`a${String.fromCharCode(code)}b`)
        }).toThrowError(expect.objectContaining({ status: 400 }))
      }
    })
  })

  describe('hashKnowledgeText', () => {
    it('returns the lowercase hex SHA-256 of the UTF-8 text', async () => {
      expect(await hashKnowledgeText('abc')).toBe(
        'ba7816bf8f01cfea414140de5dae2223b00361a396177a9cb410ff61f20015ad',
      )
    })

    it('matches the client hash of the same bytes, Cyrillic included', async () => {
      const texts = ['abc', 'Привіт, світе!', 'caf\u00E9 \u2615', '']

      for (const text of texts) {
        const file = new File([text], 'note.md', { type: 'text/markdown' })

        expect(await hashKnowledgeText(text))
          .toBe(await sha256Hex(await file.arrayBuffer()))
        expect(await hashKnowledgeText(text))
          .toBe(await sha256Hex(new TextEncoder().encode(text)))
      }
    })
  })

  describe('notes', () => {
    async function createNote(
      overrides: Partial<Parameters<typeof createKnowledgeNote>[1]> = {},
      userId: number = OWNER,
    ) {
      return await createKnowledgeNote(context(userId), {
        title: 'Plan',
        body: 'Ship the thing.',
        ...overrides,
      })
    }

    async function selectRow() {
      return await harness.testDb.db.query.projectKnowledgeItems
        .findFirst({ where: { projectId: PROJECT } })
    }

    function noteRowByPublicId(publicId: string) {
      return itemRows().find((row) => {
        return encodePublicId(row.id) === publicId
      })
    }

    it('creates a note with a server-side hash and commits once', async () => {
      const note = await createNote({ description: 'Roadmap' })
      const row = noteRowByPublicId(note.id)

      expect(note).toMatchObject({
        kind: 'note',
        title: 'Plan',
        description: 'Roadmap',
        fileId: null,
        extractor: 'note',
        extractStatus: 'ready',
        textBytes: 15,
      })
      expect(row?.content_hash).toBe(await hashKnowledgeText('Ship the thing.'))
      expect(harness.bucket.objects.get(
        knowledgeItemTextKey(OWNER, PROJECT, row!.id),
      )).toBe('Ship the thing.')
      expect(mocks.commitKnowledgeChange).toHaveBeenCalledOnce()
      expect(mocks.invalidateStorageCache).toHaveBeenCalled()
    })

    it('rejects an identical note body with 409 and writes nothing', async () => {
      await createNote()
      mocks.commitKnowledgeChange.mockClear()
      harness.bucket.calls.length = 0

      await expectRejection(
        createNote({ title: 'Other title' }),
        { status: 409 },
      )

      expect(harness.testDb.countItems(PROJECT)).toBe(1)
      expect(harness.bucket.calls).toEqual([])
      expect(mocks.commitKnowledgeChange).not.toHaveBeenCalled()
    })

    it('rejects a whitespace-only body', async () => {
      await expectRejection(createNote({ body: '   \n ' }), { status: 400 })

      expect(harness.testDb.countItems()).toBe(0)
    })

    it('rolls a note back when its text write fails', async () => {
      harness.bucket.failPutAt = 1

      await expectRejection(createNote(), { status: 500 })

      expect(harness.testDb.countItems()).toBe(0)
      expect(mocks.commitKnowledgeChange).not.toHaveBeenCalled()
    })

    it('enforces the caps and quota for notes', async () => {
      harness.testDb.insertItem({
        userId: OWNER,
        projectId: PROJECT,
        textBytes: KNOWLEDGE_LIMITS.maxProjectTextBytes - 3,
      })

      await expectRejection(createNote({ body: 'abcd' }), { status: 422 })

      harness.testDb.sqlite.prepare('delete from storages').run()
      harness.testDb.insertStorage({ userId: OWNER, storage: 10 })
      harness.testDb.sqlite.prepare(
        'delete from project_knowledge_items',
      ).run()

      await expectRejection(
        createNote({ body: 'x'.repeat(11) }),
        { status: 413 },
      )
    })

    it('commits when the title changes and keeps the body object', async () => {
      const note = await createNote()

      mocks.commitKnowledgeChange.mockClear()
      harness.bucket.calls.length = 0

      const updated = await updateKnowledgeNote(
        context(),
        (await selectRow())!,
        { title: 'New title' },
      )

      expect(updated).toMatchObject({ id: note.id, title: 'New title' })
      expect(mocks.commitKnowledgeChange).toHaveBeenCalledOnce()
      expect(harness.bucket.calls).toEqual([])
    })

    it('rewrites the text and recomputes metadata when the body changes', async () => {
      await createNote()

      mocks.commitKnowledgeChange.mockClear()

      const current = (await selectRow())!
      const updated = await updateKnowledgeNote(
        context(),
        current,
        { body: 'Новий текст' },
      )
      const counts = countKnowledgeChars('Новий текст')

      expect(updated).toMatchObject({
        textBytes: new TextEncoder().encode('Новий текст').length,
        cyrillicChars: counts.cyrillicChars,
      })
      expect(itemRows()[0]?.content_hash)
        .toBe(await hashKnowledgeText('Новий текст'))
      expect([...harness.bucket.objects.values()]).toEqual(['Новий текст'])
      expect(mocks.commitKnowledgeChange).toHaveBeenCalledOnce()
    })

    it('does not commit for a description-only edit', async () => {
      await createNote()

      mocks.commitKnowledgeChange.mockClear()

      const updated = await updateKnowledgeNote(
        context(),
        (await selectRow())!,
        { description: 'Short summary' },
      )

      expect(updated.description).toBe('Short summary')
      expect(mocks.commitKnowledgeChange).not.toHaveBeenCalled()
    })

    it('does nothing when the update changes nothing', async () => {
      await createNote()

      mocks.commitKnowledgeChange.mockClear()
      harness.bucket.calls.length = 0

      await updateKnowledgeNote(
        context(),
        (await selectRow())!,
        { title: 'Plan', body: 'Ship the thing.' },
      )

      expect(mocks.commitKnowledgeChange).not.toHaveBeenCalled()
      expect(harness.bucket.calls).toEqual([])
    })

    it('rejects a body identical to another item with 409', async () => {
      await createNote({ title: 'First', body: 'First body' })
      await createNote({ title: 'Second', body: 'Second body' })

      const second = (await harness.testDb.db.query.projectKnowledgeItems
        .findFirst({ where: { title: 'Second' } }))!

      mocks.commitKnowledgeChange.mockClear()
      harness.bucket.calls.length = 0

      await expectRejection(
        updateKnowledgeNote(context(), second, { body: 'First body' }),
        { status: 409 },
      )

      expect(harness.bucket.calls).toEqual([])
      expect(mocks.commitKnowledgeChange).not.toHaveBeenCalled()
    })

    it('puts the previous row back when the new text cannot be written', async () => {
      await createNote()

      const current = (await selectRow())!
      const previous = itemRows()[0]!

      harness.bucket.failPutAt = 2

      await expectRejection(
        updateKnowledgeNote(
          context(),
          current,
          { title: 'Changed', body: 'Different body' },
        ),
        { status: 500 },
      )

      expect(itemRows()[0]).toMatchObject({
        title: previous.title,
        content_hash: previous.content_hash,
        text_bytes: previous.text_bytes,
      })
    })

    it('checks the growth against the quota on update', async () => {
      harness.testDb.sqlite.prepare('delete from storages').run()
      harness.testDb.insertStorage({ userId: OWNER, storage: 30 })
      await createNote({ body: 'x'.repeat(20) })

      await expectRejection(
        updateKnowledgeNote(
          context(),
          (await selectRow())!,
          { body: 'y'.repeat(40) },
        ),
        { status: 413 },
      )

      const updated = await updateKnowledgeNote(
        context(),
        (await selectRow())!,
        { body: 'z'.repeat(30) },
      )

      expect(updated.textBytes).toBe(30)
    })

    describe('repairing a failed note', () => {
      function failNote(error: string) {
        harness.testDb.sqlite
          .prepare(
            'update project_knowledge_items set extract_status = ?,'
            + ' extract_error = ?, latin_chars = 0',
          )
          .run('failed', error)
      }

      it('rewrites the same body, marks the note ready and commits', async () => {
        await createNote()
        failNote('text-mismatch')
        harness.bucket.objects.set(
          [...harness.bucket.objects.keys()][0]!,
          'stale half of an edit',
        )
        mocks.commitKnowledgeChange.mockClear()

        const updated = await updateKnowledgeNote(
          context(),
          (await selectRow())!,
          { body: 'Ship the thing.' },
        )

        expect(updated).toMatchObject({
          extractStatus: 'ready',
          extractError: null,
          textBytes: 15,
          latinChars: 15,
        })
        expect(itemRows()[0]).toMatchObject({
          extract_status: 'ready',
          extract_error: null,
        })
        expect([...harness.bucket.objects.values()])
          .toEqual(['Ship the thing.'])
        expect(mocks.commitKnowledgeChange).toHaveBeenCalledOnce()
      })

      it('repairs a note whose text was missing with a different body', async () => {
        await createNote()
        failNote('text-missing')
        harness.testDb.sqlite
          .prepare('update project_knowledge_items set text_bytes = 0')
          .run()

        const updated = await updateKnowledgeNote(
          context(),
          (await selectRow())!,
          { body: 'Rewritten after the loss' },
        )

        expect(updated).toMatchObject({
          extractStatus: 'ready',
          extractError: null,
          textBytes: 24,
        })
      })

      it('does nothing for a failed note when no body is sent', async () => {
        await createNote()
        failNote('text-mismatch')
        mocks.commitKnowledgeChange.mockClear()
        harness.bucket.calls.length = 0

        await updateKnowledgeNote(
          context(),
          (await selectRow())!,
          { title: 'Plan' },
        )

        expect(itemRows()[0]).toMatchObject({
          extract_status: 'failed',
          extract_error: 'text-mismatch',
        })
        expect(mocks.commitKnowledgeChange).not.toHaveBeenCalled()
        expect(harness.bucket.calls).toEqual([])
      })

      it('puts the failed state back when the text cannot be written', async () => {
        await createNote()
        failNote('text-mismatch')
        harness.bucket.failPutAt = 2

        await expectRejection(
          updateKnowledgeNote(
            context(),
            (await selectRow())!,
            { body: 'Ship the thing.' },
          ),
          { status: 500 },
        )

        expect(itemRows()[0]).toMatchObject({
          extract_status: 'failed',
          extract_error: 'text-mismatch',
        })
      })

      it('still rejects a body that duplicates another item', async () => {
        await createNote({ title: 'First', body: 'First body' })
        await createNote({ title: 'Second', body: 'Second body' })
        failNote('text-mismatch')

        const second = (await harness.testDb.db.query.projectKnowledgeItems
          .findFirst({ where: { title: 'Second' } }))!

        await expectRejection(
          updateKnowledgeNote(context(), second, { body: 'First body' }),
          { status: 409 },
        )
      })

      it('leaves a ready note with an unchanged body alone', async () => {
        await createNote()
        mocks.commitKnowledgeChange.mockClear()
        harness.bucket.calls.length = 0

        await updateKnowledgeNote(
          context(),
          (await selectRow())!,
          { body: 'Ship the thing.' },
        )

        expect(mocks.commitKnowledgeChange).not.toHaveBeenCalled()
        expect(harness.bucket.calls).toEqual([])
      })
    })

    it('refuses to update a file item as a note', async () => {
      const [created] = (await ingest([fileItem()])).items

      expect(created).toBeDefined()

      await expectRejection(
        updateKnowledgeNote(
          context(),
          (await selectRow())!,
          { title: 'Hijack' },
        ),
        { status: 404 },
      )
    })
  })

  describe('updateKnowledgeItemMetadata', () => {
    it('updates description, pinned and the native PDF flag without a commit', async () => {
      harness.testDb.insertFile({ id: 5, userId: OWNER })

      await ingest([fileItem({
        fileId: encodePublicId(5),
        mediaType: undefined,
        title: undefined,
        extractor: 'client-unpdf',
      })])

      const versionBeforePatch = harness.testDb.getProjectRow(PROJECT)
        ?.knowledge_version
      const current = (await harness.testDb.db.query.projectKnowledgeItems
        .findFirst({ where: { projectId: PROJECT } }))!
      const updated = await updateKnowledgeItemMetadata(context(), current, {
        description: '  Spec sheet  ',
        pinned: true,
        sendAsNativePdf: true,
      })

      expect(updated).toMatchObject({
        description: 'Spec sheet',
        pinned: true,
        sendAsNativePdf: true,
      })
      expect(mocks.commitKnowledgeChange).not.toHaveBeenCalled()
      expect(harness.testDb.getProjectRow(PROJECT)?.knowledge_version)
        .toBe(versionBeforePatch)
    })

    it('clears the description with an empty string or null', async () => {
      await ingest([fileItem()])

      const current = (await harness.testDb.db.query.projectKnowledgeItems
        .findFirst({ where: { projectId: PROJECT } }))!

      await updateKnowledgeItemMetadata(
        context(),
        current,
        { description: 'Something' },
      )

      const cleared = await updateKnowledgeItemMetadata(
        context(),
        current,
        { description: '' },
      )

      expect(cleared.description).toBeNull()
    })

    it('rejects the native PDF flag on an item without a PDF original', async () => {
      await ingest([fileItem()])

      const current = (await harness.testDb.db.query.projectKnowledgeItems
        .findFirst({ where: { projectId: PROJECT } }))!

      await expectRejection(
        updateKnowledgeItemMetadata(
          context(),
          current,
          { sendAsNativePdf: true },
        ),
        { status: 422 },
      )
    })

    it('does not update an item of another account', async () => {
      await ingest([fileItem()])

      const current = (await harness.testDb.db.query.projectKnowledgeItems
        .findFirst({ where: { projectId: PROJECT } }))!

      await expectRejection(
        updateKnowledgeItemMetadata(
          context(STRANGER),
          current,
          { pinned: true },
        ),
        { status: 404 },
      )
      expect(itemRows()[0]?.pinned).toBeNull()
    })
  })

  describe('updateKnowledgeMode', () => {
    it('stores the mode and clears it with null without a version bump', async () => {
      expect(await updateKnowledgeMode(context(), 'full')).toBe('full')
      expect(harness.testDb.getProjectRow(PROJECT)).toMatchObject({
        knowledge_mode: 'full',
        knowledge_version: null,
      })
      expect(await updateKnowledgeMode(context(), null)).toBeNull()
      expect(harness.testDb.getProjectRow(PROJECT)?.knowledge_mode)
        .toBeNull()
    })

    it('does not write the mode of another account project', async () => {
      await expectRejection(
        updateKnowledgeMode(context(STRANGER), 'search'),
        { status: 404 },
      )
      expect(harness.testDb.getProjectRow(PROJECT)?.knowledge_mode)
        .toBeNull()
    })
  })

  describe('removeKnowledgeItems', () => {
    async function linkedPdf(fileId: number, projectId: number = PROJECT) {
      harness.testDb.insertFile({
        id: fileId,
        userId: OWNER,
        expiresAt: FILE_EXPIRY_SECONDS,
      })

      await ingest(
        [fileItem({
          fileId: encodePublicId(fileId),
          text: `text ${fileId}`,
        })],
        { projectId },
      )
    }

    function rowFor(projectId: number, fileId: number) {
      return harness.testDb.sqlite.prepare(
        'select id from project_knowledge_items'
        + ' where project_id = ? and file_id = ?',
      ).get(projectId, fileId) as { id: number }
    }

    it('commits with the removal ids and restores the file expiry', async () => {
      await linkedPdf(5)

      const row = rowFor(PROJECT, 5)
      const result = await removeKnowledgeItems(
        context(),
        [{ itemId: row.id, fileId: 5 }],
      )

      expect(mocks.commitKnowledgeChange).toHaveBeenCalledWith(
        expect.objectContaining({ removeItemIds: [row.id] }),
      )
      expect(result).toMatchObject({ removed: 1 })
      expect(harness.testDb.countItems(PROJECT)).toBe(0)

      const restored = harness.testDb.getFileRow(5)?.expires_at

      expect(restored).not.toBeNull()
      expect(restored!).toBeGreaterThan(Date.now() / 1000)
      expect(mocks.invalidateStorageCache).toHaveBeenCalled()
    })

    it('keeps a file non-expiring while another project links it', async () => {
      await linkedPdf(5)
      await ingest(
        [fileItem({ fileId: encodePublicId(5), text: 'other' })],
        { projectId: OTHER_PROJECT },
      )

      await removeKnowledgeItems(
        context(),
        [{ itemId: rowFor(PROJECT, 5).id, fileId: 5 }],
      )

      expect(harness.testDb.getFileRow(5)?.expires_at).toBeNull()
    })

    it('gives the vip tier no expiry back', async () => {
      harness.testDb.sqlite.prepare('delete from storages').run()
      harness.testDb.insertStorage({ userId: OWNER, tier: 'vip' })
      await linkedPdf(5)

      await removeKnowledgeItems(
        context(),
        [{ itemId: rowFor(PROJECT, 5).id, fileId: 5 }],
      )

      expect(harness.testDb.getFileRow(5)?.expires_at).toBeNull()
    })

    it('still refreshes the storage figure when the commit fails', async () => {
      mocks.commitKnowledgeChange.mockRejectedValue(new Error('down'))

      await expectRejection(
        removeKnowledgeItems(context(), [{ itemId: 1, fileId: null }]),
        { status: 500 },
      )

      expect(mocks.invalidateStorageCache).toHaveBeenCalled()
    })
  })

  describe('findKnowledgeRemovalTargets', () => {
    it('scopes ids to the project and reports the rest as skipped', async () => {
      const mine = harness.testDb.insertItem({
        userId: OWNER,
        projectId: PROJECT,
        folderId: 'folder-1',
      })
      const foreignProject = harness.testDb.insertItem({
        userId: OWNER,
        projectId: OTHER_PROJECT,
        folderId: 'folder-1',
      })
      const foreignUser = harness.testDb.insertItem({
        userId: STRANGER,
        projectId: PROJECT,
      })
      const remove = [
        encodePublicId(mine),
        encodePublicId(foreignProject),
        encodePublicId(foreignUser),
        encodePublicId(9999),
        'garbage',
        encodePublicId(mine),
      ]
      const result = await findKnowledgeRemovalTargets(
        context(),
        { remove, folderId: null },
      )

      expect(result.targets).toEqual([{ itemId: mine, fileId: null }])
      expect(result.skipped).toEqual([
        encodePublicId(foreignProject),
        encodePublicId(foreignUser),
        encodePublicId(9999),
        'garbage',
      ])
    })

    it('narrows the removal to the folder when one is given', async () => {
      const inFolder = harness.testDb.insertItem({
        userId: OWNER,
        projectId: PROJECT,
        folderId: 'folder-1',
      })
      const elsewhere = harness.testDb.insertItem({
        userId: OWNER,
        projectId: PROJECT,
        folderId: 'folder-2',
      })
      const result = await findKnowledgeRemovalTargets(context(), {
        remove: [encodePublicId(inFolder), encodePublicId(elsewhere)],
        folderId: 'folder-1',
      })

      expect(result.targets.map((target) => {
        return target.itemId
      })).toEqual([inFolder])
      expect(result.skipped).toEqual([encodePublicId(elsewhere)])
    })

    it('handles more ids than one statement can bind', async () => {
      const ids: number[] = []

      for (let count = 0; count < 120; count++) {
        ids.push(harness.testDb.insertItem({
          userId: OWNER,
          projectId: PROJECT,
        }))
      }

      const result = await findKnowledgeRemovalTargets(context(), {
        remove: ids.map((id) => {
          return encodePublicId(id)
        }),
        folderId: null,
      })

      expect(result.targets).toHaveLength(120)
      expect(result.skipped).toEqual([])
    })
  })

  describe('commitKnowledgeProject', () => {
    it('maps a commit failure to a retryable 500', async () => {
      mocks.commitKnowledgeChange.mockRejectedValue(new Error('boom'))

      await expect(commitKnowledgeProject(context())).rejects.toMatchObject({
        status: 500,
        why: expect.any(String),
        fix: expect.any(String),
      })
    })
  })
  describe('guarded inserts', () => {
    function fillProjectItems(count: number, projectId: number = PROJECT) {
      for (let index = 0; index < count; index++) {
        harness.testDb.insertItem({ userId: OWNER, projectId })
      }
    }

    it('answers 422 and leaves nothing behind when the item cap fills during the batch', async () => {
      harness.testDb.insertFile({
        id: 5,
        userId: OWNER,
        expiresAt: FILE_EXPIRY_SECONDS,
      })
      harness.beforeBatchHooks.push(() => {
        fillProjectItems(KNOWLEDGE_LIMITS.maxItemsPerProject)
        harness.beforeBatchHooks.length = 0
      })

      await expect(ingest([
        fileItem({ title: 'One', fileId: encodePublicId(5) }),
      ])).rejects.toMatchObject({
        status: 422,
        why: expect.stringContaining('500'),
        fix: expect.any(String),
      })

      expect(harness.testDb.countItems(PROJECT))
        .toBe(KNOWLEDGE_LIMITS.maxItemsPerProject)
      expect(harness.bucket.calls).toEqual([])
      expect(harness.testDb.getFileRow(5)?.expires_at)
        .toBe(FILE_EXPIRY_SECONDS)
    })

    it('rolls back the rows that landed when a later statement is rejected', async () => {
      harness.testDb.insertFile({
        id: 5,
        userId: OWNER,
        expiresAt: FILE_EXPIRY_SECONDS,
      })
      harness.beforeBatchHooks.push(() => {
        fillProjectItems(KNOWLEDGE_LIMITS.maxItemsPerProject - 2)
        harness.beforeBatchHooks.length = 0
      })

      await expect(ingest([
        fileItem({ title: 'One', fileId: encodePublicId(5) }),
        fileItem({ title: 'Two', text: 'two' }),
        fileItem({ title: 'Three', text: 'three' }),
      ])).rejects.toMatchObject({ status: 422 })

      expect(harness.testDb.countItems(PROJECT))
        .toBe(KNOWLEDGE_LIMITS.maxItemsPerProject - 2)
      expect(harness.bucket.calls).toEqual([])
      expect(harness.testDb.getFileRow(5)?.expires_at)
        .toBe(FILE_EXPIRY_SECONDS)
    })

    it('answers 422 when the project text cap fills during the batch', async () => {
      harness.beforeBatchHooks.push(() => {
        harness.testDb.insertItem({
          userId: OWNER,
          projectId: PROJECT,
          textBytes: KNOWLEDGE_LIMITS.maxProjectTextBytes - 2,
        })
        harness.beforeBatchHooks.length = 0
      })

      await expect(ingest([fileItem({ text: 'abcdef' })]))
        .rejects.toMatchObject({ status: 422, fix: expect.any(String) })

      expect(harness.testDb.countItems(PROJECT)).toBe(1)
      expect(harness.bucket.calls).toEqual([])
    })

    it('answers 413 with the upload wording when the quota fills during the batch', async () => {
      harness.testDb.sqlite.prepare('delete from storages').run()
      harness.testDb.insertStorage({ userId: OWNER, storage: 100 })
      harness.beforeBatchHooks.push(() => {
        harness.testDb.insertFile({ id: 9, userId: OWNER, size: 95 })
        harness.beforeBatchHooks.length = 0
      })

      await expect(ingest([fileItem({ text: 'x'.repeat(20) })]))
        .rejects.toMatchObject({
          status: 413,
          message: 'Storage is full',
          why: '95 B of 100 B used',
          fix: 'Free space on the Storage page',
        })

      expect(harness.testDb.countItems(PROJECT)).toBe(0)
      expect(harness.bucket.calls).toEqual([])
    })

    it('counts artifact bytes in the guarded quota', async () => {
      harness.testDb.sqlite.prepare('delete from storages').run()
      harness.testDb.insertStorage({ userId: OWNER, storage: 100 })
      harness.beforeBatchHooks.push(() => {
        harness.testDb.sqlite.prepare(`
          insert into artifacts (created_at, updated_at, user_id, kind, title,
            current_version, total_bytes, created_via)
          values (0, 0, ?, 'html', 'Big', 1, 95, 'chat')
        `).run(OWNER)
        harness.beforeBatchHooks.length = 0
      })

      await expect(ingest([fileItem({ text: 'x'.repeat(20) })]))
        .rejects.toMatchObject({
          status: 413,
          message: 'Storage is full',
          why: '95 B of 100 B used',
        })

      expect(harness.testDb.countItems(PROJECT)).toBe(0)
    })

    it('counts knowledge text of other projects in the guarded quota', async () => {
      harness.testDb.sqlite.prepare('delete from storages').run()
      harness.testDb.insertStorage({ userId: OWNER, storage: 100 })
      harness.beforeBatchHooks.push(() => {
        harness.testDb.insertItem({
          userId: OWNER,
          projectId: OTHER_PROJECT,
          textBytes: 95,
        })
        harness.beforeBatchHooks.length = 0
      })

      await expect(ingest([fileItem({ text: 'x'.repeat(20) })]))
        .rejects.toMatchObject({ status: 413 })
      expect(harness.testDb.countItems(PROJECT)).toBe(0)
    })

    it('answers 404 when the project disappears during the batch', async () => {
      harness.beforeBatchHooks.push(() => {
        harness.testDb.sqlite.prepare('delete from projects where id = ?')
          .run(PROJECT)
        harness.beforeBatchHooks.length = 0
      })

      await expect(ingest([fileItem()]))
        .rejects.toMatchObject({ status: 404 })
      expect(harness.testDb.countItems(PROJECT)).toBe(0)
    })

    it('lets a zero-byte item through even when the user is over quota', async () => {
      harness.testDb.sqlite.prepare('delete from storages').run()
      harness.testDb.insertStorage({ userId: OWNER, storage: 10 })
      harness.testDb.insertFile({ id: 5, userId: OWNER, size: 500 })

      const result = await ingest([fileItem({
        extractStatus: 'no-text',
        text: '',
      })])

      expect(result.items).toHaveLength(1)
    })

    it('admits only as many parallel requests as the item cap leaves room for', async () => {
      fillProjectItems(KNOWLEDGE_LIMITS.maxItemsPerProject - 2)

      const outcomes = await Promise.allSettled([
        ingest([fileItem({ title: 'A', text: 'a' })]),
        ingest([fileItem({ title: 'B', text: 'b' })]),
        ingest([fileItem({ title: 'C', text: 'c' })]),
        ingest([fileItem({ title: 'D', text: 'd' })]),
      ])
      const accepted = outcomes.filter((outcome) => {
        return outcome.status === 'fulfilled'
      })
      const rejected = outcomes.filter((outcome) => {
        return outcome.status === 'rejected'
      })

      expect(accepted).toHaveLength(2)
      expect(rejected).toHaveLength(2)
      expect(harness.testDb.countItems(PROJECT))
        .toBe(KNOWLEDGE_LIMITS.maxItemsPerProject)

      for (const outcome of rejected) {
        expect((outcome as PromiseRejectedResult).reason)
          .toMatchObject({ status: 422 })
      }
    })

    it('admits only as many parallel requests as the user quota leaves room for', async () => {
      harness.testDb.sqlite.prepare('delete from storages').run()
      harness.testDb.insertStorage({ userId: OWNER, storage: 25 })

      const outcomes = await Promise.allSettled([
        ingest([fileItem({ title: 'A', text: 'x'.repeat(10) })]),
        ingest([fileItem({ title: 'B', text: 'y'.repeat(10) })]),
        ingest([fileItem({ title: 'C', text: 'z'.repeat(10) })]),
      ])

      expect(outcomes.filter((outcome) => {
        return outcome.status === 'fulfilled'
      })).toHaveLength(2)
      expect(harness.testDb.countItems(PROJECT)).toBe(2)

      const rejection = outcomes.find((outcome) => {
        return outcome.status === 'rejected'
      }) as PromiseRejectedResult

      expect(rejection.reason).toMatchObject({ status: 413 })
    })

    it('guards a note create against the cap filling during the insert', async () => {
      harness.beforeBatchHooks.push(() => {
        fillProjectItems(KNOWLEDGE_LIMITS.maxItemsPerProject)
        harness.beforeBatchHooks.length = 0
      })

      await expect(createKnowledgeNote(context(), {
        title: 'Plan',
        body: 'Ship it',
      })).rejects.toMatchObject({ status: 422 })

      expect(harness.bucket.calls).toEqual([])
      expect(mocks.commitKnowledgeChange).not.toHaveBeenCalled()
    })
  })

  describe('item and note validation', () => {
    it.each([
      ['NUL', 0],
      ['bell', 7],
      ['vertical tab', 11],
      ['escape', 27],
      ['unit separator', 31],
    ])('rejects item text with a %s control character', async (_name, code) => {
      await expectRejection(
        ingest([fileItem({ text: `a${String.fromCharCode(code)}b` })]),
        { status: 400 },
      )

      expect(harness.testDb.countItems()).toBe(0)
      expect(harness.bucket.calls).toEqual([])
    })

    it('keeps tab, newline, carriage return and form feed in text', async () => {
      const text = `a${String.fromCharCode(9, 10, 12, 13)}b`
      const result = await ingest([fileItem({ text })])

      expect(result.items).toHaveLength(1)
      expect([...harness.bucket.objects.values()]).toEqual([text])
    })

    it('rejects control characters in note bodies on create and update', async () => {
      const body = `a${String.fromCharCode(1)}b`

      await expectRejection(
        createKnowledgeNote(context(), { title: 'Plan', body }),
        { status: 400 },
      )

      const note = await createKnowledgeNote(context(), {
        title: 'Plan',
        body: 'fine',
      })
      const row = (await harness.testDb.db.query.projectKnowledgeItems
        .findFirst({ where: { id: note.id } }))!

      await expectRejection(updateKnowledgeNote(context(), row, { body }), {
        status: 400,
      })
      expect([...harness.bucket.objects.values()]).toEqual(['fine'])
    })

    it.each([
      'bad',
      'text/',
      '/plain',
      'text/plain; charset=utf-8',
      'text /plain',
      'text/pl ain',
      '',
      `text/${'a'.repeat(100)}`,
    ])('rejects the media type %j', async (mediaType) => {
      await expectRejection(
        ingest([fileItem({ mediaType })]),
        { status: 400 },
      )
    })

    it.each([
      'text/markdown',
      'application/vnd.openxmlformats-officedocument.wordprocessingml.document',
      'image/svg+xml',
    ])('accepts the media type %j', async (mediaType) => {
      const result = await ingest([fileItem({ mediaType })])

      expect(result.items[0]?.mediaType).toBe(mediaType)
    })

    it.each([
      'Failed: stack trace',
      'UPPER',
      'with space',
      '',
      'a'.repeat(65),
    ])('rejects the extract error %j', async (extractError) => {
      await expectRejection(
        ingest([fileItem({
          extractStatus: 'failed',
          text: '',
          extractError,
        })]),
        { status: 400 },
      )
    })

    it('stores an extract error code', async () => {
      const result = await ingest([fileItem({
        extractStatus: 'failed',
        text: '',
        extractError: 'parse-failed',
      })])

      expect(result.items[0]).toMatchObject({
        extractStatus: 'failed',
        extractError: 'parse-failed',
      })
    })

    it.each([0x200B, 0x200D, 0x202E, 0x2066, 0xFEFF])('rejects invisible character U+%s in a title, description and path', async (code) => {
      const invisible = String.fromCharCode(code)

      await expectRejection(
        ingest([fileItem({ title: `Gu${invisible}ide` })]),
        { status: 400 },
      )
      await expectRejection(
        ingest([fileItem({ relativePath: `docs/gu${invisible}ide.md` })]),
        { status: 400 },
      )
      await expectRejection(
        createKnowledgeNote(context(), {
          title: `Pl${invisible}an`,
          body: 'body',
        }),
        { status: 400 },
      )
      await expectRejection(
        createKnowledgeNote(context(), {
          title: 'Plan',
          body: 'body',
          description: `De${invisible}sc`,
        }),
        { status: 400 },
      )
      expect(harness.testDb.countItems()).toBe(0)
    })

    it('rejects invisible characters in an item description', async () => {
      await ingest([fileItem()])

      const row = (await harness.testDb.db.query.projectKnowledgeItems
        .findFirst({ where: { projectId: PROJECT } }))!

      await expectRejection(
        updateKnowledgeItemMetadata(context(), row, {
          description: `a${String.fromCharCode(0x200B)}b`,
        }),
        { status: 400 },
      )
    })

    it('strips invisible characters from a title derived from a file name', async () => {
      harness.testDb.insertFile({
        id: 5,
        userId: OWNER,
        name: `re${String.fromCharCode(0x202E)}port.pdf`,
      })

      const result = await ingest([fileItem({
        fileId: encodePublicId(5),
        title: undefined,
      })])

      expect(result.items[0]?.title).toBe('report.pdf')
    })
  })

  describe('per-user item cap', () => {
    const USER_CAP_PROJECTS = [20, 21, 22, 23]

    function fillUserItems(count: number) {
      for (let index = 0; index < count; index++) {
        harness.testDb.insertItem({
          userId: OWNER,
          projectId: USER_CAP_PROJECTS[
            Math.floor(index / KNOWLEDGE_LIMITS.maxItemsPerProject)
          ]!,
        })
      }
    }

    function noTextItem(): BatchItem {
      return fileItem({
        title: 'Scanned',
        extractStatus: 'no-text',
        extractError: 'no-text',
        text: '',
      })
    }

    it('rejects an empty-text item once the account holds the cap', async () => {
      fillUserItems(KNOWLEDGE_LIMITS.maxItemsPerUser)

      await expect(ingest([noTextItem()])).rejects.toMatchObject({
        status: 422,
        message: 'Knowledge item limit reached',
        why: expect.stringContaining(
          String(KNOWLEDGE_LIMITS.maxItemsPerUser),
        ),
        fix: expect.any(String),
      })

      expect(harness.testDb.countItems(PROJECT)).toBe(0)
      expect(harness.bucket.calls).toEqual([])
    })

    it('accepts items up to the cap and rejects the one past it', async () => {
      fillUserItems(KNOWLEDGE_LIMITS.maxItemsPerUser - 1)

      const accepted = await ingest([noTextItem()])

      expect(accepted.items).toHaveLength(1)

      await expect(ingest([noTextItem()]))
        .rejects.toMatchObject({ status: 422 })
    })

    it('counts the whole batch against the cap', async () => {
      fillUserItems(KNOWLEDGE_LIMITS.maxItemsPerUser - 1)

      await expect(ingest([
        noTextItem(),
        { ...noTextItem(), title: 'Second' },
      ])).rejects.toMatchObject({ status: 422 })

      expect(harness.testDb.countItems(PROJECT)).toBe(0)
    })

    it('guards the insert when the account fills up during the batch', async () => {
      harness.beforeBatchHooks.push(() => {
        fillUserItems(KNOWLEDGE_LIMITS.maxItemsPerUser)
        harness.beforeBatchHooks.length = 0
      })

      await expect(ingest([noTextItem()]))
        .rejects.toMatchObject({
          status: 422,
          message: 'Knowledge item limit reached',
        })

      expect(harness.testDb.countItems(PROJECT)).toBe(0)
    })

    it('rejects a note once the account holds the cap', async () => {
      fillUserItems(KNOWLEDGE_LIMITS.maxItemsPerUser)

      await expect(createKnowledgeNote(context(), {
        title: 'Plan',
        body: 'Ship it',
      })).rejects.toMatchObject({ status: 422 })

      expect(harness.bucket.calls).toEqual([])
    })

    it('leaves other accounts alone', async () => {
      fillUserItems(KNOWLEDGE_LIMITS.maxItemsPerUser)
      harness.testDb.insertProject({ id: 30, userId: STRANGER })
      harness.testDb.insertStorage({ userId: STRANGER })

      const result = await ingest([noTextItem()], {
        userId: STRANGER,
        projectId: 30,
      })

      expect(result.items).toHaveLength(1)
    })
  })

  describe('note update ordering', () => {
    async function seedNote() {
      const note = await createKnowledgeNote(context(), {
        title: 'Plan',
        body: 'Ship it',
      })
      const row = (await harness.testDb.db.query.projectKnowledgeItems
        .findFirst({ where: { id: note.id } }))!

      mocks.commitKnowledgeChange.mockClear()
      harness.bucket.calls.length = 0

      return { note, row }
    }

    function rawRow() {
      return itemRows()[0]!
    }

    it('updates the row before it writes the text', async () => {
      const { row } = await seedNote()
      const observedRows: Array<number | undefined> = []
      const originalPut = harness.bucket.put

      harness.bucket.put = async (key, value) => {
        observedRows.push(rawRow().text_bytes)

        return await originalPut(key, value)
      }

      await updateKnowledgeNote(context(), row, { body: 'A much longer body' })

      expect(observedRows).toEqual([18])
      expect(rawRow().text_bytes).toBe(18)
    })

    it('puts the row back when the text write fails', async () => {
      const { row } = await seedNote()
      const before = rawRow()

      harness.bucket.failPutAt = 1

      await expectRejection(
        updateKnowledgeNote(context(), row, { body: 'Different body' }),
        { status: 500 },
      )

      expect(rawRow()).toMatchObject({
        content_hash: before.content_hash,
        text_bytes: before.text_bytes,
        updated_at: before.updated_at,
      })
      expect(mocks.commitKnowledgeChange).not.toHaveBeenCalled()
    })

    it('writes the previous text back when the row update fails', async () => {
      const { row } = await seedNote()
      const firstKey = [...harness.bucket.objects.keys()][0]!

      harness.testDb.insertItem({
        userId: OWNER,
        projectId: PROJECT,
        contentHash: await hashKnowledgeText('Racy body'),
      })
      harness.beforeBatchHooks.length = 0

      const originalAll = harness.testDb.db.all.bind(harness.testDb.db)
      const failingDb = harness.testDb.db as unknown as {
        all: (query: unknown) => unknown
      }

      failingDb.all = () => {
        return Promise.reject(
          new Error('UNIQUE constraint failed: project_knowledge_items'),
        )
      }

      await expectRejection(
        updateKnowledgeNote(context(), row, { body: 'Racy body' }),
        { status: 409 },
      )

      failingDb.all = originalAll

      expect(harness.bucket.objects.get(firstKey)).toBe('Ship it')
      expect(mocks.commitKnowledgeChange).not.toHaveBeenCalled()
    })

    it('never throws from inside the row revert', async () => {
      const { row } = await seedNote()
      const failingDb = harness.testDb.db as unknown as {
        run: (query: unknown) => unknown
      }
      const originalRun = failingDb.run

      failingDb.run = () => {
        return Promise.reject(new Error('D1 is down'))
      }
      harness.bucket.failPutAt = 1

      await expectRejection(
        updateKnowledgeNote(context(), row, { body: 'Another body' }),
        { status: 500, message: 'Failed to save the knowledge item' },
      )

      failingDb.run = originalRun

      expect(mocks.loggerSet).toHaveBeenCalledWith(expect.objectContaining({
        attributes: expect.objectContaining({
          knowledge: expect.objectContaining({
            operation: 'note-update-revert-row',
          }),
        }),
      }))
    })

    function runBeforeGuardedUpdate(action: () => void) {
      const failingDb = harness.testDb.db as unknown as {
        all: (query: unknown) => unknown
      }
      const originalAll = failingDb.all.bind(failingDb)

      failingDb.all = (query: unknown) => {
        failingDb.all = originalAll
        action()

        return originalAll(query)
      }
    }

    it('answers 413 and never writes the text when the quota fills before the update', async () => {
      harness.testDb.sqlite.prepare('delete from storages').run()
      harness.testDb.insertStorage({ userId: OWNER, storage: 100 })

      const { row } = await seedNote()
      const key = [...harness.bucket.objects.keys()][0]!

      runBeforeGuardedUpdate(() => {
        harness.testDb.insertFile({ id: 6, userId: OWNER, size: 90 })
      })

      await expectRejection(
        updateKnowledgeNote(context(), row, { body: 'x'.repeat(20) }),
        { status: 413 },
      )

      expect(harness.bucket.calls).toEqual([])
      expect(harness.bucket.objects.get(key)).toBe('Ship it')
      expect(rawRow().text_bytes).toBe(7)
      expect(mocks.commitKnowledgeChange).not.toHaveBeenCalled()
    })

    it('answers 422 and never writes the text when the project cap fills before the update', async () => {
      const { row } = await seedNote()
      const key = [...harness.bucket.objects.keys()][0]!

      runBeforeGuardedUpdate(() => {
        harness.testDb.insertItem({
          userId: OWNER,
          projectId: PROJECT,
          textBytes: KNOWLEDGE_LIMITS.maxProjectTextBytes - 8,
        })
      })

      await expectRejection(
        updateKnowledgeNote(context(), row, { body: 'Ship it faster' }),
        { status: 422 },
      )

      expect(harness.bucket.calls).toEqual([])
      expect(harness.bucket.objects.get(key)).toBe('Ship it')
      expect(rawRow().text_bytes).toBe(7)
    })

    it('moves updatedAt at least one second past its previous value', async () => {
      const { row } = await seedNote()
      const createdAt = rawRow().updated_at as number

      await updateKnowledgeNote(context(), row, { title: 'Plan v2' })

      const afterFirst = rawRow().updated_at as number

      expect(afterFirst).toBeGreaterThan(createdAt)

      const secondRow = (await harness.testDb.db.query.projectKnowledgeItems
        .findFirst({ where: { projectId: PROJECT } }))!

      await updateKnowledgeNote(context(), secondRow, { body: 'Body v2' })

      const afterSecond = rawRow().updated_at as number

      expect(afterSecond).toBeGreaterThan(afterFirst)
    })

    it('never pins updatedAt lower than the current value', async () => {
      const { row } = await seedNote()
      const future = Math.floor(Date.now() / 1000) + 1000

      harness.testDb.sqlite.prepare(
        'update project_knowledge_items set updated_at = ?',
      ).run(future)

      const futureRow = (await harness.testDb.db.query.projectKnowledgeItems
        .findFirst({ where: { id: row.id } }))!

      await updateKnowledgeNote(context(), futureRow, { title: 'Later' })

      expect(rawRow().updated_at).toBe(future + 1)
    })

    it('moves updatedAt for a description-only edit too', async () => {
      const { row } = await seedNote()
      const before = rawRow().updated_at as number

      await updateKnowledgeNote(context(), row, { description: 'Roadmap' })

      expect(rawRow().updated_at).toBeGreaterThan(before)
      expect(mocks.commitKnowledgeChange).not.toHaveBeenCalled()
    })
  })

  describe('commitKnowledgeRequest', () => {
    it('returns the current state without a bump when nothing is pending', async () => {
      harness.testDb.sqlite.prepare(
        'update projects set knowledge_version = 3,'
        + ' knowledge_pack_version = 3 where id = ?',
      ).run(PROJECT)

      const result = await commitKnowledgeRequest(
        context(),
        { remove: [], folderId: 'folder-1' },
      )

      expect(result).toEqual({
        version: 3,
        packVersion: 3,
        removed: 0,
        skipped: [],
      })
      expect(mocks.commitKnowledgeChange).not.toHaveBeenCalled()
      expect(harness.testDb.getProjectRow(PROJECT)?.knowledge_version).toBe(3)
    })

    it('rebuilds a stale pack lazily without bumping the version', async () => {
      harness.testDb.sqlite.prepare(
        'update projects set knowledge_version = 3,'
        + ' knowledge_pack_version = 2 where id = ?',
      ).run(PROJECT)
      mocks.ensureKnowledgePackFresh.mockImplementation(async () => {
        harness.testDb.sqlite.prepare(
          'update projects set knowledge_pack_version = 3 where id = ?',
        ).run(PROJECT)
      })

      const result = await commitKnowledgeRequest(
        context(),
        { remove: [], folderId: null },
      )

      expect(mocks.ensureKnowledgePackFresh).toHaveBeenCalledOnce()
      expect(mocks.ensureKnowledgePackFresh).toHaveBeenCalledWith(
        expect.objectContaining({ ignoreBuildInterval: true }),
      )
      expect(mocks.commitKnowledgeChange).not.toHaveBeenCalled()
      expect(result).toMatchObject({ version: 3, packVersion: 3 })
    })

    it('does not bump or build when no id matches and the pack is current', async () => {
      harness.testDb.sqlite.prepare(
        'update projects set knowledge_version = 3,'
        + ' knowledge_pack_version = 3 where id = ?',
      ).run(PROJECT)

      const foreignItemId = harness.testDb.insertItem({
        userId: OWNER,
        projectId: OTHER_PROJECT,
      })
      const result = await commitKnowledgeRequest(context(), {
        remove: ['nope', encodePublicId(foreignItemId)],
        folderId: null,
      })

      expect(result).toEqual({
        version: 3,
        packVersion: 3,
        removed: 0,
        skipped: ['nope', encodePublicId(foreignItemId)],
      })
      expect(mocks.commitKnowledgeChange).not.toHaveBeenCalled()
      expect(mocks.ensureKnowledgePackFresh).not.toHaveBeenCalled()
      expect(harness.testDb.getProjectRow(PROJECT)?.knowledge_version).toBe(3)
      expect(harness.testDb.countItems(OTHER_PROJECT)).toBe(1)
    })

    it('does not bump when a commit batch holds only duplicates', async () => {
      harness.testDb.sqlite.prepare(
        'update projects set knowledge_version = 3,'
        + ' knowledge_pack_version = 3 where id = ?',
      ).run(PROJECT)

      await ingest([fileItem({ contentHash: HASH_A })])
      harness.testDb.sqlite.prepare(
        'update projects set knowledge_version = 3,'
        + ' knowledge_pack_version = 3 where id = ?',
      ).run(PROJECT)
      mocks.commitKnowledgeChange.mockClear()

      const result = await ingest(
        [fileItem({ contentHash: HASH_A })],
        { commit: true },
      )

      expect(result.skipped).toEqual([{ index: 0, reason: 'duplicate' }])
      expect(mocks.commitKnowledgeChange).not.toHaveBeenCalled()
      expect(harness.testDb.getProjectRow(PROJECT)?.knowledge_version).toBe(3)
    })

    it('commits when the project has never had a pack', async () => {
      await commitKnowledgeRequest(context(), { remove: [], folderId: null })

      expect(mocks.commitKnowledgeChange).toHaveBeenCalledOnce()
    })

    it('commits when ids are given even if the pack is current', async () => {
      harness.testDb.sqlite.prepare(
        'update projects set knowledge_version = 3,'
        + ' knowledge_pack_version = 3 where id = ?',
      ).run(PROJECT)

      const itemId = harness.testDb.insertItem({
        userId: OWNER,
        projectId: PROJECT,
      })
      const result = await commitKnowledgeRequest(context(), {
        remove: [encodePublicId(itemId), 'nope'],
        folderId: null,
      })

      expect(mocks.commitKnowledgeChange).toHaveBeenCalledOnce()
      expect(result).toMatchObject({ removed: 1, skipped: ['nope'] })
    })
  })
})
