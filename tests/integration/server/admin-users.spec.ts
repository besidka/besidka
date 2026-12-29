import { useRuntimeConfig } from '#app/nuxt'
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import { eq } from 'drizzle-orm'
import type { FeatureAdminContext } from '~~/server/utils/features/admin'
import { STORAGE_PLAN_PRESETS } from '#shared/utils/storage-plan'
import * as schema from '~~/server/db/schema'
import {
  getAdminUserDetail,
  listAdminUsers,
} from '~~/server/utils/admin/users-queries'
import {
  extendUserFileExpiry,
  setUserStoragePlan,
} from '~~/server/utils/admin/user-storage-plan'
import { withProviderUserId } from '~~/server/utils/site/provider-user-id'
import {
  createMemoryExtractionTestDb,
  seedChat,
  seedProject,
} from '../../setup/helpers/memory-extraction-db'
import type {
  MemoryExtractionTestDb,
} from '../../setup/helpers/memory-extraction-db'

const NOW = new Date('2026-12-14T12:00:00.000Z')
const DAY_SECONDS = 24 * 60 * 60
const GIBIBYTE = 1024 * 1024 * 1024
const CONFIG = {
  adminEmails: 'owner@example.test',
  hardMaxStorageBytes: GIBIBYTE,
}

function daysAgo(days: number): Date {
  return new Date(NOW.getTime() - days * DAY_SECONDS * 1000)
}

function daysAfter(from: Date, days: number): Date {
  return new Date(from.getTime() + days * DAY_SECONDS * 1000)
}

