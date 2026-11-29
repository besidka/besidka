import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import { and, eq } from 'drizzle-orm'
import { GOOGLE_SCOPES } from '#shared/utils/google-scopes'
import * as schema from '~~/server/db/schema'
import {
  GOOGLE_BYO_GATE_SWEEP_CURSOR_KEY,
} from '~~/server/utils/google/byo-sweep'
import {
  createMemoryExtractionTestDb,
  seedUser,
} from '../../setup/helpers/memory-extraction-db'
import type {
  MemoryExtractionTestDb,
} from '../../setup/helpers/memory-extraction-db'
import {
  createFakeConnectorKv,
  fakeDecrypt,
  fakeEncrypt,
} from '../../setup/helpers/connectors-oauth'
import type { FakeConnectorKv } from '../../setup/helpers/connectors-oauth'
import {
  createFakeBucket,
  createFakeGoogle,
  GOOGLE_SUBJECT,
  seedGoogleByoAccess,
} from '../../setup/helpers/google-connections'
import type {
  FakeBucket,
  FakeGoogle,
} from '../../setup/helpers/google-connections'

const PAGE_LIMIT = 3
const USER_COUNT = 7

vi.mock('~~/server/utils/custom-db-types', async () => {
  const { skillPublicIdMockFactory } = await import(
    '../../setup/helpers/skills-public-id-mock'
  )

  return await skillPublicIdMockFactory()
})

vi.mock('~~/server/api/v1/storage/index.get', () => ({
  invalidateStorageCache: vi.fn(async () => undefined),
}))

describe('Google own client gate sweep paging', () => {
  let testDb: MemoryExtractionTestDb
  let kv: FakeConnectorKv
  let bucket: FakeBucket
  let google: FakeGoogle
  let userIds: number[]

  async function seedByoConnection(userId: number) {
    const { saveGoogleConnection } = await import(
      '~~/server/utils/google/tokens'
    )

    await saveGoogleConnection(testDb.db, {
      userId,
      clientMode: 'byo',
      subject: `${GOOGLE_SUBJECT}-${userId}`,
      email: `user-${userId}@example.test`,
      scopes: ['openid', GOOGLE_SCOPES.driveReadonly],
      accessToken: 'byo-access-token',
      accessTokenExpiresAt: new Date(Date.now() + 3_600_000),
      refreshToken: `refresh-${userId}`,
    })
  }

  async function hasConnection(userId: number) {
    const [row] = await testDb.db
      .select({ id: schema.googleConnections.id })
      .from(schema.googleConnections)
      .where(and(
        eq(schema.googleConnections.userId, userId),
        eq(schema.googleConnections.clientMode, 'byo'),
      ))

    return !!row
  }

  async function sweep() {
    const { endUngatedGoogleByoConnections } = await import(
      '~~/server/utils/google/byo-sweep'
    )

    return await endUngatedGoogleByoConnections({
      db: testDb.db,
      kv: kv as never,
      logger: { set: vi.fn() },
      storage: bucket,
      fetchOptions: { fetchImpl: google.fetch },
      limit: PAGE_LIMIT,
    })
  }

  beforeEach(async () => {
    testDb = createMemoryExtractionTestDb()
    kv = createFakeConnectorKv()
    bucket = createFakeBucket()
    google = createFakeGoogle()
    userIds = []
    vi.stubGlobal('useDb', () => testDb.db)
    vi.stubGlobal('useKV', () => kv)
    vi.stubGlobal('useFileStorage', () => bucket)
    vi.stubGlobal('useEncryptText', async (plain: string) => fakeEncrypt(plain))
    vi.stubGlobal('useDecryptText', async (cipher: string) => {
      return fakeDecrypt(cipher)
    })

    for (let index = 0; index < USER_COUNT; index += 1) {
      const userId = await seedUser(testDb.db)
      const isUngated = index === USER_COUNT - 1

      userIds.push(userId)

      if (!isUngated) {
        await seedGoogleByoAccess(testDb.db, userId)
      }

      await seedByoConnection(userId)
    }
  })

  afterEach(() => {
    testDb.close()
    vi.unstubAllGlobals()
  })

  it('ends an ungated row beyond the first page within the expected runs',
    async () => {
      const ungatedUserId = userIds[USER_COUNT - 1]!

      expect(await sweep()).toEqual({ checked: 3, ended: 0, failed: 0 })
      expect(await hasConnection(ungatedUserId)).toBe(true)
      expect(await kv.get(GOOGLE_BYO_GATE_SWEEP_CURSOR_KEY)).not.toBeNull()

      expect(await sweep()).toEqual({ checked: 3, ended: 0, failed: 0 })
      expect(await hasConnection(ungatedUserId)).toBe(true)

      expect(await sweep()).toEqual({ checked: 1, ended: 1, failed: 0 })
      expect(await hasConnection(ungatedUserId)).toBe(false)

      for (const userId of userIds.slice(0, -1)) {
        expect(await hasConnection(userId)).toBe(true)
      }
    })

  it('wraps to the first page after the last one', async () => {
    await sweep()
    await sweep()
    await sweep()

    expect(await kv.get(GOOGLE_BYO_GATE_SWEEP_CURSOR_KEY)).toBe('0')
    expect(await sweep()).toEqual({ checked: 3, ended: 0, failed: 0 })
  })

  it('starts from the beginning when the cursor is past every row',
    async () => {
      await kv.put(GOOGLE_BYO_GATE_SWEEP_CURSOR_KEY, '999999')

      expect(await sweep()).toEqual({ checked: 3, ended: 0, failed: 0 })
    })
})
