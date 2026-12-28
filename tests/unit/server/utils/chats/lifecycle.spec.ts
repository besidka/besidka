import { beforeEach, describe, expect, it, vi } from 'vitest'

const mocks = vi.hoisted(() => {
  return {
    calls: [] as string[],
    findChatOriginFiles: vi.fn(),
    findMessageOriginFiles: vi.fn(),
    findChatsConnectorImageFiles: vi.fn(),
    findConnectorImageFilesForParts: vi.fn(),
    deleteConnectorImagesOfDeletedChats: vi.fn(),
    cleanupFilesOrphanedByChatDeletion: vi.fn(),
    cleanupDocumentsForDeletedChats: vi.fn(),
    cleanupDocumentsForDeletedMessage: vi.fn(),
    cleanupSkillsForDeletedChats: vi.fn(),
    cleanupConnectorsForDeletedChats: vi.fn(),
    cleanupToolApprovalsForDeletedChats: vi.fn(),
    deleteAutoWebSearchFeedbackForChats: vi.fn(),
    cancelResearchRuns: vi.fn(),
    deleteVoiceCallsForChats: vi.fn(),
    detachChatsFromMemory: vi.fn(),
    detachArtifactsFromChats: vi.fn(),
    removeChatsFromSearchIndex: vi.fn(),
    removeMessageRowsFromSearchIndex: vi.fn(),
    refreshProjectActivityAt: vi.fn(),
    touchProjectActivity: vi.fn(),
    markProjectsMemoryStale: vi.fn(),
    findProjectMemoryState: vi.fn(),
    logger: { set: vi.fn() },
  }
})

vi.mock('~~/server/utils/space-shares/cleanup', () => ({
  closeSharesWithOtherProject: vi.fn(),
  deleteSharedMessage: vi.fn(),
}))

vi.mock('~~/server/utils/files/chat-deletion-cleanup', () => {
  return {
    findChatOriginFiles: mocks.findChatOriginFiles,
    findMessageOriginFiles: mocks.findMessageOriginFiles,
    deleteConnectorImagesOfDeletedChats:
      mocks.deleteConnectorImagesOfDeletedChats,
    withoutConnectorImageFiles: (
      originFiles: Array<{ id: string }>,
      connectorImageFiles: Array<{ id: string }>,
    ) => {
      const ids = new Set(connectorImageFiles.map(file => file.id))

      return originFiles.filter(file => !ids.has(file.id))
    },
    cleanupFilesOrphanedByChatDeletion:
      mocks.cleanupFilesOrphanedByChatDeletion,
  }
})

vi.mock('~~/server/utils/files/connector-images', () => {
  return {
    findChatsConnectorImageFiles: mocks.findChatsConnectorImageFiles,
    findConnectorImageFilesForParts: mocks.findConnectorImageFilesForParts,
  }
})

vi.mock('~~/server/utils/documents/cleanup', () => {
  return {
    cleanupDocumentsForDeletedChats: mocks.cleanupDocumentsForDeletedChats,
    cleanupDocumentsForDeletedMessage:
      mocks.cleanupDocumentsForDeletedMessage,
  }
})

vi.mock('~~/server/utils/skills/cleanup', () => {
  return {
    cleanupSkillsForDeletedChats: mocks.cleanupSkillsForDeletedChats,
  }
})

vi.mock('~~/server/utils/connectors/cleanup', () => {
  return {
    cleanupConnectorsForDeletedChats: mocks.cleanupConnectorsForDeletedChats,
  }
})

vi.mock('~~/server/utils/research/cancel', () => {
  return {
    cancelResearchRuns: mocks.cancelResearchRuns,
  }
})

vi.mock('~~/server/utils/tool-approval/cleanup', () => {
  return {
    cleanupToolApprovalsForDeletedChats:
      mocks.cleanupToolApprovalsForDeletedChats,
  }
})

vi.mock('~~/server/utils/chats/auto-web-search-feedback', () => {
  return {
    deleteAutoWebSearchFeedbackForChats:
      mocks.deleteAutoWebSearchFeedbackForChats,
  }
})

vi.mock('~~/server/utils/voice-chat/calls', () => {
  return { deleteVoiceCallsForChats: mocks.deleteVoiceCallsForChats }
})

