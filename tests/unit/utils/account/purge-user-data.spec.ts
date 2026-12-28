import { beforeEach, describe, expect, it, vi } from 'vitest'
import type { SQL } from 'drizzle-orm'
import { SQLiteDialect } from 'drizzle-orm/sqlite-core'
import * as schema from '../../../../server/db/schema'
import { hashAuthStorageKey } from '../../../../server/utils/auth-secondary-storage'

const featureAccessCounts = {
  featureGrantsDeleted: 2,
  featureOptInsDeleted: 1,
  userRolesDeleted: 1,
  featureAuditRowsAnonymised: 4,
}

const legalNoticePurgeCounts = {
  legalNoticeOptOutsDeleted: 1,
}

const artifactPurgeCounts = {
  artifactsDeleted: 2,
  artifactsHeld: 1,
  artifactObjectsDeleted: 3,
  artifactViewerStorageDeleted: 4,
}

const documentPurgeCounts = {
  documentsDeleted: 5,
  documentObjectsDeleted: 6,
}

const skillPurgeCounts = {
  skillsDeleted: 3,
  skillVersionsDeleted: 7,
  skillFilesDeleted: 21,
  skillChatSettingsDeleted: 2,
  projectSkillsDeleted: 4,
  skillObjectsDeleted: 9,
  skillStagingObjectsDeleted: 1,
}

const connectorPurgeCounts = {
  connectorsDeleted: 2,
  connectorCredentialsDeleted: 2,
  connectorToolSettingsDeleted: 8,
  connectorChatSettingsDeleted: 3,
  connectorToolCallsDeleted: 12,
}

const toolApprovalPurgeCounts = {
  besidkaToolPermissionsDeleted: 4,
  besidkaChatSettingsDeleted: 2,
  toolApprovalClaimsDeleted: 5,
}

const googleConnectionPurgeCounts = {
  googleConnectionsDeleted: 2,
}

const organizationPurgeCounts = {
  organizationsDeleted: 1,
  organizationMembershipsDeleted: 2,
  organizationInvitationsDeleted: 3,
}

const mocks = vi.hoisted(() => ({
  purgeUserOrganizations: vi.fn(),
  handOverProjectsOfDeletedUser: vi.fn(),
  deleteSharesOf: vi.fn(),
  invalidateFileCache: vi.fn(),
  invalidateStorageCache: vi.fn(),
  purgeUserFeatureAccess: vi.fn(),
  purgeUserLegalNoticeData: vi.fn(),
  purgeUserArtifacts: vi.fn(),
  purgeUserDocuments: vi.fn(),
  purgeUserSkills: vi.fn(),
  purgeUserConnectors: vi.fn(),
  purgeUserToolApprovals: vi.fn(),
  purgeUserGoogleConnections: vi.fn(),
  purgeUserFeedback: vi.fn(),
  cancelResearchRuns: vi.fn(),
  artifactBlobStore: { delete: vi.fn() },
}))

vi.mock('~~/server/utils/artifacts/store', () => ({
  purgeUserArtifacts: mocks.purgeUserArtifacts,
}))

vi.mock('~~/server/utils/documents/cleanup', () => ({
  purgeUserDocuments: mocks.purgeUserDocuments,
}))

vi.mock('~~/server/utils/skills/cleanup', () => ({
  purgeUserSkills: mocks.purgeUserSkills,
}))

vi.mock('~~/server/utils/connectors/cleanup', () => ({
  purgeUserConnectors: mocks.purgeUserConnectors,
}))

vi.mock('~~/server/utils/tool-approval/cleanup', () => ({
  purgeUserToolApprovals: mocks.purgeUserToolApprovals,
}))

vi.mock('~~/server/utils/research/cancel', () => ({
  cancelResearchRuns: mocks.cancelResearchRuns,
}))

vi.mock('~~/server/utils/feedback/cleanup', () => ({
  purgeUserFeedback: mocks.purgeUserFeedback,
}))

vi.mock('~~/server/utils/organizations/cleanup', () => ({
  purgeUserOrganizations: mocks.purgeUserOrganizations,
}))

vi.mock('~~/server/utils/projects/share-cleanup', async importActual => ({
  ...await importActual<object>(),
  deleteSharesOf: mocks.deleteSharesOf,
}))

vi.mock('~~/server/utils/space-shares/cleanup', () => ({
  deleteSpaceSharesOf: vi.fn(),
  forgetPersonInProjectItems: vi.fn(),
}))

vi.mock('~~/server/utils/projects/ownerless', () => ({
  handOverProjectsOfDeletedUser: mocks.handOverProjectsOfDeletedUser,
}))

vi.mock('~~/server/utils/organizations/connector-store', () => ({
  removePersonFromConnectors: vi.fn(async () => undefined),
}))

