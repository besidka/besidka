import { beforeEach, describe, expect, it, vi } from 'vitest'
import Database from 'better-sqlite3'
import { drizzle } from 'drizzle-orm/better-sqlite3'
import {
  createHistoryChat,
} from '../../setup/helpers/history-fixtures'
import { createHistoryCursor } from '../../../server/utils/chats/history/cursor'
import { MAX_SEARCH_RESULTS } from '../../../server/utils/chats/history/search'
import { createSearchCursor } from '../../../server/utils/chats/history/search-cursor'

const mocks = vi.hoisted(() => ({
  loggerSet: vi.fn(),
  refreshProjectActivityAt: vi.fn(async () => undefined),
  touchProjectActivity: vi.fn(),
  markProjectsMemoryStale: vi.fn(async () => undefined),
  detachArtifactsFromChats: vi.fn(async (_input: unknown) => 0),
  cancelResearchRuns: vi.fn(async (..._args: unknown[]) => 0),
  detachChatsFromMemory: vi.fn(async (_input: unknown) => ({
    deleted: 0,
    detached: 0,
  })),
  removeChatsFromSearchIndex: vi.fn(async (_input: unknown) => undefined),
  refreshProjectMemoryFromChats: vi.fn(async () => ({
    memoryStatus: 'ready',
  })),
  cleanupFilesOrphanedByChatDeletion: vi.fn(async (..._args: unknown[]) => ({
    candidateCount: 0,
    stillReferencedCount: 0,
    deletedCount: 0,
    failedCount: 0,
  })),
  cleanupDocumentsForDeletedChats: vi.fn(async (..._args: unknown[]) => ({})),
  cleanupSkillsForDeletedChats: vi.fn(async (..._args: unknown[]) => ({})),
  cleanupConnectorsForDeletedChats: vi.fn(
    async (..._args: unknown[]) => ({}),
  ),
  deleteAutoWebSearchFeedbackForChats: vi.fn(async () => {}),
  deleteVoiceCallsForChats: vi.fn(async (..._args: unknown[]) => {}),
  cleanupToolApprovalsForDeletedChats: vi.fn(
    async (..._args: unknown[]) => ({}),
  ),
}))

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

vi.mock('~~/server/utils/features/context', () => ({
  evaluateFeatureForEvent: vi.fn(async () => ({ active: false })),
}))

vi.mock('~~/server/utils/projects/activity', () => ({
  refreshProjectActivityAt: mocks.refreshProjectActivityAt,
  touchProjectActivity: mocks.touchProjectActivity,
}))

vi.mock('~~/server/utils/memory/chat-deletion', () => ({
  detachChatsFromMemory: mocks.detachChatsFromMemory,
}))

vi.mock('~~/server/utils/artifacts/store', () => ({
  detachArtifactsFromChats: mocks.detachArtifactsFromChats,
}))

vi.mock('~~/server/utils/documents/cleanup', () => ({
  cleanupDocumentsForDeletedChats: mocks.cleanupDocumentsForDeletedChats,
}))

vi.mock('~~/server/utils/skills/cleanup', () => ({
  cleanupSkillsForDeletedChats: mocks.cleanupSkillsForDeletedChats,
}))

vi.mock('~~/server/utils/connectors/cleanup', () => ({
  cleanupConnectorsForDeletedChats: mocks.cleanupConnectorsForDeletedChats,
}))

vi.mock('~~/server/utils/chats/auto-web-search-feedback', () => ({
  deleteAutoWebSearchFeedbackForChats:
    mocks.deleteAutoWebSearchFeedbackForChats,
}))

vi.mock('~~/server/utils/research/cancel', () => ({
  cancelResearchRuns: mocks.cancelResearchRuns,
}))

vi.mock('~~/server/utils/voice-chat/calls', () => ({
  deleteVoiceCallsForChats: mocks.deleteVoiceCallsForChats,
}))

vi.mock('~~/server/utils/tool-approval/cleanup', () => ({
  cleanupToolApprovalsForDeletedChats:
    mocks.cleanupToolApprovalsForDeletedChats,
}))

vi.mock('~~/server/utils/search/index-writer', () => ({
  removeChatsFromSearchIndex: mocks.removeChatsFromSearchIndex,
}))

vi.mock('~~/server/utils/files/chat-deletion-cleanup', async (
  importOriginal,
) => {
  const original = await importOriginal<
    typeof import('~~/server/utils/files/chat-deletion-cleanup')
  >()

  return {
    ...original,
    cleanupFilesOrphanedByChatDeletion:
      mocks.cleanupFilesOrphanedByChatDeletion,
  }
})

