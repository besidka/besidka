import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import { ARTIFACT_MAX_VERSIONS } from '#shared/utils/artifacts'
import {
  createMemoryExtractionTestDb,
  seedUser,
} from '../../../../setup/helpers/memory-extraction-db'
import type {
  MemoryExtractionTestDb,
} from '../../../../setup/helpers/memory-extraction-db'
import { createMemoryBlobStore } from '../../../../setup/helpers/artifacts-store'
import type { MemoryBlobStore } from '../../../../setup/helpers/artifacts-store'

const invalidateStorageCache = vi.hoisted(() => vi.fn())

vi.mock('~~/server/utils/custom-db-types', async () => {
  const { publicIdMockFactory } = await import(
    '../../../../setup/helpers/public-id-mock'
  )

  return await publicIdMockFactory()
})

vi.mock('~~/server/api/v1/storage/index.get', async (importOriginal) => {
  return {
    ...await importOriginal<
      typeof import('~~/server/api/v1/storage/index.get')
    >(),
    invalidateStorageCache,
  }
})

const {
  appendArtifactVersion,
  createArtifact,
  decodeArtifactId,
  readArtifactVersion,
} = await import('~~/server/utils/artifacts/store')
const { deleteArtifactVersion } = await import(
  '~~/server/utils/artifacts/delete-version'
)
const { getArtifactDetail } = await import(
  '~~/server/utils/artifacts/queries'
)

const NOW = new Date('2026-12-26T12:00:00Z')
const NOW_SECONDS = NOW.getTime() / 1000