vi.mock('~~/server/utils/account/purge-google-connections', () => ({
  purgeUserGoogleConnections: mocks.purgeUserGoogleConnections,
}))

vi.mock('~~/server/utils/artifacts/blob-store', () => ({
  useArtifactBlobStore: () => mocks.artifactBlobStore,
}))

vi.mock('~~/server/utils/account/purge-feature-access', () => ({
  purgeUserFeatureAccess: mocks.purgeUserFeatureAccess,
}))

vi.mock('~~/server/utils/legal/purge', () => ({
  purgeUserLegalNoticeData: mocks.purgeUserLegalNoticeData,
}))

vi.mock('~~/server/utils/files/convert-files-for-ai', () => ({
  invalidateFileCache: mocks.invalidateFileCache,
}))

vi.mock('~~/server/api/v1/storage/index.get', () => ({
  invalidateStorageCache: mocks.invalidateStorageCache,
}))

async function importPurgeUserData() {
  return import('../../../../server/utils/account/purge-user-data')
}

function flattenQueryChunks(chunk: unknown): unknown[] {
  if (chunk && typeof chunk === 'object' && 'queryChunks' in chunk) {
    return (chunk.queryChunks as unknown[]).flatMap(flattenQueryChunks)
  }

  return [chunk]
}

function createDb(storageKeys: string[], sessionTokens: string[] = []) {
  const deleteReturning = vi.fn()
    .mockResolvedValueOnce([{ id: 'm1' }, { id: 'm2' }, { id: 'm3' }])
    .mockResolvedValueOnce([{ id: 'j1' }])
    .mockResolvedValueOnce([{ userId: 1 }])
    .mockResolvedValueOnce([{ id: 10 }, { id: 11 }])

  return {
    query: {
      files: {
        findMany: vi.fn(async () => {
          return storageKeys.map((storageKey) => {
            return { storageKey }
          })
        }),
      },
      sessions: {
        findMany: vi.fn(async () => {
          return sessionTokens.map((token) => {
            return { token }
          })
        }),
      },
    },
    delete: vi.fn((_table: unknown) => ({
      where: vi.fn((_condition: unknown) => ({
        returning: deleteReturning,
      })),
    })),
    run: vi.fn(async () => undefined),
    all: vi.fn(async (): Promise<unknown[]> => []),
  }
}

function createStorage(knowledgeKeys: string[] = []) {
  return {
    delete: vi.fn(async (_keys: string[]) => undefined),
    list: vi.fn(async (_options: { prefix: string }) => {
      return {
        objects: knowledgeKeys.map((key) => {
          return { key }
        }),
        truncated: false,
      }
    }),
  }
}

function createKv() {
  return {
    delete: vi.fn(async (_key: string) => undefined),
  }
}

function stubBindings(
  db: ReturnType<typeof createDb>,
  storage: ReturnType<typeof createStorage>,
  kv: ReturnType<typeof createKv> = createKv(),
) {
  vi.stubGlobal('useDb', () => db)
  vi.stubGlobal('useFileStorage', () => storage)
  vi.stubGlobal('useKV', () => kv)
}