vi.mock('~~/server/utils/memory/chat-deletion', () => {
  return { detachChatsFromMemory: mocks.detachChatsFromMemory }
})

vi.mock('~~/server/utils/artifacts/store', () => {
  return { detachArtifactsFromChats: mocks.detachArtifactsFromChats }
})

vi.mock('~~/server/utils/search/index-writer', () => {
  return {
    removeChatsFromSearchIndex: mocks.removeChatsFromSearchIndex,
    removeMessageRowsFromSearchIndex: mocks.removeMessageRowsFromSearchIndex,
    safeDecodePublicId: (publicId: string) => {
      const match = publicId.match(/^row-(\d+)$/)

      return match ? Number(match[1]) : null
    },
  }
})

vi.mock('~~/server/utils/projects/activity', () => {
  return {
    refreshProjectActivityAt: mocks.refreshProjectActivityAt,
    touchProjectActivity: mocks.touchProjectActivity,
  }
})

vi.mock('~~/server/utils/projects/memory', () => {
  return { markProjectsMemoryStale: mocks.markProjectsMemoryStale }
})

vi.mock('~~/server/utils/projects/memory-state', () => {
  return { findProjectMemoryState: mocks.findProjectMemoryState }
})

const {
  deleteChat,
  deleteChatMessage,
  moveChatsToProject,
  renameChat,
  setChatMemoryExclusion,
  setChatPinnedAt,
} = await import('~~/server/utils/chats/lifecycle')

const USER_ID = 3

interface FakeDbOptions {
  returnedChat?: { id: string, projectId: string | null }
  message?: {
    id: string
    publicId?: string | null
    parts?: unknown[]
  } | undefined
  deletedMessageRows?: number
  targetProject?: { memoryAutoUpdate: 'on' | 'off' | null }
}

function createDb(options: FakeDbOptions = {}) {
  const updates: Array<{ values: Record<string, unknown> }> = []
  const deletes: string[] = []
  const selectChain: Record<string, unknown> = {}

  for (const method of ['from', 'where', 'groupBy', 'having']) {
    selectChain[method] = () => selectChain
  }

  const db = {
    update: () => {
      return {
        set: (values: Record<string, unknown>) => {
          updates.push({ values })

          const whereResult = {
            returning: () => {
              return { get: async () => options.returnedChat }
            },
            then: (resolve: (value: unknown) => void) => {
              resolve(undefined)
            },
          }

          return { where: () => whereResult }
        },
      }
    },
    delete: () => {
      return {
        where: async () => {
          mocks.calls.push('delete-row')
          deletes.push('row')

          return { meta: { changes: options.deletedMessageRows ?? 1 } }
        },
      }
    },
    select: () => selectChain,
    query: {
      messages: {
        findFirst: vi.fn(async () => options.message),
      },
    },
  }

  mocks.findProjectMemoryState.mockResolvedValue({
    id: 'p-target',
    organizationId: null,
    ...options.targetProject,
  })

  return { db: db as unknown as ReturnType<typeof useDb>, updates, deletes }
}

