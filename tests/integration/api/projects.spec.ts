import type {
  MemoryExtractionTestDb,
} from '../../setup/helpers/memory-extraction-db'
import { eq } from 'drizzle-orm'
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import {
  createMemoryExtractionTestDb,
  seedChat,
  seedProject,
  seedUser,
} from '../../setup/helpers/memory-extraction-db'
import { createHistoryCursor } from '../../../server/utils/chats/history/cursor'
import * as schema from '~~/server/db/schema'
import { decodePublicId, encodePublicId } from '~~/server/utils/custom-db-types'

vi.mock('~~/server/utils/legal/consent', () => {
  return import('../../setup/mocks/legal-consent')
})

const mocks = vi.hoisted(() => ({
  loggerSet: vi.fn(),
  unlinkKnowledgeProjectFiles: vi.fn(),
  purgeProjectKnowledgeForProject: vi.fn(),
  invalidateStorageCache: vi.fn(),
  getEffectiveRetentionDays: vi.fn(),
}))

vi.mock('~~/server/utils/knowledge/linked-files', async (importOriginal) => {
  return {
    ...await importOriginal<Record<string, unknown>>(),
    unlinkKnowledgeProjectFiles: mocks.unlinkKnowledgeProjectFiles,
  }
})

vi.mock('~~/server/utils/knowledge/purge', () => ({
  purgeProjectKnowledgeForProject: mocks.purgeProjectKnowledgeForProject,
}))

vi.mock('~~/server/api/v1/storage/index.get', () => ({
  invalidateStorageCache: mocks.invalidateStorageCache,
}))

vi.mock('~~/server/utils/files/file-governance', async (importOriginal) => {
  return {
    ...await importOriginal<Record<string, unknown>>(),
    getEffectiveRetentionDays: mocks.getEffectiveRetentionDays,
  }
})

vi.mock('evlog', () => ({
  useLogger: () => ({
    set: mocks.loggerSet,
  }),
  log: {
    error: vi.fn(),
    warn: vi.fn(),
    info: vi.fn(),
    debug: vi.fn(),
  },
  createError: (input: {
    message?: string
    status?: number
    why?: string
  }) => {
    const exception = new Error(input.message || 'Error')

    Object.assign(exception, {
      status: input.status,
      why: input.why,
      message: input.message,
    })

    return exception
  },
}))

async function getProjectsHandler() {
  const module = await import('../../../server/api/v1/projects/index.get')

  return module.default
}

async function getCreateProjectHandler() {
  const module = await import('../../../server/api/v1/projects/index.put')

  return module.default
}

async function getRenameProjectHandler() {
  const module = await import('../../../server/api/v1/projects/[id]/name.patch')

  return module.default
}

async function getProjectHandler() {
  const module = await import('../../../server/api/v1/projects/[id]/index.get')

  return module.default
}

async function getUpdateProjectInstructionsHandler() {
  const module = await import(
    '../../../server/api/v1/projects/[id]/instructions.patch'
  )

  return module.default
}

async function getRefreshProjectMemoryHandler() {
  const module = await import(
    '../../../server/api/v1/projects/[id]/memory/refresh.post'
  )

  return module.default
}

async function getPinProjectHandler() {
  const module = await import('../../../server/api/v1/projects/[id]/pin.post')

  return module.default
}

async function getArchiveProjectHandler() {
  const module = await import('../../../server/api/v1/projects/[id]/archive.post')

  return module.default
}

async function getDeleteProjectHandler() {
  const module = await import('../../../server/api/v1/projects/[id]/index.delete')

  return module.default
}

async function getProjectChatsHandler() {
  const module = await import('../../../server/api/v1/projects/[id]/chats.get')

  return module.default
}