vi.mock('~~/server/utils/files/connector-images', async (
  importOriginal,
) => {
  const original = await importOriginal<
    typeof import('~~/server/utils/files/connector-images')
  >()

  return {
    ...original,
    findChatsConnectorImageFiles: async () => [],
  }
})

vi.mock('~~/server/utils/projects/memory', () => ({
  markProjectsMemoryStale: mocks.markProjectsMemoryStale,
}))

vi.mock('~~/server/utils/projects/memory-state', () => ({
  findProjectMemoryState: vi.fn(async () => ({
    id: 'project-1',
    organizationId: null,
    memoryAutoUpdate: null,
  })),
}))

vi.mock('~~/server/utils/projects/memory-refresh', () => ({
  refreshProjectMemoryFromChats: mocks.refreshProjectMemoryFromChats,
}))

async function getHistoryHandler() {
  const module = await import('../../../server/api/v1/chats/history/index.get')

  return module.default
}

async function getRenameHandler() {
  const module = await import(
    '../../../server/api/v1/chats/[slug]/rename.patch'
  )

  return module.default
}

async function getDeleteHandler() {
  const module = await import(
    '../../../server/api/v1/chats/[slug]/index.delete'
  )

  return module.default
}

async function getPinHandler() {
  const module = await import('../../../server/api/v1/chats/history/pin.post')

  return module.default
}

async function getBulkDeleteHandler() {
  const module = await import(
    '../../../server/api/v1/chats/history/delete/bulk.post'
  )

  return module.default
}

async function getProjectMoveHandler() {
  const module = await import(
    '../../../server/api/v1/chats/[slug]/project.patch'
  )

  return module.default
}

async function getBulkProjectMoveHandler() {
  const module = await import(
    '../../../server/api/v1/chats/history/project/bulk.post'
  )

  return module.default
}

const sqlDialect = drizzle(new Database(':memory:')).dialect

function createSelectChain<T>(result?: T) {
  const chain = {
    from: vi.fn(() => chain),
    leftJoin: vi.fn(() => chain),
    innerJoin: vi.fn(() => chain),
    where: vi.fn(() => chain),
    orderBy: vi.fn(() => chain),
    limit: vi.fn(() => {
      if (result !== undefined) {
        return Promise.resolve(result)
      }

      return chain
    }),
  }

  return chain
}

function withDateFields<T extends {
  activityAt: string
  createdAt: string
  pinnedAt: string | null
}>(chat: T) {
  return {
    ...chat,
    activityAt: new Date(chat.activityAt),
    createdAt: new Date(chat.createdAt),
    pinnedAt: chat.pinnedAt ? new Date(chat.pinnedAt) : null,
  }
}

