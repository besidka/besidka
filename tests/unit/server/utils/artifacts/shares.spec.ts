import { createHash } from 'node:crypto'
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import {
  ARTIFACT_SHARE_CREATE_LIMIT,
  ARTIFACT_SHARE_DAILY_LIMIT_CODE,
  ARTIFACT_SHARE_USER_LIMIT_CODE,
  ARTIFACT_SHARE_USER_MAX_ACTIVE,
} from '#shared/utils/artifact-share-policy'
import {
  ARTIFACT_SHARE_GOOGLE_DATA_CODE,
  ARTIFACT_SHARE_MAX_ACTIVE,
} from '#shared/utils/artifacts'
import * as schema from '~~/server/db/schema'
import {
  createMemoryExtractionTestDb,
  seedUser,
} from '../../../../setup/helpers/memory-extraction-db'
import type {
  MemoryExtractionTestDb,
} from '../../../../setup/helpers/memory-extraction-db'
import { createMemoryBlobStore } from '../../../../setup/helpers/artifacts-store'
import type { MemoryBlobStore } from '../../../../setup/helpers/artifacts-store'

vi.mock('~~/server/utils/custom-db-types', async () => {
  const { publicIdMockFactory } = await import(
    '../../../../setup/helpers/public-id-mock'
  )

  return await publicIdMockFactory()
})

vi.mock('~~/server/utils/encryption', () => ({
  useEncryptText: async (plain: string) => `enc:${plain}`,
  useDecryptText: async (encrypted: string) => encrypted.slice(4),
}))

const { appendArtifactVersion, createArtifact } = await import(
  '~~/server/utils/artifacts/store'
)
const {
  buildActiveArtifactShareFilter,
  buildArtifactShareUrl,
  createArtifactShare,
  decodeArtifactShareId,
  encodeArtifactShareId,
  extractArtifactShareToken,
  generateArtifactShareToken,
  hashArtifactShareToken,
  listArtifactShares,
  resolveActiveArtifactShare,
  revokeArtifactShares,
} = await import('~~/server/utils/artifacts/shares')

const BASE_URL = 'https://besidka.test'
const NOW = new Date('2026-11-09T12:00:00.000Z')
const HOUR = 60 * 60 * 1000
const DAY = 24 * HOUR