describe('projects API', () => {
  let testDb: MemoryExtractionTestDb
  let userId: number

  function request(
    params: Record<string, string> | undefined,
    body?: unknown,
    query: Record<string, string> = {},
  ): any {
    return { params, body, query }
  }

  function projectRow(id: string) {
    return testDb.db.query.projects.findFirst({ where: { id } })
  }

  beforeEach(async () => {
    vi.resetModules()
    vi.clearAllMocks()
    testDb = createMemoryExtractionTestDb()
    userId = await seedUser(testDb.db)
    vi.stubGlobal('useDb', () => testDb.db)

    vi.stubGlobal('assertNotCrossSiteRequest', vi.fn())
    vi.stubGlobal('defineEventHandler', (handler: unknown) => handler)
    vi.stubGlobal('createError', (input: {
      statusCode?: number
      statusMessage?: string
      data?: unknown
    }) => {
      const exception = new Error(input.statusMessage || 'Error')

      Object.assign(exception, input)

      return exception
    })
    vi.stubGlobal('useUnauthorizedError', () => {
      throw (globalThis as any).createError({
        statusCode: 401,
        statusMessage: 'Unauthorized',
      })
    })
    vi.stubGlobal('readValidatedBody', async (
      event: { body: unknown },
      parser: (body: unknown) => unknown,
    ) => {
      return parser(event.body)
    })
    vi.stubGlobal('getRouterParams', (
      event: { params: unknown },
    ) => {
      return event.params
    })
    vi.stubGlobal('getQuery', (event: { query: unknown }) => event.query)
    vi.stubGlobal('useUserSession', vi.fn().mockResolvedValue({
      user: { id: String(userId) },
    }))
    mocks.unlinkKnowledgeProjectFiles.mockResolvedValue(undefined)
    mocks.purgeProjectKnowledgeForProject.mockResolvedValue({
      objectsDeleted: 3,
      batches: 1,
    })
    mocks.invalidateStorageCache.mockResolvedValue(undefined)
    mocks.getEffectiveRetentionDays.mockResolvedValue(30)
  })

  afterEach(() => {
    testDb.close()
  })

  it('lists projects with search, sort, and archive filters', async () => {
    const handler = await getProjectsHandler()
    const archivedAt = new Date()
    const { db } = testDb
    const pinned = await seedProject(db, userId, {
      name: 'Alarm', archivedAt, pinnedAt: new Date(),
    })
    const second = await seedProject(db, userId, { name: 'Alpha', archivedAt })
    const first = await seedProject(db, userId, { name: 'Alaska', archivedAt })

    await seedProject(db, userId, { name: 'Almond' })
    await seedProject(db, userId, { name: 'Other', archivedAt })
    await seedProject(db, await seedUser(db), { name: 'Alibi', archivedAt })

    const query = { search: 'Al', sortBy: 'name', archived: 'true' }
    const response = await handler(request(undefined, undefined, query))

    expect(response.pinned.map((row: any) => row.id)).toEqual([pinned])
    expect(response.projects.map((row: any) => row.id)).toEqual([
      first, second,
    ])
    expect(response.nextCursor).toBeNull()
  })

  it.each(['name', 'activity'])('pages through projects by %s', async (
    sortBy,
  ) => {
    const handler = await getProjectsHandler()
    const activityAt = new Date('2026-03-11T08:00:00.000Z')
    const names = ['A', 'B', 'C', 'D', 'E']
    const seen: string[] = []
    let cursor: string | null = null

    for (const [index, name] of names.entries()) {
      await seedProject(testDb.db, userId, {
        name,
        activityAt: new Date(
          activityAt.getTime() - Math.floor(index / 2) * 60_000,
        ),
      })
    }

    do {
      const response: any = await handler(request(undefined, undefined, {
        sortBy, limit: '2', ...(cursor ? { cursor } : {}),
      }))

      seen.push(...response.projects.map((row: any) => row.name))
      cursor = response.nextCursor
    } while (cursor)

    expect([...seen].sort()).toEqual(names)
  })

  it.each([
    ['ножі', 'Ножі'],
    ['ПОЛЬЩІ', 'Справи в польщі'],
    ['н', 'Ножі'],
  ])('matches Cyrillic project search %s in any letter case', async (
    search,
    name,
  ) => {
    const handler = await getProjectsHandler()

    await seedProject(testDb.db, userId, { name })
    await seedProject(testDb.db, userId, { name: 'Alpha' })

    const response = await handler(request(undefined, undefined, { search }))

    expect(response.projects.map((row: any) => row.name)).toEqual([name])
  })

  it('creates, renames, pins, and archives projects', async () => {
    const createHandler = await getCreateProjectHandler()
    const renameHandler = await getRenameProjectHandler()
    const pinHandler = await getPinProjectHandler()
    const archiveHandler = await getArchiveProjectHandler()
    const { id } = await createHandler(request(undefined, { name: 'Inbox' }))

    expect(await renameHandler(request({ id }, { name: 'Inbox renamed' })))
      .toEqual({ name: 'Inbox renamed' })
    expect((await pinHandler(request({ id }))).pinnedAt).toBeInstanceOf(Date)
    expect((await archiveHandler(request({ id }))).archivedAt)
      .toBeInstanceOf(Date)
    expect(await projectRow(id)).toMatchObject({
      name: 'Inbox renamed',
      pinnedAt: expect.any(Date),
      archivedAt: expect.any(Date),
    })
  })

  it.each([
    {
      field: 'pinned',
      column: 'pinnedAt',
      getHandler: getPinProjectHandler,
    },
    {
      field: 'archived',
      column: 'archivedAt',
      getHandler: getArchiveProjectHandler,
    },
  ] as const)('sets $field to the state the client asks for', async ({
    field,
    column,
    getHandler,
  }) => {
    const handler = await getHandler()
    const storedAt = new Date('2026-03-10T10:00:00.000Z')
    const id = await seedProject(testDb.db, userId, { [column]: storedAt })
    const stored = async () => (await projectRow(id))![column]
    const send = (body?: Record<string, unknown>) => {
      return handler(request({ id }, body))
    }

    expect(await send({ [field]: true })).toEqual({ [column]: storedAt })
    expect(await stored()).toEqual(storedAt)

    expect(await send({ [field]: false })).toEqual({ [column]: null })
    expect(await send({ [field]: false })).toEqual({ [column]: null })
    expect(await stored()).toBeNull()

    await send()
    expect(await stored()).toBeInstanceOf(Date)

    await send({})
    expect(await stored()).toBeNull()

    await expect(send({ [field]: 'yes' }))
      .rejects.toMatchObject({ status: 400 })
  })

  it.each([
    ['a right-to-left override', 'Invoice\u202Efdp.txt'],
    ['a zero-width space', 'Pro\u200Bject'],
    ['a bell control character', 'Pro\u0007ject'],
  ])('refuses to create or rename a project with %s', async (_label, name) => {
    const createHandler = await getCreateProjectHandler()
    const renameHandler = await getRenameProjectHandler()
    const insert = vi.fn()
    const update = vi.fn()

    vi.stubGlobal('useDb', () => ({ insert, update, query: {} }))

    await expect(createHandler({ body: { name } } as any))
      .rejects.toMatchObject({ status: 400 })
    await expect(renameHandler({
      params: { id: 'project-1' },
      body: { name },
    } as any)).rejects.toMatchObject({ status: 400 })

    expect(insert).not.toHaveBeenCalled()
    expect(update).not.toHaveBeenCalled()
  })

  it('names the invisible formatting characters when refusing', async () => {
    const createHandler = await getCreateProjectHandler()

    await expect(createHandler({ body: { name: 'Pro\u200Bject' } } as any))
      .rejects.toMatchObject({
        message: 'Project name contains invisible formatting characters',
      })
  })

  it('accepts a Cyrillic project name with an emoji', async () => {
    const createHandler = await getCreateProjectHandler()
    const renameHandler = await getRenameProjectHandler()
    const name = 'Бесідка 🚀'
    const project = await createHandler(request(undefined, { name }))

    expect(project.name).toBe(name)
    await expect(renameHandler(request({ id: project.id }, { name })))
      .resolves.toEqual({ name })
  })

  it('returns a project with instructions and updates them', async () => {
    const getHandler = await getProjectHandler()
    const updateInstructionsHandler
      = await getUpdateProjectInstructionsHandler()
    const id = await seedProject(testDb.db, userId, {
      instructions: 'Stay focused on roadmap tasks',
    })

    expect(await getHandler(request({ id }))).toMatchObject({
      id,
      role: 'owner',
      audience: null,
      instructions: 'Stay focused on roadmap tasks',
      instructionsVersion: 0,
    })
    expect(await updateInstructionsHandler(
      request({ id }, { instructions: 'Keep answers concise' }),
    )).toEqual({
      instructions: 'Keep answers concise',
      instructionsVersion: 1,
      instructionsUpdatedAt: expect.any(Date),
    })
    expect(await projectRow(id)).toMatchObject({
      instructions: 'Keep answers concise',
      instructionsUpdatedBy: userId,
    })
  })

  it('hides a project of somebody else', async () => {
    const getHandler = await getProjectHandler()
    const id = await seedProject(testDb.db, await seedUser(testDb.db))

    await expect(getHandler(request({ id })))
      .rejects.toMatchObject({ status: 404 })
  })

  it.each([
    ['without a live lease', null, 'stale'],
    ['with a live lease', '1', 'refreshing'],
  ])('reports a refreshing project %s as %s', async (
    _label,
    leaseValue,
    expectedStatus,
  ) => {
    const getHandler = await getProjectHandler()
    const id = await seedProject(testDb.db, userId, {
      memoryStatus: 'refreshing',
    })
    const kv = { get: vi.fn(async () => leaseValue) }

    vi.stubGlobal('useKV', () => kv)

    const response = await getHandler(request({ id }))

    expect(kv.get)
      .toHaveBeenCalledWith(`project-memory-refreshing:${id}:${userId}`)
    expect(response.memoryStatus).toBe(expectedStatus)
  })

  it('does not read the lease for a project that is not refreshing', async () => {
    const getHandler = await getProjectHandler()
    const id = await seedProject(testDb.db, userId, { memoryStatus: 'ready' })
    const kv = { get: vi.fn(async () => null) }

    vi.stubGlobal('useKV', () => kv)

    const response = await getHandler(request({ id }))

    expect(kv.get).not.toHaveBeenCalled()
    expect(response.memoryStatus).toBe('ready')
  })

  it('refreshes project memory through the refresh endpoint', async () => {
    const refreshProjectMemoryFromChats = vi.fn(async () => ({
      projectId: 'project-1',
      memoryStatus: 'ready',
      memoryUpdatedAt: '2026-03-13T09:00:00.000Z',
      memoryDirtyAt: null,
      memoryProvider: 'google',
      memoryModel: 'gemini-2.5-flash-lite',
      memoryError: null,
      usesEntries: true,
      legacyMemory: null,
      total: 0,
      groups: [],
    }))

    vi.doMock('../../../server/utils/projects/memory-refresh', () => ({
      refreshProjectMemoryFromChats,
    }))

    const handler = await getRefreshProjectMemoryHandler()
    const response = await handler({
      params: { id: 'project-1' },
    } as any)

    expect(refreshProjectMemoryFromChats).toHaveBeenCalledWith({
      projectId: 'project-1',
      userId,
      logger: expect.objectContaining({ set: expect.any(Function) }),
    })
    expect(response).toMatchObject({
      memoryStatus: 'ready',
      memoryProvider: 'google',
      memoryModel: 'gemini-2.5-flash-lite',
    })
  })

  describe('delete project', () => {
    let id: string
    let internalId: number

    async function remove(projectId = id) {
      const handler = await getDeleteProjectHandler()

      return await handler(request({ id: projectId }))
    }

    beforeEach(async () => {
      id = await seedProject(testDb.db, userId)
      internalId = decodePublicId(id)
    })

    it('deletes projects without deleting chats', async () => {
      const chat = await seedChat(testDb.db, userId, { projectId: id })

      expect(await remove()).toEqual({ success: true })
      expect(await projectRow(id)).toBeUndefined()

      const [row] = await testDb.db.select().from(schema.chats)
        .where(eq(schema.chats.id, chat.id))

      expect(row!.projectId).toBeNull()
      expect(row!.activityAt.getTime()).toBeGreaterThan(Date.now() - 60_000)
    })

    it('unlinks originals before the delete and purges R2 after it', async () => {
      const isThere = async () => Boolean(await projectRow(id))
      const steps: [string, boolean][] = []

      mocks.unlinkKnowledgeProjectFiles.mockImplementation(async () => {
        steps.push(['unlink', await isThere()])
      })
      mocks.purgeProjectKnowledgeForProject.mockImplementation(async () => {
        steps.push(['purge', await isThere()])

        return { objectsDeleted: 0, batches: 0 }
      })
      mocks.invalidateStorageCache.mockImplementation(async () => {
        steps.push(['invalidate-storage', await isThere()])
      })

      await remove()

      expect(steps).toEqual([
        ['unlink', true],
        ['purge', false],
        ['invalidate-storage', false],
      ])
      expect(mocks.unlinkKnowledgeProjectFiles).toHaveBeenCalledWith({
        userId,
        projectId: internalId,
        retentionDays: 30,
      })
      expect(mocks.purgeProjectKnowledgeForProject)
        .toHaveBeenCalledWith(userId, internalId)
      expect(mocks.invalidateStorageCache).toHaveBeenCalledWith(
        userId,
        expect.anything(),
      )
    })

    it('passes a null retention through for a vip tier', async () => {
      mocks.getEffectiveRetentionDays.mockResolvedValue(null)

      await remove()

      expect(mocks.unlinkKnowledgeProjectFiles).toHaveBeenCalledWith(
        expect.objectContaining({ retentionDays: null }),
      )
    })

    it('still succeeds when the R2 purge fails and leaves it to the sweeper', async () => {
      mocks.purgeProjectKnowledgeForProject.mockRejectedValue(
        new Error('R2 unavailable'),
      )

      expect(await remove()).toEqual({ success: true })
      expect(await projectRow(id)).toBeUndefined()
      expect(mocks.invalidateStorageCache).toHaveBeenCalled()
      expect(mocks.loggerSet).toHaveBeenCalledWith(expect.objectContaining({
        attributes: {
          knowledgePurge: expect.objectContaining({ failed: true }),
        },
      }))
    })

    it('keeps the project when restoring the file expiry fails', async () => {
      mocks.unlinkKnowledgeProjectFiles.mockRejectedValue(
        new Error('D1 unavailable'),
      )

      await expect(remove()).rejects.toThrow('D1 unavailable')

      expect(await projectRow(id)).toBeDefined()
      expect(mocks.purgeProjectKnowledgeForProject).not.toHaveBeenCalled()
    })

    it.each([
      ['a missing project', () => encodePublicId(internalId + 100)],
      ['an id that does not decode', () => 'not-a-public-id!'],
    ])('answers 404 for %s before touching anything', async (_label, idOf) => {
      await expect(remove(idOf())).rejects.toMatchObject({ status: 404 })

      expect(await projectRow(id)).toBeDefined()
      expect(mocks.unlinkKnowledgeProjectFiles).not.toHaveBeenCalled()
      expect(mocks.purgeProjectKnowledgeForProject).not.toHaveBeenCalled()
    })
  })

  it('returns project chats with pinned rows and a next cursor', async () => {
    const handler = await getProjectChatsHandler()
    const id = await seedProject(testDb.db, userId, { name: 'Inbox' })
    const values = { projectId: id }
    const pinned = await seedChat(testDb.db, userId, {
      ...values, pinnedAt: new Date('2026-03-11T08:00:00.000Z'),
    })
    const first = await seedChat(testDb.db, userId, {
      ...values, activityAt: new Date('2026-03-11T10:00:00.000Z'),
    })
    const secondActivityAt = new Date('2026-03-10T10:00:00.000Z')
    const second = await seedChat(testDb.db, userId, {
      ...values, activityAt: secondActivityAt,
    })

    await seedChat(testDb.db, userId)

    const response = await handler(request({ id }, undefined, { limit: '2' }))

    expect(response.project).toMatchObject({ id, name: 'Inbox' })
    expect(response.pinned.map((chat: any) => chat.id)).toEqual([pinned.id])
    expect(response.chats.map((chat: any) => chat.id))
      .toEqual([first.id, second.id])
    expect(response.chats[0]).toMatchObject({
      projectId: id, projectName: 'Inbox',
    })
    expect(response.nextCursor).toBe(createHistoryCursor({
      id: second.id, activityAt: secondActivityAt,
    }))
  })

  it('falls back to the default limit when the project chat limit is invalid', async () => {
    const handler = await getProjectChatsHandler()
    const id = await seedProject(testDb.db, userId)

    for (let index = 0; index < 31; index += 1) {
      await seedChat(testDb.db, userId, { projectId: id })
    }

    const response = await handler(request({ id }, undefined, { limit: 'foo' }))

    expect(response.chats).toHaveLength(30)
  })
})