describe('deleteArtifactVersion', () => {
  let testDb: MemoryExtractionTestDb
  let storage: MemoryBlobStore
  let userId: number
  let artifactId: string
  let internalId: number

  beforeEach(async () => {
    testDb = createMemoryExtractionTestDb()
    storage = createMemoryBlobStore()
    userId = await seedUser(testDb.db, null)
    artifactId = (await createArtifact({
      db: testDb.db,
      storage,
      userId,
      kind: 'html',
      title: 'Quiz',
      content: 'v1',
      createdVia: 'chat',
      createdBy: 'model',
    })).artifactId
    internalId = decodeArtifactId(artifactId)!
    await append('v2.')
    await append('v3..')
    invalidateStorageCache.mockClear()
  })

  afterEach(() => {
    testDb.close()
  })

  function append(content: string) {
    return appendArtifactVersion({
      db: testDb.db,
      storage,
      userId,
      artifactId,
      content,
      createdBy: 'model',
    })
  }

  function remove(version: number, overrides: { userId?: number } = {}) {
    return deleteArtifactVersion({
      db: testDb.db,
      storage,
      userId,
      artifactId,
      version,
      now: NOW,
      ...overrides,
    })
  }

  function read(version?: number) {
    return readArtifactVersion({
      db: testDb.db,
      storage,
      userId,
      artifactId,
      version,
    })
  }

  function readArtifactRow() {
    return testDb.sqlite.prepare('select * from artifacts where id = ?')
      .get(internalId) as Record<string, unknown>
  }

  function readVersionNumbers() {
    return (testDb.sqlite.prepare(
      'select version from artifact_versions where artifact_id = ? '
      + 'order by version',
    ).all(internalId) as Array<{ version: number }>).map(row => row.version)
  }

  function setArtifact(assignment: string) {
    testDb.sqlite.prepare(`update artifacts set ${assignment} where id = ?`)
      .run(internalId)
  }

  function insertShare(input: {
    hash: string
    pinnedVersion: number | null
    expiresAt?: number | null
    revokedAt?: number | null
  }) {
    testDb.sqlite.prepare(
      'insert into artifact_shares (artifact_id, user_id, token_hash, '
      + 'token_encrypted, pinned_version, expires_at, revoked_at, '
      + 'created_via, created_at, updated_at, bridge_allowed, '
      + 'storage_allowed) values (?, ?, ?, ?, ?, ?, ?, ?, 1, 1, 0, 0)',
    ).run(
      internalId,
      userId,
      input.hash,
      'encrypted',
      input.pinnedVersion,
      input.expiresAt ?? null,
      input.revokedAt ?? null,
      'ui',
    )
  }

  function readRevokedShares() {
    return (testDb.sqlite.prepare(
      'select token_hash from artifact_shares '
      + 'where revoked_at = ? order by token_hash',
    ).all(NOW_SECONDS) as Array<{ token_hash: string }>)
      .map(row => row.token_hash)
  }

  it('deletes an older version and keeps the others with their numbers',
    async () => {
      await expect(remove(2)).resolves.toEqual({
        artifactId,
        deletedVersion: 2,
        currentVersion: 3,
        revokedShares: 0,
      })

      expect(readVersionNumbers()).toEqual([1, 3])
      expect([...storage.objects.values()]).toEqual(['v1', 'v3..'])
      expect(readArtifactRow()).toMatchObject({
        current_version: 3,
        last_version: 3,
        total_bytes: 6,
        title: 'Quiz',
      })
      expect(invalidateStorageCache).toHaveBeenCalledWith(userId, undefined)
    })

  it('makes the previous version current after the newest one goes',
    async () => {
      await expect(remove(3)).resolves.toMatchObject({ currentVersion: 2 })
      await expect(read()).resolves.toMatchObject({
        version: 2,
        content: 'v2.',
      })
    })

  it('skips a gap when the version before the newest is gone too',
    async () => {
      await remove(2)

      await expect(remove(3)).resolves.toMatchObject({ currentVersion: 1 })
    })

  it('never gives the number of a deleted version to a new one', async () => {
    await remove(3)

    await expect(append('v4')).resolves.toMatchObject({ version: 4 })
    await expect(read(3)).rejects.toMatchObject({
      status: 410,
      code: 'artifact_version_deleted',
    })
    expect(readVersionNumbers()).toEqual([1, 2, 4])

    await remove(4)

    await expect(append('v5')).resolves.toMatchObject({ version: 5 })
  })

  it('counts deleted versions toward the version cap', async () => {
    testDb.sqlite.prepare(
      'update artifact_versions set version = ? '
      + 'where artifact_id = ? and version = 3',
    ).run(ARTIFACT_MAX_VERSIONS, internalId)
    setArtifact(`current_version = ${ARTIFACT_MAX_VERSIONS}`)

    await remove(ARTIFACT_MAX_VERSIONS)

    await expect(append('one more')).rejects.toMatchObject({ status: 409 })
  })

  it('lists the deleted versions in the detail', async () => {
    insertShare({ hash: 'pinned', pinnedVersion: 1 })
    insertShare({ hash: 'latest', pinnedVersion: null })
    insertShare({ hash: 'gone', pinnedVersion: 1, revokedAt: 1 })
    await remove(3)

    const detail = await getArtifactDetail({
      db: testDb.db,
      userId,
      artifactId,
      now: NOW,
    })

    expect(detail).toMatchObject({
      currentVersion: 2,
      versionCount: 2,
      deletedVersions: [3],
      versions: [
        { version: 1, activePinnedShareCount: 1 },
        { version: 2, activePinnedShareCount: 0 },
      ],
    })
  })

  it('revokes only the active links pinned to the deleted version',
    async () => {
      insertShare({ hash: 'a-pinned', pinnedVersion: 2 })
      insertShare({ hash: 'b-other', pinnedVersion: 1 })
      insertShare({ hash: 'c-latest', pinnedVersion: null })
      insertShare({
        hash: 'd-expired',
        pinnedVersion: 2,
        expiresAt: NOW_SECONDS - 1,
      })

      await expect(remove(2)).resolves.toMatchObject({ revokedShares: 1 })
      expect(readRevokedShares()).toEqual(['a-pinned'])
    })

  it('refuses the only version left and keeps its file', async () => {
    await remove(1)
    await remove(2)

    await expect(remove(3)).rejects.toMatchObject({
      status: 409,
      code: 'artifact_last_version',
    })
    expect(readVersionNumbers()).toEqual([3])
    expect(storage.objects.size).toBe(1)
  })

  it('answers 410 for a version deleted before and 404 for an unknown one',
    async () => {
      await remove(2)

      await expect(remove(2)).rejects.toMatchObject({ status: 410 })
      await expect(remove(4)).rejects.toMatchObject({ status: 404 })
    })

  it('answers 404 for another user and a forged id', async () => {
    const strangerId = await seedUser(testDb.db, null)

    await expect(remove(2, { userId: strangerId }))
      .rejects.toMatchObject({ status: 404 })
    await expect(deleteArtifactVersion({
      db: testDb.db,
      storage,
      userId,
      artifactId: 'nope',
      version: 1,
    })).rejects.toMatchObject({ status: 404 })
    expect(readVersionNumbers()).toEqual([1, 2, 3])
  })

  it('refuses a taken-down artifact and one on legal hold', async () => {
    setArtifact(`legal_hold_until = ${NOW_SECONDS + 60}`)

    await expect(remove(2)).rejects.toMatchObject({
      status: 409,
      code: 'artifact_legal_hold',
    })

    setArtifact(`legal_hold_until = ${NOW_SECONDS - 60}, takedown_at = 1`)

    await expect(remove(2)).rejects.toMatchObject({ status: 451 })
    expect(storage.objects.size).toBe(3)
  })

  it('retries the file once and then brings the version back', async () => {
    vi.mocked(storage.delete)
      .mockRejectedValueOnce(new Error('R2 down'))
      .mockRejectedValueOnce(new Error('R2 down'))
    insertShare({ hash: 'pinned', pinnedVersion: 3 })

    await expect(remove(3)).rejects.toMatchObject({ status: 503 })
    expect(readVersionNumbers()).toEqual([1, 2, 3])
    expect(readArtifactRow()).toMatchObject({
      current_version: 3,
      total_bytes: 9,
    })
    expect(readRevokedShares()).toEqual([])
    await expect(read(3)).resolves.toMatchObject({ content: 'v3..' })

    vi.mocked(storage.delete).mockRejectedValueOnce(new Error('R2 down'))

    await expect(remove(3)).resolves.toMatchObject({ currentVersion: 2 })
    expect(storage.objects.size).toBe(2)
  })

  it('leaves one version when all are deleted at the same time', async () => {
    const results = await Promise.allSettled([remove(1), remove(2), remove(3)])
    const kept = readVersionNumbers()

    expect(kept).toHaveLength(1)
    expect(results.filter(result => result.status === 'fulfilled'))
      .toHaveLength(2)
    expect(readArtifactRow().current_version).toBe(kept[0])
    await expect(read()).resolves.toMatchObject({ version: kept[0] })
  })
})