describe('artifact shares', () => {
  let testDb: MemoryExtractionTestDb
  let storage: MemoryBlobStore
  let ownerId: number
  let strangerId: number
  let artifactId: string

  beforeEach(async () => {
    testDb = createMemoryExtractionTestDb()
    storage = createMemoryBlobStore()
    ownerId = await seedUser(testDb.db, null)
    strangerId = await seedUser(testDb.db, null)

    const created = await createArtifact({
      db: testDb.db,
      storage,
      userId: ownerId,
      kind: 'html',
      title: 'Quiz',
      content: '<p>v1</p>',
      createdVia: 'chat',
      createdBy: 'model',
    })

    artifactId = created.artifactId
  })

  afterEach(() => {
    testDb.close()
  })

  function share(overrides: Partial<{
    userId: number
    artifactId: string
    expiresAt: Date | null
    pinnedVersion: number | null
    now: Date
  }> = {}) {
    return createArtifactShare({
      db: testDb.db,
      userId: ownerId,
      artifactId,
      expiresAt: null,
      pinnedVersion: null,
      createdVia: 'ui',
      baseUrl: BASE_URL,
      now: NOW,
      ...overrides,
    })
  }

  describe('tokens and ids', () => {
    it('generates 32-byte base64url tokens', () => {
      const tokens = new Set(Array.from({ length: 20 }, () => {
        return generateArtifactShareToken()
      }))

      expect(tokens.size).toBe(20)

      for (const token of tokens) {
        expect(token).toMatch(/^[\w-]{43}$/)
        expect(Buffer.from(token, 'base64url')).toHaveLength(32)
      }
    })

    it('hashes a token as sha256 hex', async () => {
      const token = generateArtifactShareToken()

      await expect(hashArtifactShareToken(token)).resolves.toBe(
        createHash('sha256').update(token).digest('hex'),
      )
    })

    it('stores only the hash and the encrypted token', async () => {
      const created = await share()
      const [row] = await testDb.db.select().from(schema.artifactShares)

      expect(row?.tokenHash).toBe(await hashArtifactShareToken(created.token))
      expect(row?.tokenEncrypted).toBe(`enc:${created.token}`)
      expect(JSON.stringify(row)).not.toContain(`"${created.token}"`)
      expect(created.url).toBe(`${BASE_URL}/artifacts/${created.token}`)
    })

    it('round-trips share ids and never confuses them with artifact ids',
      () => {
        expect(encodeArtifactShareId(7)).toBe('sh_pub-7')
        expect(decodeArtifactShareId('sh_pub-7')).toBe(7)
        expect(decodeArtifactShareId('pub-7')).toBeNull()
        expect(decodeArtifactShareId('sh_')).toBeNull()
      })

    it('extracts a token from a link or a bare token', () => {
      const token = generateArtifactShareToken()

      expect(extractArtifactShareToken(token)).toBe(token)
      expect(extractArtifactShareToken(` ${token} `)).toBe(token)
      expect(extractArtifactShareToken(`https://besidka.com/artifacts/${token}`))
        .toBe(token)
      expect(extractArtifactShareToken(
        `https://pr-1.example.dev/artifacts/${token}/`,
      )).toBe(token)
      expect(extractArtifactShareToken(`/artifacts/${token}`)).toBe(token)
      expect(extractArtifactShareToken(`artifacts/${token}`)).toBe(token)
    })

    it('rejects anything that is not a share link', () => {
      const token = generateArtifactShareToken()

      expect(extractArtifactShareToken('https://besidka.com/artifacts/short'))
        .toBeNull()
      expect(extractArtifactShareToken(`https://besidka.com/a#${token}`))
        .toBeNull()
      expect(extractArtifactShareToken(`https://besidka.com/b/${token}`))
        .toBeNull()
      expect(extractArtifactShareToken(
        `https://besidka.com/artifacts/${token}/more`,
      )).toBeNull()
      expect(extractArtifactShareToken(`/about/${token}`)).toBeNull()
      expect(extractArtifactShareToken(`bartifacts/${token}`)).toBeNull()
      expect(extractArtifactShareToken('pub-1')).toBeNull()
    })

    it('builds the public link with the token in the path', () => {
      expect(buildArtifactShareUrl('tok', 'https://besidka.com/'))
        .toBe('https://besidka.com/artifacts/tok')
    })
  })

  describe('an artifact with Google content', () => {
    it('gets no public link', async () => {
      testDb.sqlite.prepare('update artifacts set google_derived_at = 1').run()

      await expect(share()).rejects.toMatchObject({
        status: 409,
        code: ARTIFACT_SHARE_GOOGLE_DATA_CODE,
      })
    })

    it('stops resolving a link made before it was marked', async () => {
      const link = await share()

      testDb.sqlite.prepare('update artifacts set google_derived_at = 1').run()

      await expect(resolveActiveArtifactShare({
        db: testDb.db,
        token: link.token,
        now: NOW,
      })).resolves.toBeNull()
    })
  })

  describe('create', () => {
    it('refuses a pinned version that does not exist', async () => {
      await expect(share({ pinnedVersion: 2 }))
        .rejects.toMatchObject({ status: 400 })
      await expect(share({ pinnedVersion: 1 })).resolves.toBeTruthy()
    })

    it('refuses to pin a deleted version', async () => {
      testDb.sqlite.prepare(
        'update artifacts set current_version = 2, last_version = 2',
      ).run()

      await expect(share({ pinnedVersion: 2 }))
        .rejects.toMatchObject({ status: 400 })
    })

    it('refuses a foreign or taken-down artifact', async () => {
      await expect(share({ userId: strangerId }))
        .rejects.toMatchObject({ status: 404 })

      testDb.sqlite.prepare('update artifacts set takedown_at = 1').run()

      await expect(share()).rejects.toMatchObject({ status: 451 })
    })

    it('caps active links at ten per artifact', async () => {
      for (let index = 0; index < ARTIFACT_SHARE_MAX_ACTIVE; index++) {
        await share()
      }

      await expect(share({ now: new Date(NOW.getTime() + DAY + HOUR) }))
        .rejects.toMatchObject({
          status: 409,
          code: 'artifact_share_limit',
        })

      const [first] = await testDb.db.select().from(schema.artifactShares)

      await revokeArtifactShares({
        db: testDb.db,
        userId: ownerId,
        shareIds: [encodeArtifactShareId(first!.id)],
        now: NOW,
      })

      await expect(share({ now: new Date(NOW.getTime() + DAY + HOUR) }))
        .resolves.toBeTruthy()
    })

    it('does not count expired links against the per-artifact cap', async () => {
      for (let index = 0; index < ARTIFACT_SHARE_MAX_ACTIVE; index++) {
        await share({ expiresAt: new Date(NOW.getTime() - HOUR) })
      }

      await expect(share({ now: new Date(NOW.getTime() + DAY + HOUR) }))
        .resolves.toBeTruthy()
    })

    it('never stores saved progress or AI as allowed on a link', async () => {
      await share()

      const [row] = await testDb.db.select().from(schema.artifactShares)

      expect(row!.storageAllowed).toBe(false)
      expect(row!.bridgeAllowed).toBe(false)
    })
  })

  describe('creation caps (BES-506)', () => {
    async function createOtherArtifact(title: string) {
      const created = await createArtifact({
        db: testDb.db,
        storage,
        userId: ownerId,
        kind: 'html',
        title,
        content: '<p>x</p>',
        createdVia: 'chat',
        createdBy: 'model',
      })

      return created.artifactId
    }

    async function countShares(userId = ownerId): Promise<number> {
      const rows = await testDb.db.select().from(schema.artifactShares)

      return rows.filter((row) => {
        return row.userId === userId
      }).length
    }

    async function fillDailyCap() {
      const artifacts = await Promise.all(
        Array.from({ length: 5 }, (_unused, index) => {
          return createOtherArtifact(`Filler ${index}`)
        }),
      )

      for (let index = 0; index < ARTIFACT_SHARE_CREATE_LIMIT.max; index++) {
        await share({ artifactId: artifacts[index % artifacts.length]! })
      }
    }

    it('refuses the eleventh new link in 24 hours with a 429 and a wait', async () => {
      await fillDailyCap()

      const exception = await share().catch((error) => {
        return error
      })

      expect(exception).toMatchObject({
        status: 429,
        data: {
          code: ARTIFACT_SHARE_DAILY_LIMIT_CODE,
          retryAfter: 86_400,
        },
      })
      expect(exception.message).toContain('10 public links in 24 hours')
      expect(exception.data.why).toContain('24 hours')
      expect(await countShares()).toBe(ARTIFACT_SHARE_CREATE_LIMIT.max)
    })

    it('counts revoked links toward the daily cap', async () => {
      await fillDailyCap()

      const rows = await testDb.db.select().from(schema.artifactShares)

      await revokeArtifactShares({
        db: testDb.db,
        userId: ownerId,
        shareIds: rows.map((row) => {
          return encodeArtifactShareId(row.id)
        }),
        now: NOW,
      })

      await expect(share()).rejects.toMatchObject({
        status: 429,
        data: { code: ARTIFACT_SHARE_DAILY_LIMIT_CODE },
      })
    })

    it('frees a slot when the oldest link leaves the 24 hour window', async () => {
      await fillDailyCap()

      await expect(share({ now: new Date(NOW.getTime() + DAY - 1000) }))
        .rejects.toMatchObject({ status: 429 })
      await expect(share({ now: new Date(NOW.getTime() + DAY + 1000) }))
        .resolves.toBeTruthy()
    })

    it('counts per user, so another account is not blocked', async () => {
      await fillDailyCap()

      const strangerArtifact = await createArtifact({
        db: testDb.db,
        storage,
        userId: strangerId,
        kind: 'html',
        title: 'Other',
        content: '<p>x</p>',
        createdVia: 'chat',
        createdBy: 'model',
      })

      await expect(share({
        userId: strangerId,
        artifactId: strangerArtifact.artifactId,
      })).resolves.toBeTruthy()
    })

    it('caps active links per user at 25', async () => {
      const later = new Date(NOW.getTime() + 30 * DAY)
      const artifacts = await Promise.all(
        Array.from({ length: 4 }, (_unused, index) => {
          return createOtherArtifact(`Spread ${index}`)
        }),
      )
      let created = 0

      for (let day = 0; created < ARTIFACT_SHARE_USER_MAX_ACTIVE; day++) {
        for (let slot = 0; slot < 5; slot++) {
          if (created === ARTIFACT_SHARE_USER_MAX_ACTIVE) {
            break
          }

          await share({
            artifactId: artifacts[created % artifacts.length]!,
            now: new Date(NOW.getTime() + day * 2 * DAY),
            expiresAt: new Date(later.getTime() + 60 * DAY),
          })
          created++
        }
      }

      const exception = await share({
        artifactId: artifacts[0]!,
        now: new Date(NOW.getTime() + 20 * DAY),
        expiresAt: new Date(later.getTime() + 60 * DAY),
      }).catch((error) => {
        return error
      })

      expect(exception).toMatchObject({
        status: 409,
        data: { code: ARTIFACT_SHARE_USER_LIMIT_CODE },
      })
    })

    it('lets exactly ten of a burst of parallel creates through', async () => {
      const artifacts = await Promise.all(
        Array.from({ length: 5 }, (_unused, index) => {
          return createOtherArtifact(`Burst ${index}`)
        }),
      )
      const results = await Promise.allSettled(
        Array.from({ length: 30 }, (_unused, index) => {
          return share({ artifactId: artifacts[index % artifacts.length]! })
        }),
      )
      const fulfilled = results.filter((result) => {
        return result.status === 'fulfilled'
      })
      const rejected = results.filter((result) => {
        return result.status === 'rejected'
      })

      expect(fulfilled).toHaveLength(ARTIFACT_SHARE_CREATE_LIMIT.max)
      expect(rejected).toHaveLength(20)
      expect(await countShares()).toBe(ARTIFACT_SHARE_CREATE_LIMIT.max)
    })

    it('holds the per-artifact cap too under parallel creates', async () => {
      const results = await Promise.allSettled(
        Array.from({ length: 12 }, () => {
          return share()
        }),
      )

      expect(results.filter((result) => {
        return result.status === 'fulfilled'
      })).toHaveLength(ARTIFACT_SHARE_MAX_ACTIVE)
      expect(await countShares()).toBe(ARTIFACT_SHARE_MAX_ACTIVE)
    })

    it('answers a cap error before any row is written', async () => {
      await fillDailyCap()

      const before = await countShares()

      await share().catch(() => {})

      expect(await countShares()).toBe(before)
    })
  })

  describe('active filter', () => {
    it('matches only live links', async () => {
      await share()
      await share({ expiresAt: new Date(NOW.getTime() + HOUR) })
      await share({ expiresAt: new Date(NOW.getTime() - HOUR) })

      const revoked = await share()
      const takenDown = await share()

      testDb.sqlite.prepare(
        'update artifact_shares set revoked_at = 1 where id = ?',
      ).run(decodeArtifactShareId(revoked.share.shareId))
      testDb.sqlite.prepare(
        'update artifact_shares set takedown_at = 1 where id = ?',
      ).run(decodeArtifactShareId(takenDown.share.shareId))

      const rows = await testDb.db
        .select({ id: schema.artifactShares.id })
        .from(schema.artifactShares)
        .where(buildActiveArtifactShareFilter(NOW))

      expect(rows).toHaveLength(2)
    })
  })

  describe('resolve', () => {
    it('shows the latest version unless the link is pinned', async () => {
      const latest = await share()
      const pinned = await share({ pinnedVersion: 1 })

      await appendArtifactVersion({
        db: testDb.db,
        storage,
        userId: ownerId,
        artifactId,
        content: '<p>v2</p>',
        createdBy: 'model',
      })

      await expect(resolveActiveArtifactShare({
        db: testDb.db,
        token: latest.token,
        now: NOW,
      })).resolves.toMatchObject({ status: 'active', version: 2 })
      await expect(resolveActiveArtifactShare({
        db: testDb.db,
        token: pinned.token,
        now: NOW,
      })).resolves.toMatchObject({ status: 'active', version: 1 })
    })

    it('returns null for unknown, revoked and expired links', async () => {
      const expiring = await share({
        expiresAt: new Date(NOW.getTime() + HOUR),
      })
      const revoked = await share()

      await revokeArtifactShares({
        db: testDb.db,
        userId: ownerId,
        shareIds: [revoked.share.shareId],
        now: NOW,
      })

      for (const token of [
        generateArtifactShareToken(),
        'not-a-token',
        null,
        revoked.token,
      ]) {
        await expect(resolveActiveArtifactShare({
          db: testDb.db,
          token,
          now: NOW,
        })).resolves.toBeNull()
      }

      await expect(resolveActiveArtifactShare({
        db: testDb.db,
        token: expiring.token,
        now: new Date(NOW.getTime() + 2 * HOUR),
      })).resolves.toBeNull()
    })

    it('reports a takedown of the link or of the artifact', async () => {
      const created = await share()

      testDb.sqlite.prepare('update artifacts set takedown_at = 1').run()

      await expect(resolveActiveArtifactShare({
        db: testDb.db,
        token: created.token,
        now: NOW,
      })).resolves.toMatchObject({ status: 'taken-down' })
    })
  })

  describe('revoke', () => {
    it('revokes only links the user owns and reports the rest', async () => {
      const own = await share()
      const foreignArtifact = await createArtifact({
        db: testDb.db,
        storage,
        userId: strangerId,
        kind: 'html',
        title: 'Foreign',
        content: '<p>x</p>',
        createdVia: 'chat',
        createdBy: 'model',
      })
      const foreign = await share({
        userId: strangerId,
        artifactId: foreignArtifact.artifactId,
      })

      await expect(revokeArtifactShares({
        db: testDb.db,
        userId: ownerId,
        shareIds: [own.share.shareId, foreign.share.shareId, 'sh_bogus'],
        now: NOW,
      })).resolves.toEqual({
        revoked: 1,
        notFound: ['sh_bogus', foreign.share.shareId],
      })

      const rows = await testDb.db.select().from(schema.artifactShares)

      expect(rows).toHaveLength(2)
      expect(rows.find((row) => {
        return row.userId === strangerId
      })?.revokedAt).toBeNull()
    })

    it('revokes every link of an owned artifact and keeps the rows',
      async () => {
        await share()
        await share()

        await expect(revokeArtifactShares({
          db: testDb.db,
          userId: strangerId,
          artifactIds: [artifactId],
          now: NOW,
        })).resolves.toEqual({ revoked: 0, notFound: [artifactId] })
        await expect(revokeArtifactShares({
          db: testDb.db,
          userId: ownerId,
          artifactIds: [artifactId],
          now: NOW,
        })).resolves.toEqual({ revoked: 2, notFound: [] })
        await expect(revokeArtifactShares({
          db: testDb.db,
          userId: ownerId,
          artifactIds: [artifactId],
          now: NOW,
        })).resolves.toEqual({ revoked: 0, notFound: [] })

        expect(await testDb.db.select().from(schema.artifactShares))
          .toHaveLength(2)
      })
  })

  describe('list', () => {
    it('lists active links first with URLs and recent ended ones without',
      async () => {
        const old = await share({
          now: new Date(NOW.getTime() - 40 * 24 * HOUR),
        })
        const ended = await share({ now: new Date(NOW.getTime() - 2 * HOUR) })
        const active = await share({ now: new Date(NOW.getTime() - 3 * HOUR) })

        await revokeArtifactShares({
          db: testDb.db,
          userId: ownerId,
          shareIds: [old.share.shareId],
          now: new Date(NOW.getTime() - 35 * 24 * HOUR),
        })
        await revokeArtifactShares({
          db: testDb.db,
          userId: ownerId,
          shareIds: [ended.share.shareId],
          now: new Date(NOW.getTime() - HOUR),
        })

        const shares = await listArtifactShares({
          db: testDb.db,
          userId: ownerId,
          artifactId,
          includeEnded: true,
          now: NOW,
          baseUrl: BASE_URL,
        })

        expect(shares.map((summary) => {
          return [summary.shareId, summary.status, summary.url]
        })).toEqual([
          [active.share.shareId, 'active', active.url],
          [ended.share.shareId, 'revoked', null],
        ])
        await expect(listArtifactShares({
          db: testDb.db,
          userId: strangerId,
          artifactId,
          includeEnded: true,
          now: NOW,
        })).rejects.toMatchObject({ status: 404 })
      })

    it('names the OAuth client of an MCP link', async () => {
      await testDb.db.insert(schema.oauthClients).values({
        clientId: 'client-1',
        name: 'Claude',
        redirectUris: ['https://claude.ai/callback'],
      })
      await createArtifactShare({
        db: testDb.db,
        userId: ownerId,
        artifactId,
        expiresAt: null,
        pinnedVersion: null,
        createdVia: 'mcp',
        clientId: 'client-1',
        baseUrl: BASE_URL,
        now: NOW,
      })

      const [summary] = await listArtifactShares({
        db: testDb.db,
        userId: ownerId,
        artifactId,
        includeEnded: false,
        now: NOW,
        baseUrl: BASE_URL,
      })

      expect(summary).toMatchObject({ createdVia: 'mcp', clientName: 'Claude' })
    })
  })
})
