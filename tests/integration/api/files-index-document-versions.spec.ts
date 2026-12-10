import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import { encodePublicId } from '~~/server/utils/custom-db-types'
import { DOCUMENT_MEDIA_TYPES } from '#shared/utils/documents'
import {
  assertDocumentVersionFilesFit,
  DOCUMENT_VERSION_FILES_MAX,
  expandDocumentVersionFileIds,
} from '~~/server/utils/documents/version-groups'
import { createKnowledgeTestDb } from '../../setup/helpers/knowledge-db'
import type { KnowledgeTestDb } from '../../setup/helpers/knowledge-db'

const OWNER = 1
const STRANGER = 2

interface ListedFile {
  id: string
  name: string
  size: number
  documentRevision: number | null
  documentVersionCount: number | null
  documentVersionsSize: number | null
}

interface FilesPage {
  files: ListedFile[]
  total: number
}

describe('files index API document versions (BES-562)', () => {
  let testDb: KnowledgeTestDb
  let query: Record<string, string>

  function insertVersion(input: {
    id: number
    userId?: number
    fileId: number | null
    rootId?: number | null
    revision?: number | null
    status?: 'ready' | 'failed'
  }) {
    testDb.sqlite.prepare(
      'insert into documents (id, created_at, updated_at, user_id, format,'
      + ' status, render_attempts, file_id, created_via, root_document_id,'
      + ' revision) values (?, 1, 1, ?, ?, ?, 0, ?, ?, ?, ?)',
    ).run(
      input.id,
      input.userId ?? OWNER,
      'pdf',
      input.status ?? 'ready',
      input.fileId,
      'chat',
      input.rootId ?? null,
      input.revision ?? null,
    )
  }

  async function listPage(input: Record<string, string> = {}) {
    query = { limit: '100', ...input }

    const module = await import('~~/server/api/v1/files/index.get')

    return await module.default({} as never) as FilesPage
  }

  function byName(page: FilesPage) {
    return Object.fromEntries(page.files.map((file) => {
      return [file.name, file]
    }))
  }

  beforeEach(() => {
    vi.resetModules()
    testDb = createKnowledgeTestDb()
    query = {}
    vi.stubGlobal('useDb', () => testDb.db)
    vi.stubGlobal('useUserSession', vi.fn().mockResolvedValue({
      user: { id: String(OWNER) },
    }))
    vi.stubGlobal('useUnauthorizedError', vi.fn())
    vi.stubGlobal('getQuery', () => query)

    for (const [id, name, size] of [
      [1, 'brochure.pdf', 1000],
      [2, 'brochure v2.pdf', 2000],
      [3, 'brochure v3.pdf', 4000],
      [4, 'letter.pdf', 500],
      [5, 'photo.png', 300],
    ] as const) {
      testDb.insertFile({
        id,
        userId: OWNER,
        name,
        size,
        type: id === 5 ? 'image/png' : DOCUMENT_MEDIA_TYPES.pdf,
        source: 'assistant',
        createdAt: id * 100,
      })
    }

    insertVersion({ id: 11, fileId: 1 })
    insertVersion({ id: 12, fileId: 2, rootId: 11, revision: 2 })
    insertVersion({ id: 13, fileId: 3, rootId: 11, revision: 3 })
    insertVersion({ id: 14, fileId: 4 })
  })

  afterEach(() => {
    testDb.close()
    vi.unstubAllGlobals()
  })

  it('lists one row per document: the newest version with its totals',
    async () => {
      const page = await listPage()
      const files = byName(page)

      expect(Object.keys(files).sort()).toEqual([
        'brochure v3.pdf',
        'letter.pdf',
        'photo.png',
      ])
      expect(page.total).toBe(3)
      expect(files['brochure v3.pdf']).toMatchObject({
        size: 4000,
        documentRevision: 3,
        documentVersionCount: 3,
        documentVersionsSize: 7000,
      })
      expect(files['letter.pdf']).toMatchObject({
        documentRevision: 1,
        documentVersionCount: 1,
        documentVersionsSize: 500,
      })
      expect(files['photo.png']).toMatchObject({
        documentRevision: null,
        documentVersionCount: null,
        documentVersionsSize: null,
      })
    })

  it('shows the previous version again when the newest lost its file',
    async () => {
      testDb.sqlite.prepare(
        'update documents set status = ?, file_id = null where id = 13',
      ).run('failed')
      testDb.sqlite.prepare('delete from files where id = 3').run()

      const files = byName(await listPage())

      expect(files['brochure v2.pdf']).toMatchObject({
        documentRevision: 2,
        documentVersionCount: 2,
        documentVersionsSize: 3000,
      })
      expect(files['brochure.pdf']).toBeUndefined()
    })

  it('keeps older versions in a project list that links them', async () => {
    testDb.insertItem({
      userId: OWNER,
      projectId: 10,
      kind: 'file',
      fileId: 1,
    })

    const page = await listPage({
      source: 'project',
      projectId: encodePublicId(10),
    })

    expect(page.files.map(file => file.name)).toEqual(['brochure.pdf'])
  })

  it('does not hide a file for another user\'s versions', async () => {
    testDb.insertFile({
      id: 6,
      userId: OWNER,
      name: 'mine.pdf',
      type: DOCUMENT_MEDIA_TYPES.pdf,
      source: 'assistant',
    })
    insertVersion({ id: 21, userId: OWNER, fileId: 6 })
    insertVersion({
      id: 22,
      userId: STRANGER,
      fileId: 4,
      rootId: 21,
      revision: 2,
    })

    const files = byName(await listPage())

    expect(files['mine.pdf']).toBeDefined()
  })

  describe('expandDocumentVersionFileIds', () => {
    it('adds the files of every version of the document', async () => {
      const ids = await expandDocumentVersionFileIds(
        testDb.db,
        OWNER,
        [encodePublicId(3)],
      )

      expect(ids[0]).toBe(encodePublicId(3))
      expect([...ids].sort()).toEqual([
        encodePublicId(1),
        encodePublicId(2),
        encodePublicId(3),
      ].sort())
    })

    it('leaves files that render no document alone', async () => {
      const ids = await expandDocumentVersionFileIds(
        testDb.db,
        OWNER,
        [encodePublicId(5), encodePublicId(4)],
      )

      expect(ids).toEqual([encodePublicId(5), encodePublicId(4)])
    })

    it('never adds another user\'s files', async () => {
      const ids = await expandDocumentVersionFileIds(
        testDb.db,
        STRANGER,
        [encodePublicId(3)],
      )

      expect(ids).toEqual([encodePublicId(3)])
    })

    it('returns every id and keeps the ids given first', async () => {
      const given = Array.from(
        { length: DOCUMENT_VERSION_FILES_MAX + 5 },
        (_value, index) => encodePublicId(1000 + index),
      )
      const ids = await expandDocumentVersionFileIds(testDb.db, OWNER, given)

      expect(ids).toHaveLength(DOCUMENT_VERSION_FILES_MAX + 5)
      expect(ids[0]).toBe(given[0])
    })

    it('refuses more files than one delete may remove', () => {
      const tooMany = Array.from(
        { length: DOCUMENT_VERSION_FILES_MAX + 1 },
        (_value, index) => encodePublicId(1000 + index),
      )

      expect(() => {
        assertDocumentVersionFilesFit(tooMany)
      }).toThrow('Too many files to delete at once')
      expect(() => {
        assertDocumentVersionFilesFit(tooMany.slice(1))
      }).not.toThrow()
    })
  })
})