describe('purgeUserData', () => {
  beforeEach(() => {
    vi.clearAllMocks()
    mocks.purgeUserFeatureAccess.mockResolvedValue(featureAccessCounts)
    mocks.purgeUserLegalNoticeData.mockResolvedValue(legalNoticePurgeCounts)
    mocks.purgeUserArtifacts.mockResolvedValue(artifactPurgeCounts)
    mocks.purgeUserDocuments.mockResolvedValue(documentPurgeCounts)
    mocks.purgeUserSkills.mockResolvedValue(skillPurgeCounts)
    mocks.purgeUserConnectors.mockResolvedValue(connectorPurgeCounts)
    mocks.purgeUserToolApprovals.mockResolvedValue(toolApprovalPurgeCounts)
    mocks.purgeUserFeedback.mockResolvedValue({ rows: 2, images: 3 })
    mocks.purgeUserGoogleConnections.mockResolvedValue(
      googleConnectionPurgeCounts,
    )
    mocks.purgeUserOrganizations.mockResolvedValue(organizationPurgeCounts)
  })

  it('removes every R2 object in a single batched delete call', async () => {
    const storageKeys = ['users/1/a.png', 'users/1/b.png', 'users/1/c.pdf']
    const db = createDb(storageKeys)
    const storage = createStorage()
    const logger = { set: vi.fn() }

    stubBindings(db, storage)

    const { purgeUserData } = await importPurgeUserData()
    const result = await purgeUserData({ userId: 1, logger })

    expect(storage.delete).toHaveBeenCalledTimes(1)
    expect(storage.delete).toHaveBeenCalledWith(storageKeys)
    expect(storage.list).toHaveBeenCalledTimes(1)
    expect(mocks.invalidateFileCache).toHaveBeenCalledTimes(3)
    expect(mocks.invalidateStorageCache).toHaveBeenCalledWith(1, logger)
    expect(db.delete).toHaveBeenCalledTimes(6)
    expect(result).toEqual({
      memoryEntriesDeleted: 3,
      memoryBackfillJobsDeleted: 1,
      filesFound: 3,
      storageKeysDeleted: 3,
      storageBatches: 1,
      knowledgeObjectsDeleted: 0,
      ...artifactPurgeCounts,
      ...documentPurgeCounts,
      ...skillPurgeCounts,
      ...connectorPurgeCounts,
      ...toolApprovalPurgeCounts,
      ...googleConnectionPurgeCounts,
      ...organizationPurgeCounts,
      fileCacheKeysInvalidated: 3,
      imageGenerationLocksDeleted: 1,
      verificationsDeleted: 2,
      ...featureAccessCounts,
      ...legalNoticePurgeCounts,
      sessionKeysDeleted: 1,
    })
  })

  it('removes the extracted text next to every Office file', async () => {
    const storageKeys = ['users/1/a.docx', 'users/1/b.png', 'users/1/c.xlsx']
    const db = createDb(storageKeys)
    const storage = createStorage()

    stubBindings(db, storage)

    const { purgeUserData } = await importPurgeUserData()
    const result = await purgeUserData({
      userId: 1,
      logger: { set: vi.fn() },
    })

    expect(storage.delete).toHaveBeenCalledWith([
      ...storageKeys,
      'users/1/a.docx.text.md',
      'users/1/c.xlsx.text.md',
    ])
    expect(result.filesFound).toBe(3)
    expect(result.fileCacheKeysInvalidated).toBe(3)
  })

  it('keeps every R2 batch within 1000 keys once sidecars are added', async () => {
    const storageKeys = Array.from({ length: 600 }, (_value, index) => {
      return `users/1/file-${index}.docx`
    })
    const db = createDb(storageKeys)
    const storage = createStorage()

    stubBindings(db, storage)

    const { purgeUserData } = await importPurgeUserData()

    await purgeUserData({ userId: 1, logger: { set: vi.fn() } })

    const batchSizes = storage.delete.mock.calls.map(([keys]) => {
      return keys.length
    })

    expect(batchSizes).toEqual([1000, 200])
  })

  it('deletes the memory entries scoped to the user id', async () => {
    const db = createDb([])
    const storage = createStorage()
    const whereConditions: unknown[] = []
    const deletedTables: unknown[] = []

    db.delete.mockImplementation((table: unknown) => {
      deletedTables.push(table)

      return {
        where: vi.fn((condition: unknown) => {
          whereConditions.push(condition)

          return {
            returning: vi.fn(async () => [{ id: 'm1' }]),
          }
        }),
      }
    })
    stubBindings(db, storage)

    const { purgeUserData } = await importPurgeUserData()

    await purgeUserData({ userId: 42, logger: { set: vi.fn() } })

    expect(deletedTables[0]).toBe(schema.memoryEntries)

    const chunks = flattenQueryChunks(whereConditions[0])
    const referencesUserIdColumn = chunks.some((chunk) => {
      return chunk === schema.memoryEntries.userId
    })
    const bindsUserId = chunks.some((chunk) => {
      return !!chunk
        && typeof chunk === 'object'
        && 'value' in chunk
        && chunk.value === 42
    })

    expect(referencesUserIdColumn).toBe(true)
    expect(bindsUserId).toBe(true)
  })

  it('deletes the backfill jobs scoped to the user id', async () => {
    const db = createDb([])
    const storage = createStorage()
    const whereConditions: unknown[] = []
    const deletedTables: unknown[] = []

    db.delete.mockImplementation((table: unknown) => {
      deletedTables.push(table)

      return {
        where: vi.fn((condition: unknown) => {
          whereConditions.push(condition)

          return {
            returning: vi.fn(async () => [{ id: 'j1' }, { id: 'j2' }]),
          }
        }),
      }
    })
    stubBindings(db, storage)

    const { purgeUserData } = await importPurgeUserData()
    const result = await purgeUserData({
      userId: 42,
      logger: { set: vi.fn() },
    })
    const backfillIndex = deletedTables.indexOf(schema.memoryBackfillJobs)
    const chunks = flattenQueryChunks(whereConditions[backfillIndex])

    expect(backfillIndex).toBe(1)
    expect(chunks.some((chunk) => {
      return chunk === schema.memoryBackfillJobs.userId
    })).toBe(true)
    expect(chunks.some((chunk) => {
      return !!chunk
        && typeof chunk === 'object'
        && 'value' in chunk
        && chunk.value === 42
    })).toBe(true)
    expect(result.memoryBackfillJobsDeleted).toBe(2)
  })

  it('deletes the memory entries before the R2 work that may abort', async () => {
    const db = createDb(['users/1/a.png'])
    const storage = createStorage()
    const callOrder: string[] = []

    db.delete.mockImplementationOnce(() => ({
      where: vi.fn(() => ({
        returning: vi.fn(async () => {
          callOrder.push('memory-entries')

          return [{ id: 'm1' }]
        }),
      })),
    }))
    storage.delete.mockImplementationOnce(async () => {
      callOrder.push('r2')
    })
    stubBindings(db, storage)

    const { purgeUserData } = await importPurgeUserData()
    const result = await purgeUserData({
      userId: 1,
      logger: { set: vi.fn() },
    })

    expect(callOrder).toEqual(['memory-entries', 'r2'])
    expect(result.memoryEntriesDeleted).toBe(1)
  })

  it('purges the knowledge prefix and reports the deleted objects', async () => {
    const knowledgeKeys = [
      'knowledge/u42/p1/items/1.md',
      'knowledge/u42/p1/pack/v1.jsonl.gz',
    ]
    const db = createDb(['users/42/a.png'])
    const storage = createStorage(knowledgeKeys)

    stubBindings(db, storage)

    const { purgeUserData } = await importPurgeUserData()
    const set = vi.fn()
    const result = await purgeUserData({
      userId: 42,
      logger: { set },
    })

    expect(set).toHaveBeenCalledWith(expect.objectContaining({
      attributes: {
        accountPurge: {
          memoryEntriesDeleted: result.memoryEntriesDeleted,
          memoryBackfillJobsDeleted: result.memoryBackfillJobsDeleted,
          knowledgeObjectsDeleted: 2,
          ...artifactPurgeCounts,
          ...documentPurgeCounts,
          ...skillPurgeCounts,
          ...connectorPurgeCounts,
          ...toolApprovalPurgeCounts,
          ...googleConnectionPurgeCounts,
          ...organizationPurgeCounts,
          ...featureAccessCounts,
          ...legalNoticePurgeCounts,
        },
      },
    }))
    expect(storage.list).toHaveBeenCalledWith(
      expect.objectContaining({ prefix: 'knowledge/u42/' }),
    )
    expect(storage.delete).toHaveBeenCalledTimes(2)
    expect(storage.delete).toHaveBeenLastCalledWith(knowledgeKeys)
    expect(result.knowledgeObjectsDeleted).toBe(2)
  })

  it('purges the user artifacts with the artifact blob store', async () => {
    const db = createDb([])
    const storage = createStorage()
    const logger = { set: vi.fn() }

    stubBindings(db, storage)

    const { purgeUserData } = await importPurgeUserData()
    const result = await purgeUserData({ userId: 9, logger })

    expect(mocks.purgeUserArtifacts).toHaveBeenCalledWith({
      db,
      storage: mocks.artifactBlobStore,
      userId: 9,
      logger,
    })
    expect(result).toEqual(expect.objectContaining(artifactPurgeCounts))
  })

  it('rethrows an artifact purge failure so the deletion aborts', async () => {
    const db = createDb([])
    const storage = createStorage()
    const kv = createKv()
    const logger = { set: vi.fn() }

    mocks.purgeUserArtifacts.mockRejectedValueOnce(new Error('r2 down'))
    stubBindings(db, storage, kv)

    const { purgeUserData } = await importPurgeUserData()

    await expect(purgeUserData({ userId: 9, logger })).rejects.toThrow(
      'r2 down',
    )
    expect(kv.delete).not.toHaveBeenCalled()
    expect(logger.set).toHaveBeenCalledWith(expect.objectContaining({
      accountPurge: { phase: 'artifacts-delete', userId: 9 },
    }))
  })

  it('purges the user documents with the same db before the cache work', async () => {
    const db = createDb([])
    const storage = createStorage()
    const logger = { set: vi.fn() }

    stubBindings(db, storage)

    const { purgeUserData } = await importPurgeUserData()
    const result = await purgeUserData({ userId: 11, logger })

    expect(mocks.purgeUserDocuments).toHaveBeenCalledWith(db, 11, logger)
    expect(result).toEqual(expect.objectContaining(documentPurgeCounts))
  })

  it('aborts and stays retryable when the document purge fails', async () => {
    const db = createDb([])
    const storage = createStorage()
    const kv = createKv()
    const logger = { set: vi.fn() }

    mocks.purgeUserDocuments.mockRejectedValueOnce(new Error('r2 down'))
    stubBindings(db, storage, kv)

    const { purgeUserData } = await importPurgeUserData()

    await expect(purgeUserData({ userId: 12, logger })).rejects.toThrow(
      'r2 down',
    )
    expect(kv.delete).not.toHaveBeenCalled()
    expect(logger.set).toHaveBeenCalledWith(expect.objectContaining({
      accountPurge: { phase: 'documents-delete', userId: 12 },
    }))
  })

  it('purges the user skills with the same db before the cache work', async () => {
    const db = createDb([])
    const storage = createStorage()
    const logger = { set: vi.fn() }

    stubBindings(db, storage)

    const { purgeUserData } = await importPurgeUserData()
    const result = await purgeUserData({ userId: 13, logger })

    expect(mocks.purgeUserSkills).toHaveBeenCalledWith(db, 13, logger)
    expect(result).toEqual(expect.objectContaining(skillPurgeCounts))
  })

  it('aborts and stays retryable when the skills purge fails', async () => {
    const db = createDb([])
    const storage = createStorage()
    const kv = createKv()
    const logger = { set: vi.fn() }

    mocks.purgeUserSkills.mockRejectedValueOnce(new Error('r2 down'))
    stubBindings(db, storage, kv)

    const { purgeUserData } = await importPurgeUserData()

    await expect(purgeUserData({ userId: 14, logger })).rejects.toThrow(
      'r2 down',
    )
    expect(kv.delete).not.toHaveBeenCalled()
    expect(logger.set).toHaveBeenCalledWith(expect.objectContaining({
      accountPurge: { phase: 'skills-delete', userId: 14 },
    }))
  })

  it('purges the user connectors with the same db', async () => {
    const db = createDb([])
    const storage = createStorage()
    const logger = { set: vi.fn() }

    stubBindings(db, storage)

    const { purgeUserData } = await importPurgeUserData()
    const result = await purgeUserData({ userId: 15, logger })

    expect(mocks.purgeUserConnectors).toHaveBeenCalledWith(db, 15, logger)
    expect(result).toEqual(expect.objectContaining(connectorPurgeCounts))
  })

  it('aborts and stays retryable when the connectors purge fails', async () => {
    const db = createDb([])
    const storage = createStorage()
    const kv = createKv()
    const logger = { set: vi.fn() }

    mocks.purgeUserConnectors.mockRejectedValueOnce(new Error('d1 down'))
    stubBindings(db, storage, kv)

    const { purgeUserData } = await importPurgeUserData()

    await expect(purgeUserData({ userId: 16, logger })).rejects.toThrow(
      'd1 down',
    )
    expect(kv.delete).not.toHaveBeenCalled()
    expect(logger.set).toHaveBeenCalledWith(expect.objectContaining({
      accountPurge: { phase: 'connectors-delete', userId: 16 },
    }))
  })

  it('cancels the research runs before anything is deleted', async () => {
    const db = createDb([])
    const logger = { set: vi.fn() }

    mocks.cancelResearchRuns.mockRejectedValueOnce(new Error('d1 down'))
    stubBindings(db, createStorage())

    const { purgeUserData } = await importPurgeUserData()

    await expect(purgeUserData({ userId: 17, logger })).rejects.toThrow(
      'd1 down',
    )
    expect(mocks.cancelResearchRuns)
      .toHaveBeenCalledWith(db, { userId: 17 }, logger)
    expect(mocks.purgeUserSkills).not.toHaveBeenCalled()
  })

  it('purges the tool approval rows with the same db', async () => {
    const db = createDb([])
    const storage = createStorage()
    const logger = { set: vi.fn() }

    stubBindings(db, storage)

    const { purgeUserData } = await importPurgeUserData()
    const result = await purgeUserData({ userId: 17, logger })

    expect(mocks.purgeUserToolApprovals).toHaveBeenCalledWith(db, 17, logger)
    expect(result).toEqual(expect.objectContaining(toolApprovalPurgeCounts))
  })

  it('aborts and stays retryable when the tool approval purge fails', async () => {
    const db = createDb([])
    const storage = createStorage()
    const kv = createKv()
    const logger = { set: vi.fn() }

    mocks.purgeUserToolApprovals.mockRejectedValueOnce(new Error('d1 down'))
    stubBindings(db, storage, kv)

    const { purgeUserData } = await importPurgeUserData()

    await expect(purgeUserData({ userId: 18, logger })).rejects.toThrow(
      'd1 down',
    )
    expect(kv.delete).not.toHaveBeenCalled()
    expect(logger.set).toHaveBeenCalledWith(expect.objectContaining({
      accountPurge: { phase: 'tool-approvals-delete', userId: 18 },
    }))
  })

  it('purges the feedback rows and ratings with the same db', async () => {
    const db = createDb([])
    const storage = createStorage()
    const logger = { set: vi.fn() }

    stubBindings(db, storage)

    const { purgeUserData } = await importPurgeUserData()

    await purgeUserData({ userId: 21, logger })

    expect(mocks.purgeUserFeedback).toHaveBeenCalledWith(db, 21)
  })

  it('aborts and stays retryable when the feedback purge fails', async () => {
    const db = createDb([])
    const storage = createStorage()
    const kv = createKv()
    const logger = { set: vi.fn() }

    mocks.purgeUserFeedback.mockRejectedValueOnce(new Error('r2 down'))
    stubBindings(db, storage, kv)

    const { purgeUserData } = await importPurgeUserData()

    await expect(purgeUserData({ userId: 22, logger })).rejects.toThrow(
      'r2 down',
    )
    expect(kv.delete).not.toHaveBeenCalled()
    expect(logger.set).toHaveBeenCalledWith(expect.objectContaining({
      accountPurge: { phase: 'feedback-delete', userId: 22 },
    }))
  })

  it('purges the Google connection rows with the same db', async () => {
    const db = createDb([])
    const storage = createStorage()
    const logger = { set: vi.fn() }

    stubBindings(db, storage)

    const { purgeUserData } = await importPurgeUserData()
    const result = await purgeUserData({ userId: 19, logger })

    expect(mocks.purgeUserGoogleConnections).toHaveBeenCalledWith(
      19,
      db,
      expect.objectContaining({ logger: expect.anything() }),
    )
    expect(result).toEqual(expect.objectContaining(googleConnectionPurgeCounts))
  })

  it('aborts and stays retryable when the Google purge fails', async () => {
    const db = createDb([])
    const storage = createStorage()
    const kv = createKv()
    const logger = { set: vi.fn() }

    mocks.purgeUserGoogleConnections.mockRejectedValueOnce(
      new Error('d1 down'),
    )
    stubBindings(db, storage, kv)

    const { purgeUserData } = await importPurgeUserData()

    await expect(purgeUserData({ userId: 20, logger })).rejects.toThrow(
      'd1 down',
    )
    expect(kv.delete).not.toHaveBeenCalled()
    expect(logger.set).toHaveBeenCalledWith(expect.objectContaining({
      accountPurge: { phase: 'google-connections-delete', userId: 20 },
    }))
  })

  it('aborts and stays retryable when the organization purge fails', async () => {
    const db = createDb([])
    const kv = createKv()
    const logger = { set: vi.fn() }

    mocks.purgeUserOrganizations.mockRejectedValueOnce(new Error('d1 down'))
    stubBindings(db, createStorage(), kv)

    const { purgeUserData } = await importPurgeUserData()

    await expect(purgeUserData({ userId: 21, logger })).rejects.toThrow(
      'd1 down',
    )
    expect(kv.delete).not.toHaveBeenCalled()
    expect(logger.set).toHaveBeenCalledWith(expect.objectContaining({
      accountPurge: { phase: 'organizations-delete', userId: 21 },
    }))
  })

  it('keeps the account when its shared projects get no new owner', async () => {
    const db = createDb([])
    const logger = { set: vi.fn() }

    mocks.handOverProjectsOfDeletedUser
      .mockRejectedValueOnce(new Error('d1 down'))
    stubBindings(db, createStorage(), createKv())

    const { purgeUserData } = await importPurgeUserData()

    await expect(purgeUserData({ userId: 22, logger })).rejects.toThrow(
      'd1 down',
    )
    expect(mocks.handOverProjectsOfDeletedUser).toHaveBeenCalledWith(db, 22)
    expect(db.delete).not.toHaveBeenCalled()
  })

  it('purges knowledge objects even when the user has no files', async () => {
    const db = createDb([])
    const storage = createStorage(['knowledge/u7/p2/items/9.md'])

    stubBindings(db, storage)

    const { purgeUserData } = await importPurgeUserData()
    const result = await purgeUserData({
      userId: 7,
      logger: { set: vi.fn() },
    })

    expect(result.filesFound).toBe(0)
    expect(result.knowledgeObjectsDeleted).toBe(1)
  })

  it('rethrows a knowledge purge failure so the deletion aborts', async () => {
    const db = createDb([])
    const storage = createStorage(['knowledge/u1/p1/items/1.md'])
    const kv = createKv()
    const logger = { set: vi.fn() }

    storage.delete.mockRejectedValueOnce(new Error('r2 unavailable'))
    stubBindings(db, storage, kv)

    const { purgeUserData } = await importPurgeUserData()

    await expect(purgeUserData({ userId: 1, logger })).rejects.toThrow(
      'r2 unavailable',
    )
    expect(kv.delete).not.toHaveBeenCalled()
    expect(logger.set).toHaveBeenCalledWith(expect.objectContaining({
      accountPurge: expect.objectContaining({
        phase: 'knowledge-r2-delete',
        userId: 1,
      }),
    }))
  })

  it('deletes every KV session record and the active-sessions list', async () => {
    const db = createDb([], ['token-a', 'token-b'])
    const storage = createStorage()
    const kv = createKv()

    stubBindings(db, storage, kv)

    const { purgeUserData } = await importPurgeUserData()
    const result = await purgeUserData({
      userId: 42,
      logger: { set: vi.fn() },
    })

    expect(kv.delete.mock.calls.map(([key]) => key)).toEqual([
      ...[
        ':7d', ':7d:all-spaces',
        ':30d', ':30d:all-spaces',
        ':all', ':all:all-spaces',
      ].map(period => `usage-stats-v3:42${period}`),
      await hashAuthStorageKey('auth', 'token-a'),
      'auth:token-a',
      await hashAuthStorageKey('auth', 'token-b'),
      'auth:token-b',
      await hashAuthStorageKey('auth', 'active-sessions-42'),
      'auth:active-sessions-42',
    ])
    expect(result.sessionKeysDeleted).toBe(3)
  })

  it('deletes the cached usage stats of every period', async () => {
    const db = createDb([])
    const storage = createStorage()
    const kv = createKv()

    stubBindings(db, storage, kv)

    const { purgeUserData } = await importPurgeUserData()

    await purgeUserData({ userId: 9, logger: { set: vi.fn() } })

    expect(kv.delete.mock.calls.map(([key]) => key)).toEqual(
      expect.arrayContaining([
        'usage-stats-v3:9:7d',
        'usage-stats-v3:9:30d',
        'usage-stats-v3:9:all',
      ]),
    )
  })

  it('keeps purging when a usage stats cache delete fails', async () => {
    const db = createDb([], ['token-a'])
    const storage = createStorage()
    const kv = createKv()
    const logger = { set: vi.fn() }

    kv.delete.mockImplementation(async (key: string) => {
      if (key.startsWith('usage-stats-v3:')) {
        throw new Error('kv unavailable')
      }
    })
    stubBindings(db, storage, kv)

    const { purgeUserData } = await importPurgeUserData()
    const result = await purgeUserData({ userId: 1, logger })

    expect(result.sessionKeysDeleted).toBe(2)
    expect(kv.delete).toHaveBeenCalledWith('auth:token-a')
    expect(logger.set).toHaveBeenCalledWith({
      attributes: {
        usageStats: { cacheDeleteError: 'kv unavailable' },
      },
    })
  })

  it('deletes message_search rows scoped to the user owner tag', async () => {
    const db = createDb([])
    const storage = createStorage()

    stubBindings(db, storage)

    const { purgeUserData } = await importPurgeUserData()

    await purgeUserData({ userId: 42, logger: { set: vi.fn() } })

    expect(db.run).toHaveBeenCalledTimes(1)

    const sqlArgument = db.run.mock.calls[0]![0] as SQL
    const query = new SQLiteDialect().sqlToQuery(sqlArgument)

    expect(query.sql).toContain('delete from message_search')
    expect(query.sql).toContain('where owner = ?')
    expect(query.params).toEqual(['u42'])
  })

  it('does not throw when the message_search delete fails', async () => {
    const db = createDb([])
    const storage = createStorage()
    const logger = { set: vi.fn() }

    db.run.mockRejectedValueOnce(new Error('fts5 unavailable'))
    stubBindings(db, storage)

    const { purgeUserData } = await importPurgeUserData()
    const result = await purgeUserData({ userId: 1, logger })

    expect(result.filesFound).toBe(0)
    expect(logger.set).toHaveBeenCalledWith(expect.objectContaining({
      accountPurge: expect.objectContaining({
        phase: 'message-search-delete',
        userId: 1,
      }),
    }))
  })

  it('chunks R2 deletes so no call exceeds the batch limit', async () => {
    const storageKeys = Array.from({ length: 1001 }, (_key, index) => {
      return `users/1/file-${index}`
    })
    const db = createDb(storageKeys)
    const storage = createStorage()

    stubBindings(db, storage)

    const { purgeUserData } = await importPurgeUserData()
    const result = await purgeUserData({
      userId: 1,
      logger: { set: vi.fn() },
    })

    expect(storage.delete).toHaveBeenCalledTimes(2)
    expect(storage.delete.mock.calls[0]![0]).toHaveLength(1000)
    expect(storage.delete.mock.calls[1]![0]).toHaveLength(1)
    expect(result.storageBatches).toBe(2)
  })

  it('does not throw or touch R2 when the user has no files', async () => {
    const db = createDb([])
    const storage = createStorage()
    const logger = { set: vi.fn() }

    stubBindings(db, storage)

    const { purgeUserData } = await importPurgeUserData()
    const result = await purgeUserData({ userId: 7, logger })

    expect(storage.delete).not.toHaveBeenCalled()
    expect(mocks.invalidateFileCache).not.toHaveBeenCalled()
    expect(mocks.invalidateStorageCache).toHaveBeenCalledWith(7, logger)
    expect(result).toEqual({
      memoryEntriesDeleted: 3,
      memoryBackfillJobsDeleted: 1,
      filesFound: 0,
      storageKeysDeleted: 0,
      storageBatches: 0,
      knowledgeObjectsDeleted: 0,
      ...artifactPurgeCounts,
      ...documentPurgeCounts,
      ...skillPurgeCounts,
      ...connectorPurgeCounts,
      ...toolApprovalPurgeCounts,
      ...googleConnectionPurgeCounts,
      ...organizationPurgeCounts,
      fileCacheKeysInvalidated: 0,
      imageGenerationLocksDeleted: 1,
      verificationsDeleted: 2,
      ...featureAccessCounts,
      ...legalNoticePurgeCounts,
      sessionKeysDeleted: 1,
    })
  })

  it('purges feature access scoped to the user with the same db', async () => {
    const db = createDb([])
    const storage = createStorage()
    const logger = { set: vi.fn() }

    stubBindings(db, storage)

    const { purgeUserData } = await importPurgeUserData()

    await purgeUserData({ userId: 42, logger })

    expect(mocks.purgeUserFeatureAccess).toHaveBeenCalledTimes(1)
    expect(mocks.purgeUserFeatureAccess).toHaveBeenCalledWith(42, db)
    expect(logger.set).toHaveBeenCalledWith(expect.objectContaining({
      attributes: {
        accountPurge: expect.objectContaining(featureAccessCounts),
      },
    }))
  })

  it('purges legal notice opt-outs with the same db', async () => {
    const db = createDb([])
    const storage = createStorage()
    const logger = { set: vi.fn() }

    stubBindings(db, storage)

    const { purgeUserData } = await importPurgeUserData()

    await purgeUserData({ userId: 42, logger })

    expect(mocks.purgeUserLegalNoticeData).toHaveBeenCalledWith(42, db)
    expect(logger.set).toHaveBeenCalledWith(expect.objectContaining({
      attributes: {
        accountPurge: expect.objectContaining(legalNoticePurgeCounts),
      },
    }))
  })

  it('rethrows a legal notice purge failure so the deletion aborts', async () => {
    const db = createDb([])
    const storage = createStorage()
    const logger = { set: vi.fn() }

    mocks.purgeUserLegalNoticeData.mockRejectedValueOnce(
      new Error('d1 unavailable'),
    )
    stubBindings(db, storage)

    const { purgeUserData } = await importPurgeUserData()

    await expect(purgeUserData({ userId: 1, logger })).rejects.toThrow(
      'd1 unavailable',
    )
    expect(mocks.purgeUserFeatureAccess).not.toHaveBeenCalled()
    expect(logger.set).toHaveBeenCalledWith(expect.objectContaining({
      accountPurge: expect.objectContaining({
        phase: 'legal-notice-purge',
        userId: 1,
      }),
    }))
  })

  it('rethrows a feature access failure so the deletion aborts', async () => {
    const db = createDb([])
    const storage = createStorage()
    const logger = { set: vi.fn() }

    mocks.purgeUserFeatureAccess.mockRejectedValueOnce(
      new Error('d1 unavailable'),
    )
    stubBindings(db, storage)

    const { purgeUserData } = await importPurgeUserData()

    await expect(purgeUserData({ userId: 1, logger })).rejects.toThrow(
      'd1 unavailable',
    )
    expect(logger.set).toHaveBeenCalledWith(expect.objectContaining({
      accountPurge: expect.objectContaining({
        phase: 'feature-access-purge',
        userId: 1,
      }),
    }))
  })

  it('keeps feature access rows when an earlier step aborts', async () => {
    const db = createDb([], ['token-a'])
    const storage = createStorage()
    const kv = createKv()

    kv.delete.mockImplementation(async (key: string) => {
      if (key.startsWith('auth:')) {
        throw new Error('kv unavailable')
      }
    })
    stubBindings(db, storage, kv)

    const { purgeUserData } = await importPurgeUserData()

    await expect(purgeUserData({
      userId: 1,
      logger: { set: vi.fn() },
    })).rejects.toThrow('kv unavailable')
    expect(mocks.purgeUserFeatureAccess).not.toHaveBeenCalled()
  })

  it('rethrows an R2 failure so the account deletion aborts', async () => {
    const db = createDb(['users/1/a.png'])
    const storage = createStorage()
    const logger = { set: vi.fn() }

    storage.delete.mockRejectedValueOnce(new Error('r2 unavailable'))
    stubBindings(db, storage)

    const { purgeUserData } = await importPurgeUserData()

    await expect(purgeUserData({ userId: 1, logger })).rejects.toThrow(
      'r2 unavailable',
    )
    expect(db.delete).toHaveBeenCalledTimes(2)
    expect(mocks.purgeUserFeatureAccess).not.toHaveBeenCalled()
    expect(logger.set).toHaveBeenCalledWith(expect.objectContaining({
      accountPurge: expect.objectContaining({
        phase: 'r2-delete',
        userId: 1,
      }),
    }))
  })
})