describe('admin users', () => {
  let testDb: MemoryExtractionTestDb
  const kvDelete = vi.fn()
  const logger = { set: vi.fn() }

  function buildContext(): FeatureAdminContext {
    return {
      db: testDb.db,
      kv: { get: vi.fn(), put: vi.fn(), delete: vi.fn() },
      actor: { userId: 1, kind: 'ui' },
      rolloutEnabled: false,
      logger,
      now: NOW,
    } as unknown as FeatureAdminContext
  }

  async function insertUser(input: {
    email: string
    name?: string
    emailVerified?: boolean
    createdAt?: Date
  }): Promise<number> {
    const [user] = await testDb.db.insert(schema.users).values({
      name: input.name ?? input.email.split('@')[0]!,
      email: input.email,
      emailVerified: input.emailVerified ?? true,
      createdAt: input.createdAt ?? daysAgo(10),
      updatedAt: input.createdAt ?? daysAgo(10),
    }).returning({ id: schema.users.id })

    return user!.id
  }

  let fileSequence = 0

  async function insertFile(userId: number, input: {
    createdAt: Date
    expiresAt: Date | null
    source?: 'upload' | 'avatar'
  }): Promise<string> {
    fileSequence += 1

    const storageKey = `files/${userId}/${fileSequence}`

    await testDb.db.insert(schema.files).values({
      userId,
      storageKey,
      name: `file-${fileSequence}.txt`,
      size: 100,
      type: 'text/plain',
      source: input.source ?? 'upload',
      createdAt: input.createdAt,
      updatedAt: input.createdAt,
      expiresAt: input.expiresAt,
    })

    return storageKey
  }

  async function readExpiry(storageKey: string) {
    const [file] = await testDb.db
      .select({ expiresAt: schema.files.expiresAt })
      .from(schema.files)
      .where(eq(schema.files.storageKey, storageKey))

    return file?.expiresAt ?? null
  }

  async function setPlan(
    userId: number,
    input: Parameters<typeof setUserStoragePlan>[3],
    hardMax = GIBIBYTE,
  ) {
    return await setUserStoragePlan(
      buildContext(),
      testDb.db,
      userId,
      input,
      hardMax,
    )
  }

  beforeEach(() => {
    testDb = createMemoryExtractionTestDb()
    vi.stubGlobal('useDb', () => testDb.db)
    vi.stubGlobal('useKV', () => ({ delete: kvDelete }))
    kvDelete.mockClear()
    logger.set.mockClear()
  })

  afterEach(() => {
    vi.unstubAllGlobals()
    testDb.close()
  })

  describe('list', () => {
    it('finds an account by the name that a provider has for it', async () => {
      Object.assign(useRuntimeConfig(), { encryptionKey: 'made-up' })

      const userId = await insertUser({ email: 'one@example.test' })

      await insertUser({ email: 'two@example.test' })

      const { providerOptions } = await withProviderUserId(
        'openai',
        userId,
        { prompt: [] },
      )
      const name = String(providerOptions!.openai!.safetyIdentifier)

      const read = async (query: string) => {
        return (await listAdminUsers(testDb.db, { page: 1, query }, CONFIG))
          .users.map(({ id }) => id)
      }

      expect(await read(` ${name} `)).toEqual([userId])
      expect(await read(`user_${'0'.repeat(40)}`)).toEqual([])
    })

    it('pages accounts newest first with a live total', async () => {
      const ids: number[] = []

      for (let index = 0; index < 27; index++) {
        ids.push(await insertUser({ email: `user-${index}@example.test` }))
      }

      const first = await listAdminUsers(testDb.db, { page: 1 }, CONFIG)
      const second = await listAdminUsers(testDb.db, { page: 2 }, CONFIG)

      expect(first.total).toBe(27)
      expect(first.pageCount).toBe(2)
      expect(first.users).toHaveLength(25)
      expect(first.users[0]?.id).toBe(ids.at(-1))
      expect(second.users.map(user => user.id)).toEqual([ids[1], ids[0]])
    })

    it('finds accounts by email, name or exact id', async () => {
      const anna = await insertUser({
        email: 'anna@example.test',
        name: 'Anna K',
      })
      await insertUser({ email: 'bob@example.test', name: 'Bob' })

      const byEmail = await listAdminUsers(testDb.db, {
        page: 1,
        query: 'ANNA@',
      }, CONFIG)
      const byName = await listAdminUsers(testDb.db, {
        page: 1,
        query: 'na k',
      }, CONFIG)
      const byId = await listAdminUsers(testDb.db, {
        page: 1,
        query: String(anna),
      }, CONFIG)

      expect(byEmail.users.map(user => user.id)).toEqual([anna])
      expect(byName.users.map(user => user.id)).toEqual([anna])
      expect(byId.users.map(user => user.id)).toContain(anna)
    })

    it('treats LIKE wildcards in the search as plain text', async () => {
      await insertUser({ email: 'plain@example.test' })
      const underscored = await insertUser({ email: 'a_b@example.test' })

      const percent = await listAdminUsers(testDb.db, {
        page: 1,
        query: '%',
      }, CONFIG)
      const underscore = await listAdminUsers(testDb.db, {
        page: 1,
        query: '_',
      }, CONFIG)

      expect(percent.total).toBe(0)
      expect(underscore.users.map(user => user.id)).toEqual([underscored])
    })

    it('shows the plan, roles and the env admin mark', async () => {
      const owner = await insertUser({ email: 'owner@example.test' })
      const vip = await insertUser({ email: 'vip@example.test' })

      await testDb.db.insert(schema.storages).values({
        userId: vip,
        tier: 'vip',
      })
      await testDb.db.insert(schema.userRoles).values({
        userId: vip,
        role: 'tester',
      } as never)

      const list = await listAdminUsers(testDb.db, { page: 1 }, CONFIG)
      const ownerRow = list.users.find(user => user.id === owner)
      const vipRow = list.users.find(user => user.id === vip)

      expect(ownerRow).toMatchObject({ tier: 'free', isEnvAdmin: true })
      expect(vipRow).toMatchObject({ tier: 'vip', isEnvAdmin: false })
      expect(vipRow?.roles.map(role => role.role)).toEqual(['tester'])
    })
  })

  describe('detail', () => {
    it('returns null for an unknown account', async () => {
      expect(await getAdminUserDetail(testDb.db, 999, CONFIG, NOW))
        .toBeNull()
    })

    it('reads the Free defaults without writing a storage row', async () => {
      const userId = await insertUser({ email: 'new@example.test' })
      const detail = await getAdminUserDetail(testDb.db, userId, CONFIG, NOW)
      const rows = await testDb.db
        .select({ id: schema.storages.id })
        .from(schema.storages)
        .where(eq(schema.storages.userId, userId))

      expect(detail?.storage).toMatchObject({
        hasRow: false,
        plan: STORAGE_PLAN_PRESETS.free,
        updatedAt: null,
        hardMaxStorageBytes: GIBIBYTE,
      })
      expect(rows).toHaveLength(0)
    })

    it('counts chats and projects and reads legal state', async () => {
      const userId = await insertUser({ email: 'busy@example.test' })
      const otherId = await insertUser({ email: 'other@example.test' })
      const projectId = await seedProject(testDb.db, userId)

      await seedChat(testDb.db, userId)
      await seedChat(testDb.db, userId, { projectId } as never)
      await seedChat(testDb.db, otherId)
      await testDb.db.insert(schema.legalNoticeEmailOptOuts).values({
        userId,
        source: 'admin',
        createdBy: 1,
        createdAt: daysAgo(2),
      })
      await testDb.db.insert(schema.legalNoticeDeliveries).values({
        userId,
        noticeId: '2026-12-feedback',
        status: 'sent',
        attempts: 1,
        sentAt: daysAgo(3),
      } as never)

      const detail = await getAdminUserDetail(testDb.db, userId, CONFIG, NOW)

      expect(detail?.counts).toMatchObject({
        chats: 2,
        chatsInProjects: 1,
        projects: 1,
      })
      expect(detail?.legal).toEqual({
        emailOptOutDay: '2026-12-12',
        dismissedNoticeIds: [],
        noticeEmails: [{
          noticeId: '2026-12-feedback',
          status: 'sent',
          day: '2026-12-11',
        }],
      })
    })
  })

  describe('storage plan', () => {
    it('creates the row with an audit entry and clears the caches', async () => {
      const userId = await insertUser({ email: 'grow@example.test' })

      const result = await setPlan(userId, {
        ...STORAGE_PLAN_PRESETS.vip,
        expectedUpdatedAt: null,
      }, GIBIBYTE)
      const [row] = await testDb.db
        .select()
        .from(schema.storages)
        .where(eq(schema.storages.userId, userId))
      const audit = await testDb.db
        .select({
          action: schema.featureAuditLog.action,
          targetUserId: schema.featureAuditLog.targetUserId,
        })
        .from(schema.featureAuditLog)

      expect(result.changed).toBe(true)
      expect(row).toMatchObject({
        tier: 'vip',
        storage: STORAGE_PLAN_PRESETS.vip.storageBytes,
        imageTransformLimitTotal: 100,
        imageTransformUsedTotal: 0,
      })
      expect(audit).toEqual([{
        action: 'storage-plan.set',
        targetUserId: userId,
      }])
      expect(kvDelete).toHaveBeenCalledWith(`storage-stats:${userId}`)
      expect(logger.set).toHaveBeenCalledWith(expect.objectContaining({
        attributes: expect.objectContaining({
          featureAccess: expect.objectContaining({
            action: 'storage-plan.set',
            targetUserId: userId,
          }),
        }),
      }))
    })

    it('refuses a stale form and a value above the hard cap', async () => {
      const userId = await insertUser({ email: 'stale@example.test' })

      await testDb.db.insert(schema.storages).values({
        userId,
        updatedAt: daysAgo(1),
      })

      await expect(setUserStoragePlan(buildContext(), testDb.db, userId, {
        ...STORAGE_PLAN_PRESETS.vip,
        expectedUpdatedAt: null,
      }, GIBIBYTE)).rejects.toMatchObject({ status: 409 })
      await expect(setUserStoragePlan(buildContext(), testDb.db, userId, {
        ...STORAGE_PLAN_PRESETS.free,
        storageBytes: GIBIBYTE + 1,
        expectedUpdatedAt: null,
      }, GIBIBYTE)).rejects.toMatchObject({ status: 400 })
      await expect(setUserStoragePlan(buildContext(), testDb.db, 999, {
        ...STORAGE_PLAN_PRESETS.free,
        expectedUpdatedAt: null,
      }, GIBIBYTE)).rejects.toMatchObject({ status: 404 })
    })

    it('writes nothing when the plan did not change', async () => {
      const userId = await insertUser({ email: 'same@example.test' })
      const updatedAt = daysAgo(1)

      await testDb.db.insert(schema.storages).values({ userId, updatedAt })

      const result = await setPlan(userId, {
        ...STORAGE_PLAN_PRESETS.free,
        expectedUpdatedAt: Math.floor(updatedAt.getTime() / 1000),
      }, GIBIBYTE)
      const audit = await testDb.db
        .select({ id: schema.featureAuditLog.id })
        .from(schema.featureAuditLog)

      expect(result).toEqual({ changed: false, filesUpdated: 0 })
      expect(audit).toHaveLength(0)
      expect(kvDelete).not.toHaveBeenCalled()
    })

    it('lets files live forever after an upgrade to VIP', async () => {
      const userId = await insertUser({ email: 'upgrade@example.test' })
      const createdAt = daysAgo(5)
      const upload = await insertFile(userId, {
        createdAt,
        expiresAt: daysAfter(createdAt, 30),
      })
      const avatar = await insertFile(userId, {
        createdAt,
        expiresAt: daysAfter(createdAt, 30),
        source: 'avatar',
      })

      const result = await setPlan(userId, {
        ...STORAGE_PLAN_PRESETS.vip,
        expectedUpdatedAt: null,
      }, GIBIBYTE)

      expect(result.filesUpdated).toBe(1)
      expect(await readExpiry(upload)).toBeNull()
      expect(await readExpiry(avatar)).not.toBeNull()
    })

    it('never shortens the life of existing files', async () => {
      const userId = await insertUser({ email: 'downgrade@example.test' })
      const createdAt = daysAgo(5)
      const updatedAt = daysAgo(1)
      const forever = await insertFile(userId, { createdAt, expiresAt: null })

      await testDb.db.insert(schema.storages).values({
        userId,
        tier: 'vip',
        fileRetentionDays: null,
        updatedAt,
      })

      const result = await setPlan(userId, {
        ...STORAGE_PLAN_PRESETS.free,
        fileRetentionDays: 7,
        expectedUpdatedAt: Math.floor(updatedAt.getTime() / 1000),
      }, GIBIBYTE)

      expect(result).toEqual({ changed: true, filesUpdated: 0 })
      expect(await readExpiry(forever)).toBeNull()
    })

    it('moves an expiry later only where the new days reach further', async () => {
      const userId = await insertUser({ email: 'longer@example.test' })
      const createdAt = daysAgo(5)
      const short = await insertFile(userId, {
        createdAt,
        expiresAt: daysAfter(createdAt, 30),
      })
      const long = await insertFile(userId, {
        createdAt,
        expiresAt: daysAfter(createdAt, 120),
      })

      const updated = await extendUserFileExpiry(testDb.db, userId, 60)

      expect(updated).toBe(1)
      expect((await readExpiry(short))?.getTime())
        .toBe(daysAfter(createdAt, 60).getTime())
      expect((await readExpiry(long))?.getTime())
        .toBe(daysAfter(createdAt, 120).getTime())
    })

    it('refuses a save when the row changed after it was read', async () => {
      const userId = await insertUser({ email: 'race@example.test' })
      const updatedAt = daysAgo(1)

      await testDb.db.insert(schema.storages).values({ userId, updatedAt })

      const realDb = testDb.db
      const racingDb = new Proxy(realDb, {
        get(target, property, receiver) {
          if (property === 'batch') {
            return async (items: Parameters<typeof realDb.batch>[0]) => {
              await realDb
                .update(schema.storages)
                .set({ storage: 5 * 1024 * 1024 })
                .where(eq(schema.storages.userId, userId))

              return await realDb.batch(items)
            }
          }

          const value = Reflect.get(target, property, receiver)

          return typeof value === 'function' ? value.bind(target) : value
        },
      })

      await expect(setUserStoragePlan(buildContext(), racingDb, userId, {
        ...STORAGE_PLAN_PRESETS.vip,
        expectedUpdatedAt: Math.floor(updatedAt.getTime() / 1000),
      }, GIBIBYTE)).rejects.toMatchObject({ status: 409 })

      const [row] = await realDb
        .select({
          tier: schema.storages.tier,
          storage: schema.storages.storage,
        })
        .from(schema.storages)
        .where(eq(schema.storages.userId, userId))
      const audit = await realDb
        .select({ id: schema.featureAuditLog.id })
        .from(schema.featureAuditLog)

      expect(row).toEqual({ tier: 'free', storage: 5 * 1024 * 1024 })
      expect(audit).toHaveLength(0)
      expect(kvDelete).not.toHaveBeenCalled()
    })

    it('keeps or lowers a plan set above the cap by hand', async () => {
      const userId = await insertUser({ email: 'big@example.test' })
      const updatedAt = daysAgo(1)

      await testDb.db.insert(schema.storages).values({
        userId,
        tier: 'vip',
        storage: 2 * GIBIBYTE,
        fileRetentionDays: null,
        updatedAt,
      })

      const expectedUpdatedAt = Math.floor(updatedAt.getTime() / 1000)

      await expect(setPlan(userId, {
        ...STORAGE_PLAN_PRESETS.vip,
        storageBytes: 3 * GIBIBYTE,
        expectedUpdatedAt,
      })).rejects.toMatchObject({ status: 400 })

      const result = await setPlan(userId, {
        ...STORAGE_PLAN_PRESETS.vip,
        storageBytes: 2 * GIBIBYTE,
        maxFilesPerMessage: 30,
        expectedUpdatedAt,
      })
      const audit = await testDb.db
        .select({ after: schema.featureAuditLog.after })
        .from(schema.featureAuditLog)

      expect(result.changed).toBe(true)
      expect(audit).toEqual([{
        after: expect.objectContaining({
          userId,
          storage: 2 * GIBIBYTE,
          maxFilesPerMessage: 30,
        }),
      }])
    })

    it('reads a Free row without days as 30 days', async () => {
      const userId = await insertUser({ email: 'legacy@example.test' })
      const updatedAt = daysAgo(1)
      const createdAt = daysAgo(5)
      const upload = await insertFile(userId, {
        createdAt,
        expiresAt: daysAfter(createdAt, 30),
      })

      await testDb.db.insert(schema.storages).values({
        userId,
        fileRetentionDays: null,
        updatedAt,
      })

      const result = await setPlan(userId, {
        ...STORAGE_PLAN_PRESETS.vip,
        expectedUpdatedAt: Math.floor(updatedAt.getTime() / 1000),
      })

      expect(result.filesUpdated).toBe(1)
      expect(await readExpiry(upload)).toBeNull()
    })
  })
})