describe('chat lifecycle', () => {
  beforeEach(() => {
    mocks.calls.length = 0

    for (const mock of Object.values(mocks)) {
      if (typeof mock === 'function' && 'mockReset' in mock) {
        mock.mockReset()
      }
    }

    mocks.logger.set.mockReset()
    mocks.cancelResearchRuns.mockImplementation(async () => {
      mocks.calls.push('research-cancel')

      return 0
    })
    mocks.findChatOriginFiles.mockResolvedValue([])
    mocks.findMessageOriginFiles.mockResolvedValue([])
    mocks.findChatsConnectorImageFiles.mockResolvedValue([])
    mocks.findConnectorImageFilesForParts.mockResolvedValue([])
    mocks.deleteConnectorImagesOfDeletedChats.mockImplementation(async () => {
      mocks.calls.push('connector-image-cleanup')
    })
    mocks.cleanupFilesOrphanedByChatDeletion.mockResolvedValue({})
    mocks.cleanupDocumentsForDeletedChats.mockImplementation(async () => {
      mocks.calls.push('document-cleanup')

      return {}
    })
    mocks.cleanupDocumentsForDeletedMessage.mockImplementation(async () => {
      mocks.calls.push('document-cleanup')

      return {}
    })
    mocks.cleanupSkillsForDeletedChats.mockImplementation(async () => {
      mocks.calls.push('skill-cleanup')

      return {}
    })
    mocks.cleanupConnectorsForDeletedChats.mockImplementation(async () => {
      mocks.calls.push('connector-cleanup')

      return {}
    })
    mocks.cleanupToolApprovalsForDeletedChats.mockImplementation(async () => {
      mocks.calls.push('tool-approval-cleanup')

      return {}
    })
    mocks.deleteAutoWebSearchFeedbackForChats.mockImplementation(async () => {
      mocks.calls.push('auto-web-search-feedback-cleanup')
    })
    mocks.deleteVoiceCallsForChats.mockImplementation(async () => {
      mocks.calls.push('voice-calls-cleanup')
    })
    mocks.detachChatsFromMemory.mockImplementation(async () => {
      mocks.calls.push('detach')
    })
    mocks.detachArtifactsFromChats.mockImplementation(async () => {
      mocks.calls.push('detach-artifacts')

      return 0
    })
    mocks.removeChatsFromSearchIndex.mockImplementation(async () => {
      mocks.calls.push('search-index')
    })
    mocks.refreshProjectActivityAt.mockImplementation(async () => {
      mocks.calls.push('refresh')
    })
    mocks.markProjectsMemoryStale.mockImplementation(async () => {
      mocks.calls.push('stale')
    })
  })

  describe('renameChat', () => {
    it('sets the title and bumps the activity time', async () => {
      const { db, updates } = createDb()

      await renameChat(db, USER_ID, { id: 'c1', projectId: null }, 'New')

      expect(updates).toEqual([{
        values: { title: 'New', activityAt: expect.any(Date) },
      }])
      expect(mocks.refreshProjectActivityAt).not.toHaveBeenCalled()
    })

    it('refreshes the project activity of a chat in a project', async () => {
      const { db } = createDb()

      await renameChat(db, USER_ID, { id: 'c1', projectId: 'p1' }, 'New')

      expect(mocks.refreshProjectActivityAt)
        .toHaveBeenCalledWith(['p1'], USER_ID, db)
    })
  })

  describe('setChatPinnedAt', () => {
    it('writes the pinned time with the activity time', async () => {
      const { db, updates } = createDb()
      const pinnedAt = new Date()

      await setChatPinnedAt(
        db,
        USER_ID,
        { id: 'c1', projectId: 'p1' },
        pinnedAt,
      )
      await setChatPinnedAt(db, USER_ID, { id: 'c1', projectId: null }, null)

      expect(updates).toEqual([
        { values: { pinnedAt, activityAt: expect.any(Date) } },
        { values: { pinnedAt: null, activityAt: expect.any(Date) } },
      ])
      expect(mocks.refreshProjectActivityAt).toHaveBeenCalledTimes(1)
    })
  })

  describe('moveChatsToProject', () => {
    it('moves chats into a project and marks every project stale',
      async () => {
        const { db, updates } = createDb()

        await moveChatsToProject(db, USER_ID, [
          { id: 'c1', projectId: 'p-source' },
          { id: 'c2', projectId: null },
        ], { id: 'p-target' })

        expect(updates).toHaveLength(1)
        expect(updates[0]!.values).toMatchObject({
          projectId: 'p-target',
          activityAt: expect.any(Date),
        })
        expect(mocks.touchProjectActivity).toHaveBeenCalledWith(
          db, USER_ID, 'p-target', updates[0]!.values.activityAt,
        )
        expect(mocks.refreshProjectActivityAt)
          .toHaveBeenCalledWith(['p-source', null], USER_ID, db)
        expect(mocks.markProjectsMemoryStale).toHaveBeenCalledWith(
          ['p-source', null, 'p-target'],
          USER_ID,
          db,
        )
      })

    it('answers 404 when the person cannot open the target project',
      async () => {
        const { db, updates } = createDb()

        mocks.findProjectMemoryState.mockResolvedValue(null)

        await expect(moveChatsToProject(
          db,
          USER_ID,
          [{ id: 'c1', projectId: null }],
          { id: 'p-target' },
        )).rejects.toMatchObject({ status: 404 })
        expect(updates).toHaveLength(0)
      })

    it('stamps the moved chats as summarized when the target project is on',
      async () => {
        const { db, updates } = createDb({
          targetProject: { memoryAutoUpdate: 'on' },
        })

        await moveChatsToProject(
          db,
          USER_ID,
          [{ id: 'c1', projectId: null }],
          { id: 'p-target' },
        )

        expect(updates[0]!.values).toMatchObject({
          projectId: 'p-target',
          projectMemorySummaryUpdatedAt: updates[0]!.values.activityAt,
        })
      })

    it('leaves the summary stamp alone for a project that follows the '
      + 'account or is off, and when taking chats out of a project',
    async () => {
      for (const memoryAutoUpdate of ['off', null] as const) {
        const { db, updates } = createDb({
          targetProject: { memoryAutoUpdate },
        })

        await moveChatsToProject(
          db,
          USER_ID,
          [{ id: 'c1', projectId: null }],
          { id: 'p-target' },
        )

        expect(updates[0]!.values)
          .not.toHaveProperty('projectMemorySummaryUpdatedAt')
      }

      const { db, updates } = createDb({
        targetProject: { memoryAutoUpdate: 'on' },
      })

      await moveChatsToProject(
        db,
        USER_ID,
        [{ id: 'c1', projectId: 'p-source' }],
        null,
      )

      expect(updates[0]!.values)
        .not.toHaveProperty('projectMemorySummaryUpdatedAt')
    })

    it('takes chats out of a project without touching a target project',
      async () => {
        const { db, updates } = createDb()

        await moveChatsToProject(
          db,
          USER_ID,
          [{ id: 'c1', projectId: 'p-source' }],
          null,
        )

        expect(updates).toHaveLength(1)
        expect(updates[0]!.values.projectId).toBeDefined()
        expect(updates[0]!.values.projectId).not.toBe('p-target')
        expect(mocks.markProjectsMemoryStale)
          .toHaveBeenCalledWith(['p-source'], USER_ID, db)
      })

    it('updates in chunks that stay under the bound parameter limit',
      async () => {
        const { db, updates } = createDb()
        const chats = Array.from({ length: 100 }, (_value, index) => {
          return { id: `c${index}`, projectId: null }
        })

        await moveChatsToProject(db, USER_ID, chats, null)

        expect(updates).toHaveLength(2)
      })
  })

  describe('setChatMemoryExclusion', () => {
    it('answers 404 when the slug is not the user\'s chat', async () => {
      const { db } = createDb({ returnedChat: undefined })

      await expect(setChatMemoryExclusion(
        db,
        USER_ID,
        'slug',
        true,
        mocks.logger,
      )).rejects.toMatchObject({ status: 404 })
      expect(mocks.detachChatsFromMemory).not.toHaveBeenCalled()
    })

    it('writes the flag, then detaches memory and marks the project stale',
      async () => {
        const { db, updates } = createDb({
          returnedChat: { id: 'c1', projectId: 'p1' },
        })

        const chat = await setChatMemoryExclusion(
          db,
          USER_ID,
          'slug',
          true,
          mocks.logger,
        )

        expect(updates).toEqual([{ values: { memoryExcluded: true } }])
        expect(mocks.detachChatsFromMemory).toHaveBeenCalledWith({
          db,
          userId: USER_ID,
          chatIds: ['c1'],
          logger: mocks.logger,
        })
        expect(mocks.markProjectsMemoryStale)
          .toHaveBeenCalledWith(['p1'], USER_ID, db)
        expect(chat).toEqual({ id: 'c1', projectId: 'p1' })
      })

    it('only clears the flag when including the chat again', async () => {
      const { db, updates } = createDb({
        returnedChat: { id: 'c1', projectId: 'p1' },
      })

      await setChatMemoryExclusion(db, USER_ID, 'slug', false, mocks.logger)

      expect(updates).toEqual([{ values: { memoryExcluded: false } }])
      expect(mocks.detachChatsFromMemory).not.toHaveBeenCalled()
      expect(mocks.markProjectsMemoryStale).not.toHaveBeenCalled()
    })

    it('restamps the extraction times when including again forward only',
      async () => {
        const { db, updates } = createDb({
          returnedChat: { id: 'c1', projectId: 'p1' },
        })
        const before = Date.now()

        await setChatMemoryExclusion(
          db,
          USER_ID,
          'slug',
          false,
          mocks.logger,
          { forwardOnly: true },
        )

        const [{ values }] = updates

        expect(values.memoryExcluded).toBe(false)
        expect((values.memoryExtractedAt as Date).getTime())
          .toBeGreaterThanOrEqual(before)
        expect((values.projectMemorySummaryUpdatedAt as Date).getTime())
          .toBeGreaterThanOrEqual(before)
      })

    it('does not restamp when excluding forward only', async () => {
      const { db, updates } = createDb({
        returnedChat: { id: 'c1', projectId: 'p1' },
      })

      await setChatMemoryExclusion(
        db,
        USER_ID,
        'slug',
        true,
        mocks.logger,
        { forwardOnly: true },
      )

      expect(updates).toEqual([{ values: { memoryExcluded: true } }])
    })
  })

  describe('deleteChat', () => {
    it('cleans memory and the search index before deleting the chat',
      async () => {
        const { db } = createDb()
        const originFiles = [{ id: 'f1', storageKey: 'k1' }]

        mocks.findChatOriginFiles.mockResolvedValue(originFiles)

        await deleteChat(
          db,
          USER_ID,
          { id: 'c1', projectId: 'p1' },
          mocks.logger,
        )

        expect(mocks.calls).toEqual([
          'research-cancel',
          'detach',
          'detach-artifacts',
          'search-index',
          'delete-row',
          'refresh',
          'stale',
          'connector-image-cleanup',
          'document-cleanup',
          'skill-cleanup',
          'connector-cleanup',
          'tool-approval-cleanup',
          'auto-web-search-feedback-cleanup',
          'voice-calls-cleanup',
        ])
        expect(mocks.deleteVoiceCallsForChats)
          .toHaveBeenCalledWith(db, USER_ID, ['c1'], mocks.logger)
        expect(mocks.cleanupDocumentsForDeletedChats).toHaveBeenCalledWith(
          db,
          { userId: USER_ID, chatIds: ['c1'], logger: mocks.logger },
        )
        expect(mocks.cleanupSkillsForDeletedChats).toHaveBeenCalledWith(
          db,
          { userId: USER_ID, chatIds: ['c1'], logger: mocks.logger },
        )
        expect(mocks.cleanupConnectorsForDeletedChats).toHaveBeenCalledWith(
          db,
          { userId: USER_ID, chatIds: ['c1'], logger: mocks.logger },
        )
        expect(mocks.cleanupToolApprovalsForDeletedChats)
          .toHaveBeenCalledWith(
            db,
            { userId: USER_ID, chatIds: ['c1'], logger: mocks.logger },
          )
        expect(mocks.detachArtifactsFromChats).toHaveBeenCalledWith({
          db,
          userId: USER_ID,
          chatIds: ['c1'],
        })
        expect(mocks.cleanupFilesOrphanedByChatDeletion)
          .toHaveBeenCalledWith(originFiles, USER_ID, mocks.logger)
      })

    it('deletes the chat\'s connector images instead of keeping them as '
      + 'origin files', async () => {
      const { db } = createDb()
      const connectorImage = { id: 'img1', storageKey: 'connector-a.png' }
      const generatedImage = { id: 'f1', storageKey: 'k1' }

      mocks.findChatOriginFiles.mockResolvedValue([
        generatedImage,
        connectorImage,
      ])
      mocks.findChatsConnectorImageFiles.mockResolvedValue([connectorImage])

      await deleteChat(
        db,
        USER_ID,
        { id: 'c1', projectId: null },
        mocks.logger,
      )

      expect(mocks.findChatsConnectorImageFiles)
        .toHaveBeenCalledWith(db, ['c1'], USER_ID)
      expect(mocks.cleanupFilesOrphanedByChatDeletion)
        .toHaveBeenCalledWith([generatedImage], USER_ID, mocks.logger)
      expect(mocks.deleteConnectorImagesOfDeletedChats)
        .toHaveBeenCalledWith(db, USER_ID, [connectorImage], mocks.logger)
    })

    it('still succeeds when the orphaned file cleanup fails', async () => {
      const { db } = createDb()

      mocks.findChatOriginFiles.mockResolvedValue([
        { id: 'f1', storageKey: 'k1' },
      ])
      mocks.cleanupFilesOrphanedByChatDeletion
        .mockRejectedValue(new Error('R2 unavailable'))

      await expect(deleteChat(
        db,
        USER_ID,
        { id: 'c1', projectId: null },
        mocks.logger,
      )).resolves.toBeUndefined()
      expect(mocks.logger.set).toHaveBeenCalledWith(expect.objectContaining({
        orphanedFileCleanup: { phase: 'cleanup', candidateCount: 1 },
      }))
    })

    it('does not delete the chat when the memory cascade fails',
      async () => {
        const { db, deletes } = createDb()

        mocks.detachChatsFromMemory.mockRejectedValue(new Error('D1 down'))

        await expect(deleteChat(
          db,
          USER_ID,
          { id: 'c1', projectId: null },
          mocks.logger,
        )).rejects.toThrow('D1 down')
        expect(deletes).toHaveLength(0)
      })
  })

  describe('deleteChatMessage', () => {
    it('answers 404 for an unknown message', async () => {
      const { db } = createDb({ message: undefined })

      await expect(deleteChatMessage(
        db,
        USER_ID,
        'c1',
        'msg',
        mocks.logger,
      )).rejects.toMatchObject({ status: 404 })
    })

    it('refuses to delete the only message of a chat', async () => {
      const { db } = createDb({
        message: { id: 'row-1' },
        deletedMessageRows: 0,
      })

      await expect(deleteChatMessage(
        db,
        USER_ID,
        'c1',
        'msg',
        mocks.logger,
      )).rejects.toMatchObject({ status: 400 })
      expect(mocks.removeMessageRowsFromSearchIndex).not.toHaveBeenCalled()
      expect(mocks.cleanupFilesOrphanedByChatDeletion)
        .not.toHaveBeenCalled()
    })

    it('deletes the message, its search rows and its orphaned files',
      async () => {
        const { db } = createDb({
          message: { id: 'row-9', publicId: 'msg-public' },
        })
        const originFiles = [{ id: 'f1', storageKey: 'k1' }]

        mocks.findMessageOriginFiles.mockResolvedValue(originFiles)

        await deleteChatMessage(db, USER_ID, 'c1', 'msg', mocks.logger)

        expect(mocks.findMessageOriginFiles).toHaveBeenCalledWith(9, USER_ID)
        expect(mocks.removeMessageRowsFromSearchIndex).toHaveBeenCalledWith({
          db,
          messageRowIds: [9],
          logger: mocks.logger,
        })
        expect(mocks.cleanupFilesOrphanedByChatDeletion)
          .toHaveBeenCalledWith(originFiles, USER_ID, mocks.logger)
        expect(mocks.cleanupDocumentsForDeletedMessage).toHaveBeenCalledWith(
          db,
          {
            userId: USER_ID,
            messageRowId: 9,
            messagePublicId: 'msg-public',
            logger: mocks.logger,
          },
        )
      })

    it('also checks the connector images the message shows', async () => {
      const parts = [{ type: 'data-connector-image' }]
      const { db } = createDb({
        message: { id: 'row-9', publicId: 'msg-public', parts },
      })
      const origin = { id: 'f1', storageKey: 'k1' }
      const reused = { id: 'img1', storageKey: 'connector-a.png' }

      mocks.findMessageOriginFiles.mockResolvedValue([origin])
      mocks.findConnectorImageFilesForParts.mockResolvedValue([
        origin,
        reused,
      ])

      await deleteChatMessage(db, USER_ID, 'c1', 'msg', mocks.logger)

      expect(mocks.findConnectorImageFilesForParts)
        .toHaveBeenCalledWith(db, USER_ID, parts)
      expect(mocks.cleanupFilesOrphanedByChatDeletion)
        .toHaveBeenCalledWith([origin, reused], USER_ID, mocks.logger)
    })

    it('skips the file lookup for an id that does not decode', async () => {
      const { db } = createDb({ message: { id: 'not-a-row' } })

      await deleteChatMessage(db, USER_ID, 'c1', 'msg', mocks.logger)

      expect(mocks.findMessageOriginFiles).not.toHaveBeenCalled()
      expect(mocks.removeMessageRowsFromSearchIndex).toHaveBeenCalledWith({
        db,
        messageRowIds: [],
        logger: mocks.logger,
      })
    })
  })
})