describe('chat history API', () => {
  beforeEach(() => {
    vi.resetModules()
    vi.clearAllMocks()
    mocks.refreshProjectActivityAt.mockResolvedValue(undefined)
    mocks.refreshProjectMemoryFromChats.mockResolvedValue({
      memoryStatus: 'ready',
    })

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
    vi.stubGlobal('useUserSession', vi.fn().mockResolvedValue({
      user: { id: '1' },
    }))
  })

  it('caps pinned title matches and paginates title matches by offset', async () => {
    const handler = await getHistoryHandler()
    const pinnedMatch = withDateFields(createHistoryChat({
      id: 'chat-pinned',
      title: 'Roadmap pinned',
      pinnedAt: '2026-03-11T09:00:00.000Z',
    }))
    const firstMatch = withDateFields(createHistoryChat({
      id: 'chat-first',
      title: 'Roadmap beta',
      activityAt: '2026-03-10T11:00:00.000Z',
    }))
    const secondMatch = withDateFields(createHistoryChat({
      id: 'chat-second',
      title: 'Roadmap gamma',
      activityAt: '2026-03-09T11:00:00.000Z',
    }))
    const pinnedSelectChain = createSelectChain()
    const titleSelectChain = createSelectChain()
    const db = {
      select: vi.fn()
        .mockReturnValueOnce(titleSelectChain)
        .mockReturnValueOnce(pinnedSelectChain),
      batch: vi.fn(async () => {
        return [[pinnedMatch], [firstMatch, secondMatch]]
      }),
    }

    vi.stubGlobal('useDb', () => db)
    vi.stubGlobal('getQuery', (event: { query: unknown }) => event.query)

    const response = await handler({
      query: {
        search: 'map', limit: '1', searchIn: 'title',
      },
    } as never)

    expect(response.pinned.map((chat: { id: string }) => chat.id)).toEqual([
      'chat-pinned',
    ])
    expect(response.pinned[0].matchedIn).toBe('title')
    expect(response.chats.map((chat: { id: string }) => chat.id)).toEqual([
      'chat-first',
    ])
    expect(response.chats[0].matchedIn).toBe('title')
    expect(response.nextCursor).toBe(createSearchCursor(1))
    expect(pinnedSelectChain.limit).toHaveBeenCalledWith(50)
    expect(titleSelectChain.limit).toHaveBeenCalledWith(MAX_SEARCH_RESULTS)
    expect(db.batch).toHaveBeenCalledOnce()

    db.select
      .mockReturnValueOnce(createSelectChain())
      .mockReturnValueOnce(createSelectChain())
    const nextPageResponse = await handler({
      query: {
        search: 'map',
        limit: '1',
        searchIn: 'title',
        cursor: createSearchCursor(1),
      },
    } as never)

    expect(nextPageResponse.pinned).toEqual([])
    expect(
      nextPageResponse.chats.map((chat: { id: string }) => chat.id),
    ).toEqual(['chat-second'])
    expect(nextPageResponse.nextCursor).toBeNull()
    expect(db.batch).toHaveBeenCalledTimes(2)
  })

  it('matches Cyrillic title search in any letter case', async () => {
    const handler = await getHistoryHandler()
    const match = withDateFields(createHistoryChat({
      id: 'chat-cyrillic',
      title: 'Вибір автівки в Польщі',
    }))
    const titleSelectChain = createSelectChain()
    const db = {
      select: vi.fn()
        .mockReturnValueOnce(titleSelectChain)
        .mockReturnValueOnce(createSelectChain()),
      batch: vi.fn(async () => [[], [match]]),
    }

    vi.stubGlobal('useDb', () => db)
    vi.stubGlobal('getQuery', (event: { query: unknown }) => event.query)

    const response = await handler({
      query: { search: 'вибір', searchIn: 'title' },
    } as never)
    const [condition] = titleSelectChain.where.mock.calls[0] as [never]

    expect(response.chats.map((chat: { id: string }) => chat.id)).toEqual([
      'chat-cyrillic',
    ])
    expect(sqlDialect.sqlToQuery(condition).params).toEqual(
      expect.arrayContaining(['%вибір%', '%ВИБІР%', '%Вибір%']),
    )
  })

  it('falls back to the default limit when the history limit is invalid', async () => {
    const handler = await getHistoryHandler()
    const match = withDateFields(createHistoryChat({
      id: 'chat-1',
      title: 'Roadmap alpha',
    }))
    const searchSelectChain = createSelectChain([match])
    const db = {
      select: vi.fn()
        .mockReturnValueOnce(searchSelectChain)
        .mockReturnValueOnce(createSelectChain()),
      batch: vi.fn(async () => {
        return [[], [match]]
      }),
    }

    vi.stubGlobal('useDb', () => db)
    vi.stubGlobal('getQuery', (event: { query: unknown }) => event.query)

    const response = await handler({
      query: { search: 'map', limit: 'foo', searchIn: 'title' },
    } as never)

    expect(
      response.chats.map((chat: { id: string }) => chat.id),
    ).toEqual(['chat-1'])
    expect(response.nextCursor).toBeNull()
    expect(searchSelectChain.limit).toHaveBeenCalledWith(MAX_SEARCH_RESULTS)
  })

  it('skips pinned chats on cursor-based history pages', async () => {
    const handler = await getHistoryHandler()
    const pinnedChat = withDateFields(createHistoryChat({
      id: 'chat-pinned',
      pinnedAt: '2026-03-11T08:00:00.000Z',
    }))
    const firstChat = withDateFields(createHistoryChat({
      id: 'chat-1',
      activityAt: '2026-03-11T10:00:00.000Z',
    }))
    const secondChat = withDateFields(createHistoryChat({
      id: 'chat-2',
      activityAt: '2026-03-10T10:00:00.000Z',
    }))
    const paginatedChatsSelectChain = createSelectChain([firstChat, secondChat])
    const db = {
      select: vi.fn()
        .mockReturnValueOnce(createSelectChain())
        .mockReturnValueOnce(paginatedChatsSelectChain),
      batch: vi.fn(async () => {
        return [[pinnedChat], [firstChat, secondChat]]
      }),
    }

    vi.stubGlobal('useDb', () => db)
    vi.stubGlobal('getQuery', (event: { query: unknown }) => event.query)

    const response = await handler({
      query: {
        limit: '2',
        cursor: createHistoryCursor({
          activityAt: new Date('2026-03-09T00:00:00.000Z'),
          id: 'chat-cursor',
        }),
      },
    } as never)

    expect(response.pinned).toEqual([])
    expect(response.chats).toEqual([firstChat, secondChat])
    expect(response.nextCursor).toBe(createHistoryCursor(secondChat))
    expect(db.batch).not.toHaveBeenCalled()
    expect(paginatedChatsSelectChain.limit).toHaveBeenCalledWith(2)
  })

  it('renames chats and refreshes activity timestamps', async () => {
    const handler = await getRenameHandler()
    const updateWhere = vi.fn(async () => undefined)
    const updateSet = vi.fn(() => ({
      where: updateWhere,
    }))
    const db = {
      query: {
        chats: {
          findFirst: vi.fn(async () => ({
            id: 'chat-1',
            projectId: 'project-1',
          })),
        },
      },
      update: vi.fn(() => ({
        set: updateSet,
      })),
    }

    vi.stubGlobal('useDb', () => db)

    const response = await handler({
      params: { slug: '01ARZ3NDEKTSV4RRFFQ69G5FAV' },
      body: { title: 'Renamed chat' },
    } as any)

    expect(response).toEqual({ title: 'Renamed chat' })
    expect(updateSet).toHaveBeenCalledWith(expect.objectContaining({
      title: 'Renamed chat',
      activityAt: expect.any(Date),
    }))
    expect(updateWhere).toHaveBeenCalled()
    expect(mocks.refreshProjectActivityAt).toHaveBeenCalledWith(
      ['project-1'],
      1,
      db,
    )
  })

  it('deletes chats through single and bulk endpoints', async () => {
    const singleDeleteHandler = await getDeleteHandler()
    const bulkDeleteHandler = await getBulkDeleteHandler()
    const deleteWhere = vi.fn(async () => undefined)
    const db = {
      query: {
        chats: {
          findFirst: vi.fn(async () => ({
            id: 'chat-1',
            projectId: 'project-source',
          })),
          findMany: vi.fn(async () => ([
            { id: 'chat-1', projectId: 'project-source' },
            { id: 'chat-2', projectId: null },
            { id: 'chat-3', projectId: 'project-other' },
          ])),
        },
      },
      select: vi.fn(() => ({
        from: vi.fn(() => ({
          innerJoin: vi.fn(() => ({
            where: vi.fn(async () => []),
          })),
        })),
      })),
      delete: vi.fn(() => ({
        where: deleteWhere,
      })),
    }

    vi.stubGlobal('useDb', () => db)

    const singleResponse = await singleDeleteHandler({
      params: { slug: '01ARZ3NDEKTSV4RRFFQ69G5FAV' },
    } as any)
    const bulkResponse = await bulkDeleteHandler({
      body: { chatIds: ['chat-1', 'chat-2'] },
    } as any)

    expect(singleResponse).toEqual({ success: true })
    expect(bulkResponse).toEqual({ success: true })
    expect(deleteWhere).toHaveBeenCalledTimes(2)
    expect(mocks.refreshProjectActivityAt).toHaveBeenNthCalledWith(
      1,
      ['project-source'],
      1,
      db,
    )
    expect(mocks.markProjectsMemoryStale).toHaveBeenNthCalledWith(
      1,
      ['project-source'],
      1,
      db,
    )
    expect(mocks.refreshProjectActivityAt).toHaveBeenNthCalledWith(
      2,
      ['project-source', null, 'project-other'],
      1,
      db,
    )
    expect(mocks.markProjectsMemoryStale).toHaveBeenNthCalledWith(
      2,
      ['project-source', null, 'project-other'],
      1,
      db,
    )
  })

  describe('memory cascade on chat deletion', () => {
    function createDeleteDb(
      callOrder: string[],
      ownedChats: unknown[],
      originFiles: unknown[] = [],
    ) {
      return {
        query: {
          chats: {
            findFirst: vi.fn(async () => ({
              id: 'chat-1',
              projectId: 'project-source',
            })),
            findMany: vi.fn(async () => ownedChats),
          },
        },
        select: vi.fn(() => ({
          from: vi.fn(() => ({
            innerJoin: vi.fn(() => ({
              where: vi.fn(async () => originFiles),
            })),
          })),
        })),
        delete: vi.fn(() => ({
          where: vi.fn(async () => {
            callOrder.push('delete-chats')
          }),
        })),
      }
    }

    it('detaches the chat from memory, then the search index, before deleting a single chat', async () => {
      const handler = await getDeleteHandler()
      const callOrder: string[] = []
      const db = createDeleteDb(callOrder, [])

      mocks.detachChatsFromMemory.mockImplementationOnce(async () => {
        callOrder.push('detach-memory')

        return { deleted: 1, detached: 0 }
      })
      mocks.removeChatsFromSearchIndex.mockImplementationOnce(async () => {
        callOrder.push('search-index')
      })
      vi.stubGlobal('useDb', () => db)

      const response = await handler({
        params: { slug: '01ARZ3NDEKTSV4RRFFQ69G5FAV' },
      } as any)

      expect(response).toEqual({ success: true })
      expect(callOrder).toEqual([
        'detach-memory',
        'search-index',
        'delete-chats',
      ])
      expect(mocks.detachChatsFromMemory).toHaveBeenCalledWith(
        expect.objectContaining({
          db,
          userId: 1,
          chatIds: ['chat-1'],
        }),
      )
    })

    it('aborts a single chat delete when the memory cascade fails', async () => {
      const handler = await getDeleteHandler()
      const callOrder: string[] = []
      const db = createDeleteDb(callOrder, [])

      mocks.detachChatsFromMemory.mockRejectedValueOnce(
        new Error('cascade failed'),
      )
      vi.stubGlobal('useDb', () => db)

      await expect(handler({
        params: { slug: '01ARZ3NDEKTSV4RRFFQ69G5FAV' },
      } as any)).rejects.toThrow('cascade failed')

      expect(callOrder).toEqual([])
      expect(mocks.removeChatsFromSearchIndex).not.toHaveBeenCalled()
      expect(db.delete).not.toHaveBeenCalled()
      expect(mocks.refreshProjectActivityAt).not.toHaveBeenCalled()
      expect(mocks.markProjectsMemoryStale).not.toHaveBeenCalled()
    })

    it('detaches only owned chat ids, then the search index, before a bulk delete', async () => {
      const handler = await getBulkDeleteHandler()
      const callOrder: string[] = []
      const db = createDeleteDb(callOrder, [
        { id: 'chat-1', slug: 'slug-1', projectId: null },
        { id: 'chat-3', slug: 'slug-3', projectId: null },
      ])

      mocks.cancelResearchRuns.mockImplementationOnce(async () => {
        callOrder.push('research-cancel')

        return 1
      })
      mocks.detachChatsFromMemory.mockImplementationOnce(async () => {
        callOrder.push('detach-memory')

        return { deleted: 0, detached: 2 }
      })
      mocks.detachArtifactsFromChats.mockImplementationOnce(async () => {
        callOrder.push('detach-artifacts')

        return 1
      })
      mocks.removeChatsFromSearchIndex.mockImplementationOnce(async () => {
        callOrder.push('search-index')
      })
      vi.stubGlobal('useDb', () => db)

      const response = await handler({
        body: { chatIds: ['chat-1', 'chat-2', 'chat-3'] },
      } as any)

      expect(response).toEqual({ success: true })
      expect(callOrder).toEqual([
        'research-cancel',
        'detach-memory',
        'detach-artifacts',
        'search-index',
        'delete-chats',
      ])
      expect(mocks.cancelResearchRuns.mock.calls[0]?.slice(0, 2))
        .toEqual([db, { userId: 1, chatIds: ['chat-1', 'chat-3'] }])
      expect(mocks.detachArtifactsFromChats).toHaveBeenCalledWith({
        db,
        userId: 1,
        chatIds: ['chat-1', 'chat-3'],
      })
      expect(mocks.detachChatsFromMemory).toHaveBeenCalledWith(
        expect.objectContaining({
          db,
          userId: 1,
          chatIds: ['chat-1', 'chat-3'],
        }),
      )
      expect(db.query.chats.findMany).toHaveBeenCalledWith(
        expect.objectContaining({
          columns: expect.objectContaining({ id: true }),
        }),
      )
    })

    it('cleans up the origin files of every owned chat once, after the bulk delete', async () => {
      const handler = await getBulkDeleteHandler()
      const callOrder: string[] = []
      const originFiles = [
        { id: 'file-1', storageKey: 'key-1' },
        { id: 'file-2', storageKey: 'key-2' },
      ]
      const db = createDeleteDb(callOrder, [
        { id: 'chat-1', slug: 'slug-1', projectId: null },
        { id: 'chat-3', slug: 'slug-3', projectId: null },
      ], originFiles)

      mocks.cleanupFilesOrphanedByChatDeletion.mockImplementationOnce(
        async () => {
          callOrder.push('file-cleanup')

          return {
            candidateCount: 2,
            stillReferencedCount: 0,
            deletedCount: 2,
            failedCount: 0,
          }
        },
      )
      mocks.cleanupDocumentsForDeletedChats.mockImplementationOnce(
        async () => {
          callOrder.push('document-cleanup')

          return {}
        },
      )
      mocks.cleanupSkillsForDeletedChats.mockImplementationOnce(
        async () => {
          callOrder.push('skill-cleanup')

          return {}
        },
      )
      mocks.cleanupConnectorsForDeletedChats.mockImplementationOnce(
        async () => {
          callOrder.push('connector-cleanup')

          return {}
        },
      )
      mocks.cleanupToolApprovalsForDeletedChats.mockImplementationOnce(
        async () => {
          callOrder.push('tool-approval-cleanup')

          return {}
        },
      )
      vi.stubGlobal('useDb', () => db)

      const response = await handler({
        body: { chatIds: ['chat-1', 'chat-2', 'chat-3'] },
      } as any)

      expect(response).toEqual({ success: true })
      expect(db.select).toHaveBeenCalledTimes(1)
      expect(callOrder).toEqual([
        'delete-chats',
        'file-cleanup',
        'document-cleanup',
        'skill-cleanup',
        'connector-cleanup',
        'tool-approval-cleanup',
      ])
      expect(mocks.cleanupDocumentsForDeletedChats).toHaveBeenCalledWith(
        db,
        expect.objectContaining({
          userId: 1,
          chatIds: ['chat-1', 'chat-3'],
        }),
      )
      expect(mocks.cleanupSkillsForDeletedChats).toHaveBeenCalledWith(
        db,
        expect.objectContaining({
          userId: 1,
          chatIds: ['chat-1', 'chat-3'],
        }),
      )
      expect(mocks.cleanupConnectorsForDeletedChats).toHaveBeenCalledWith(
        db,
        expect.objectContaining({
          userId: 1,
          chatIds: ['chat-1', 'chat-3'],
        }),
      )
      expect(mocks.cleanupToolApprovalsForDeletedChats).toHaveBeenCalledWith(
        db,
        expect.objectContaining({
          userId: 1,
          chatIds: ['chat-1', 'chat-3'],
        }),
      )
      expect(mocks.cleanupFilesOrphanedByChatDeletion).toHaveBeenCalledTimes(1)
      expect(mocks.cleanupFilesOrphanedByChatDeletion).toHaveBeenCalledWith(
        originFiles,
        1,
        expect.anything(),
      )
    })

    it('still succeeds when the orphaned file cleanup fails', async () => {
      const handler = await getBulkDeleteHandler()
      const db = createDeleteDb([], [
        { id: 'chat-1', slug: 'slug-1', projectId: null },
      ], [{ id: 'file-1', storageKey: 'key-1' }])

      mocks.cleanupFilesOrphanedByChatDeletion.mockRejectedValueOnce(
        new Error('R2 unavailable'),
      )
      vi.stubGlobal('useDb', () => db)

      await expect(handler({
        body: { chatIds: ['chat-1'] },
      } as any)).resolves.toEqual({ success: true })
      expect(mocks.loggerSet).toHaveBeenCalledWith(expect.objectContaining({
        orphanedFileCleanup: { phase: 'cleanup', candidateCount: 1 },
      }))
    })

    it('aborts a bulk delete when the memory cascade fails', async () => {
      const handler = await getBulkDeleteHandler()
      const callOrder: string[] = []
      const db = createDeleteDb(callOrder, [
        { id: 'chat-1', slug: 'slug-1', projectId: null },
      ])

      mocks.detachChatsFromMemory.mockRejectedValueOnce(
        new Error('cascade failed'),
      )
      vi.stubGlobal('useDb', () => db)

      await expect(handler({
        body: { chatIds: ['chat-1'] },
      } as any)).rejects.toThrow('cascade failed')

      expect(mocks.removeChatsFromSearchIndex).not.toHaveBeenCalled()
      expect(db.delete).not.toHaveBeenCalled()
      expect(mocks.refreshProjectActivityAt).not.toHaveBeenCalled()
      expect(mocks.markProjectsMemoryStale).not.toHaveBeenCalled()
    })
  })

  it('pins chats, updates activity timestamps, and refreshes project activity', async () => {
    const handler = await getPinHandler()
    const updateWhere = vi.fn(async () => undefined)
    const updateSet = vi.fn(() => ({
      where: updateWhere,
    }))
    const db = {
      query: {
        chats: {
          findFirst: vi.fn(async () => ({
            id: 'chat-1',
            projectId: 'project-1',
            pinnedAt: null,
          })),
        },
      },
      update: vi.fn(() => ({
        set: updateSet,
      })),
    }

    vi.stubGlobal('useDb', () => db)

    const response = await handler({
      body: { chatId: 'chat-1' },
    } as any)

    expect(response.pinnedAt).toBeInstanceOf(Date)
    expect(updateSet).toHaveBeenCalledWith(expect.objectContaining({
      pinnedAt: expect.any(Date),
      activityAt: expect.any(Date),
    }))
    expect(mocks.refreshProjectActivityAt).toHaveBeenCalledWith(
      ['project-1'],
      1,
      db,
    )
  })

  it.each([
    { pinned: true, storedPinnedAt: new Date('2026-03-11T10:00:00.000Z') },
    { pinned: false, storedPinnedAt: null },
  ])('keeps a chat that is already in the requested state, pinned: $pinned',
    async ({ pinned, storedPinnedAt }) => {
      const handler = await getPinHandler()
      const db = {
        query: {
          chats: {
            findFirst: vi.fn(async () => ({
              id: 'chat-1',
              projectId: 'project-1',
              pinnedAt: storedPinnedAt,
            })),
          },
        },
        update: vi.fn(),
      }

      vi.stubGlobal('useDb', () => db)

      const response = await handler({
        body: { chatId: 'chat-1', pinned },
      } as any)

      expect(response.pinnedAt).toEqual(storedPinnedAt)
      expect(db.update).not.toHaveBeenCalled()
    })

  it.each([
    { pinned: false },
    { pinned: undefined },
  ])('unpins a pinned chat, pinned: $pinned', async ({ pinned }) => {
    const handler = await getPinHandler()
    const updateSet = vi.fn(() => ({ where: vi.fn(async () => undefined) }))
    const db = {
      query: {
        chats: {
          findFirst: vi.fn(async () => ({
            id: 'chat-1',
            projectId: null,
            pinnedAt: new Date('2026-03-11T10:00:00.000Z'),
          })),
        },
      },
      update: vi.fn(() => ({ set: updateSet })),
    }

    vi.stubGlobal('useDb', () => db)

    const response = await handler({
      body: { chatId: 'chat-1', pinned },
    } as any)

    expect(response.pinnedAt).toBeNull()
    expect(updateSet).toHaveBeenCalledWith(expect.objectContaining({
      pinnedAt: null,
    }))
  })

  it('moves chats into projects and marks affected project memory stale', async () => {
    const singleHandler = await getProjectMoveHandler()
    const bulkHandler = await getBulkProjectMoveHandler()
    const updateWhere = vi.fn(async () => undefined)
    const updateSet = vi.fn(() => ({
      where: updateWhere,
    }))
    const deleteFrom = vi.fn(() => ({ where: vi.fn(async () => undefined) }))
    const db = {
      query: {
        chats: {
          findFirst: vi.fn(async () => ({
            id: 'chat-1',
            projectId: 'project-source',
          })),
          findMany: vi.fn(async () => ([
            { id: 'chat-1', projectId: 'project-source' },
            { id: 'chat-2', projectId: 'project-other' },
          ])),
        },
        projects: {
          findFirst: vi.fn(async () => ({ id: 'project-1' })),
        },
      },
      update: vi.fn(() => ({ set: updateSet })),
      delete: deleteFrom,
    }

    vi.stubGlobal('useDb', () => db)

    const singleResponse = await singleHandler({
      params: { slug: '01ARZ3NDEKTSV4RRFFQ69G5FAV' },
      body: { projectId: 'project-1' },
    } as any)
    const bulkResponse = await bulkHandler({
      body: {
        chatIds: ['chat-1', 'chat-2'],
        projectId: 'project-1',
      },
    } as any)

    expect(singleResponse).toEqual({ projectId: 'project-1' })
    expect(bulkResponse).toEqual({ success: true })
    expect(deleteFrom).toHaveBeenCalledTimes(2)
    expect(updateSet).toHaveBeenCalledWith(expect.objectContaining({
      projectId: 'project-1',
      activityAt: expect.any(Date),
    }))
    expect(mocks.touchProjectActivity).toHaveBeenCalledWith(
      db, 1, 'project-1', expect.any(Date),
    )
    expect(mocks.refreshProjectActivityAt).toHaveBeenNthCalledWith(
      1,
      ['project-source'],
      1,
      db,
    )
    expect(mocks.refreshProjectActivityAt).toHaveBeenNthCalledWith(
      2,
      ['project-source', 'project-other'],
      1,
      db,
    )
    expect(mocks.markProjectsMemoryStale).toHaveBeenNthCalledWith(
      1,
      ['project-source', 'project-1'],
      1,
      db,
    )
    expect(mocks.markProjectsMemoryStale).toHaveBeenNthCalledWith(
      2,
      ['project-source', 'project-other', 'project-1'],
      1,
      db,
    )
    expect(mocks.refreshProjectMemoryFromChats).not.toHaveBeenCalled()
  })

  it('removes chats from projects and marks the source project memory stale', async () => {
    const singleHandler = await getProjectMoveHandler()
    const bulkHandler = await getBulkProjectMoveHandler()
    const updateWhere = vi.fn(async () => undefined)
    const updateSet = vi.fn(() => ({
      where: updateWhere,
    }))
    const deleteFrom = vi.fn(() => ({ where: vi.fn(async () => undefined) }))
    const db = {
      query: {
        chats: {
          findFirst: vi.fn(async () => ({
            id: 'chat-1',
            projectId: 'project-source',
          })),
          findMany: vi.fn(async () => ([
            { id: 'chat-1', projectId: 'project-source' },
            { id: 'chat-2', projectId: 'project-other' },
          ])),
        },
      },
      delete: deleteFrom,
      update: vi.fn(() => ({
        set: updateSet,
      })),
    }

    vi.stubGlobal('useDb', () => db)

    const singleResponse = await singleHandler({
      params: { slug: '01ARZ3NDEKTSV4RRFFQ69G5FAV' },
      body: { projectId: null },
    } as any)
    const bulkResponse = await bulkHandler({
      body: {
        chatIds: ['chat-1', 'chat-2'],
        projectId: null,
      },
    } as any)

    expect(singleResponse).toEqual({ projectId: null })
    expect(bulkResponse).toEqual({ success: true })
    expect(deleteFrom).toHaveBeenCalledTimes(2)
    expect(updateSet).toHaveBeenCalledWith(expect.objectContaining({
      projectId: expect.anything(),
      activityAt: expect.any(Date),
    }))
    expect(mocks.refreshProjectActivityAt).toHaveBeenNthCalledWith(
      1,
      ['project-source'],
      1,
      db,
    )
    expect(mocks.refreshProjectActivityAt).toHaveBeenNthCalledWith(
      2,
      ['project-source', 'project-other'],
      1,
      db,
    )
    expect(mocks.markProjectsMemoryStale).toHaveBeenNthCalledWith(
      1,
      ['project-source'],
      1,
      db,
    )
    expect(mocks.markProjectsMemoryStale).toHaveBeenNthCalledWith(
      2,
      ['project-source', 'project-other'],
      1,
      db,
    )
    expect(mocks.refreshProjectMemoryFromChats).not.toHaveBeenCalled()
  })

  it('skips no-op project moves for single and bulk actions', async () => {
    const singleHandler = await getProjectMoveHandler()
    const bulkHandler = await getBulkProjectMoveHandler()
    const updateWhere = vi.fn(async () => undefined)
    const updateSet = vi.fn(() => ({
      where: updateWhere,
    }))
    const db = {
      query: {
        chats: {
          findFirst: vi.fn(async () => ({
            id: 'chat-1',
            projectId: 'project-1',
          })),
          findMany: vi.fn(async () => ([
            { id: 'chat-1', projectId: 'project-1' },
            { id: 'chat-2', projectId: 'project-1' },
          ])),
        },
        projects: {
          findFirst: vi.fn(async () => ({ id: 'project-1' })),
        },
      },
      update: vi.fn(() => ({
        set: updateSet,
      })),
    }

    vi.stubGlobal('useDb', () => db)

    const singleResponse = await singleHandler({
      params: { slug: '01ARZ3NDEKTSV4RRFFQ69G5FAV' },
      body: { projectId: 'project-1' },
    } as any)
    const bulkResponse = await bulkHandler({
      body: {
        chatIds: ['chat-1', 'chat-2'],
        projectId: 'project-1',
      },
    } as any)

    expect(singleResponse).toEqual({ projectId: 'project-1' })
    expect(bulkResponse).toEqual({ success: true })
    expect(db.query.projects.findFirst).not.toHaveBeenCalled()
    expect(db.update).not.toHaveBeenCalled()
    expect(mocks.refreshProjectActivityAt).not.toHaveBeenCalled()
  })
})
