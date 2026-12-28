import type { OrganizationRole } from '#shared/utils/organizations'
import type { FeatureAdminContext } from '~~/server/utils/features/admin'
import type {
  MemoryExtractionTestDb,
} from '../../setup/helpers/memory-extraction-db'
import { eq } from 'drizzle-orm'
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import {
  ADMIN_ORGANIZATIONS_PAGE_SIZE,
  adminOrganizationFeatureSchema,
  adminOrganizationSeatsSchema,
} from '#shared/utils/features/admin-schemas'
import {
  DEFAULT_ORGANIZATION_SEATS,
  MAX_ORGANIZATION_SEATS,
} from '#shared/utils/organizations'
import * as schema from '~~/server/db/schema'
import {
  addOrganizationCreator,
  readOrganizationCreation,
  setOrganizationCreationMode,
  toOrganizationCreationMode,
} from '~~/server/utils/admin/organization-creation'
import {
  restoreOrganization,
  setOrganizationFeatureAllowed,
  setOrganizationSeats,
  setOrganizationStorage,
  suspendOrganization,
} from '~~/server/utils/admin/organizations'
import {
  getAdminOrganizationDetail,
  listAdminOrganizations,
} from '~~/server/utils/admin/organizations-queries'
import { revokeFeatureGrant } from '~~/server/utils/features/admin'
import { listAdminAuditLog } from '~~/server/utils/features/admin-queries'
import { loadOrganizationAccess } from '~~/server/utils/organizations/access'
import { loadOrganizationPolicy } from '~~/server/utils/organizations/policy'
import { createMemoryExtractionTestDb } from '../../setup/helpers/memory-extraction-db'

const NOW = new Date('2026-12-27T12:00:00.000Z')
const DAY_IN_MS = 24 * 60 * 60 * 1000
const SECRET = 'encrypted-secret'
const config = {
  featuresDisabled: '',
  featuresHostMode: 'byok' as const,
  featuresRolloutEnabled: true,
  adminEmails: 'site-admin@example.test',
  requireAdminTwoFactor: true,
}

vi.mock('~~/server/utils/features/evaluate', async (importOriginal) => {
  return {
    ...await importOriginal<
      typeof import('~~/server/utils/features/evaluate')
    >(),
    getFeatureEvaluationConfig: () => config,
  }
})

describe('admin organizations', () => {
  let testDb: MemoryExtractionTestDb
  const logger = { set: vi.fn() }

  function db() {
    return testDb.db
  }

  function buildContext(rolloutEnabled = true): FeatureAdminContext {
    return {
      db: db(),
      kv: { get: vi.fn(), put: vi.fn(), delete: vi.fn() },
      actor: { userId: 1, kind: 'ui' },
      rolloutEnabled,
      logger,
      now: NOW,
    } as unknown as FeatureAdminContext
  }

  async function insertUser(name: string): Promise<number> {
    const [user] = await db().insert(schema.users).values({
      name,
      email: `${name}@example.test`,
      emailVerified: true,
      twoFactorEnabled: true,
    }).returning({ id: schema.users.id })

    return user!.id
  }

  async function insertOrganization(
    slug: string,
    members: [number, OrganizationRole][] = [],
  ): Promise<number> {
    const [organization] = await db().insert(schema.organizations)
      .values({
        name: slug.toUpperCase(),
        slug,
        createdAt: new Date('2026-12-20T10:00:00.000Z'),
      })
      .returning({ id: schema.organizations.id })

    for (const [userId, role] of members) {
      await db().insert(schema.organizationMembers).values({
        organizationId: organization!.id, userId, role,
      })
    }

    return organization!.id
  }

  function auditRows() {
    return db().select().from(schema.featureAuditLog)
  }

  beforeEach(async () => {
    testDb = createMemoryExtractionTestDb()
    vi.stubGlobal('useDb', () => db())
    logger.set.mockClear()
    await insertUser('site-admin')
  })

  afterEach(() => {
    vi.unstubAllGlobals()
    testDb.close()
  })

  describe('what the site admin sees', () => {
    it('lists organizations newest first with owners and seats', async () => {
      const owners = await Promise.all(
        ['ann', 'ben', 'cat', 'dan'].map(insertUser),
      )
      const member = await insertUser('member')
      const first = await insertOrganization('first', [
        ...owners.map((id): [number, OrganizationRole] => [id, 'owner']),
        [member, 'member'],
      ])
      const second = await insertOrganization('second', [[member, 'owner']])

      await db().update(schema.organizations).set({ seats: 3 })
        .where(eq(schema.organizations.id, second))

      const list = await listAdminOrganizations(db(), { page: 1 })

      expect(list).toMatchObject({ total: 2, pageCount: 1 })
      expect(list.organizations).toEqual([
        {
          id: second,
          name: 'SECOND',
          slug: 'second',
          createdDay: '2026-12-20',
          isSuspended: false,
          seats: 3,
          members: 1,
          owners: [{
            id: member, name: 'member', email: 'member@example.test',
          }],
          ownersTotal: 1,
        },
        expect.objectContaining({
          id: first,
          seats: DEFAULT_ORGANIZATION_SEATS,
          members: 5,
          ownersTotal: 4,
        }),
      ])
      expect(list.organizations[1]!.owners.map(owner => owner.name))
        .toEqual(['ann', 'ben', 'cat'])
    })

    it('pages and searches by name, slug, number and owner', async () => {
      const owner = await insertUser('owner')
      const member = await insertUser('someone')
      const ids: number[] = []

      for (let index = 0; index <= ADMIN_ORGANIZATIONS_PAGE_SIZE; index++) {
        ids.push(await insertOrganization(`team-${index}`))
      }

      const special = await insertOrganization('a_b', [
        [owner, 'owner'], [member, 'member'],
      ])

      async function find(query: string) {
        const list = await listAdminOrganizations(db(), { page: 1, query })

        return list.organizations.map(organization => organization.id)
      }

      expect(await listAdminOrganizations(db(), { page: 2 })).toMatchObject({
        pageCount: 2,
        total: ADMIN_ORGANIZATIONS_PAGE_SIZE + 2,
        organizations: [{ id: ids[1] }, { id: ids[0] }],
      })
      expect(await find('_')).toEqual([special])
      expect(await find('A_B')).toEqual([special])
      expect(await find('OWNER@example')).toEqual([special])
      expect(await find('someone@example')).toEqual([])
      expect(await find(String(special))).toContain(special)
      expect(await find('%')).toEqual([])

      const long = await insertOrganization('x'.repeat(60))

      expect(await find('X'.repeat(60))).toEqual([long])
    })

    it('shows numbers and no other member, chat or key', async () => {
      const owner = await insertUser('owner')
      const admin = await insertUser('manager')
      const member = await insertUser('worker')
      const id = await insertOrganization('acme', [
        [owner, 'owner'], [admin, 'admin'], [member, 'member'],
      ])

      await db().insert(schema.organizationKeys).values({
        organizationId: id, provider: 'openai', apiKey: SECRET,
      })
      await db().insert(schema.chats).values({
        slug: 'secret-chat',
        userId: member,
        organizationId: id,
        title: 'Private title',
      })
      await db().insert(schema.organizationInvitations).values(
        [NOW, new Date(Date.now() + DAY_IN_MS)].map((expiresAt, index) => {
          return {
            organizationId: id,
            email: `guest-${index}@example.test`,
            role: 'member' as const,
            status: 'pending' as const,
            expiresAt: index === 0 ? new Date(0) : expiresAt,
            inviterId: owner,
          }
        }),
      )

      const detail = await getAdminOrganizationDetail(db(), id)

      expect(detail).toEqual({
        id,
        name: 'ACME',
        slug: 'acme',
        createdDay: '2026-12-20',
        isSuspended: false,
        suspendedDay: null,
        seats: DEFAULT_ORGANIZATION_SEATS,
        isDefaultSeats: true,
        storage: { usedBytes: 0, items: 0, totalBytes: 1024 ** 3 },
        isDefaultStorage: true,
        members: 3,
        membersByRole: { owner: 1, admin: 1, member: 1 },
        openInvitations: 1,
        owners: [{ id: owner, name: 'owner', email: 'owner@example.test' }],
        ownersTotal: 1,
        blockedFeatures: [],
      })
      expect(await getAdminOrganizationDetail(db(), id + 1)).toBeNull()
    })
  })

  describe('changes', () => {
    it('sets the storage and goes back to the default', async () => {
      const id = await insertOrganization('acme')

      expect(await setOrganizationStorage(buildContext(), db(), id, 5))
        .toEqual({ isChanged: true })
      expect(await setOrganizationStorage(buildContext(), db(), id, 5))
        .toEqual({ isChanged: false })
      expect(await getAdminOrganizationDetail(db(), id)).toMatchObject({
        storage: { totalBytes: 5 * 1024 ** 3 }, isDefaultStorage: false,
      })

      await setOrganizationStorage(buildContext(), db(), id, null)

      expect(await getAdminOrganizationDetail(db(), id)).toMatchObject({
        storage: { totalBytes: 1024 ** 3 }, isDefaultStorage: true,
      })
      expect(await auditRows()).toMatchObject([
        {
          action: 'organization-storage.set',
          targetOrganizationId: id,
          before: { bytes: null },
          after: { bytes: 5 * 1024 ** 3 },
        },
        { before: { bytes: 5 * 1024 ** 3 }, after: { bytes: null } },
      ])
    })

    it('sets the seats and goes back to the default', async () => {
      const id = await insertOrganization('acme')
      const other = await insertOrganization('other')

      expect(await setOrganizationSeats(buildContext(), db(), id, 25))
        .toEqual({ isChanged: true })
      expect(await getAdminOrganizationDetail(db(), id))
        .toMatchObject({ seats: 25, isDefaultSeats: false })
      expect(await getAdminOrganizationDetail(db(), other))
        .toMatchObject({ isDefaultSeats: true })
      expect(logger.set).toHaveBeenCalledWith({
        attributes: {
          featureAccess: expect.objectContaining({
            action: 'organization-seats.set',
            targetOrganizationId: id,
            organization: { seats: 25 },
          }),
        },
      })

      await setOrganizationSeats(buildContext(), db(), id, null)

      expect(await getAdminOrganizationDetail(db(), id))
        .toMatchObject({ isDefaultSeats: true })
      expect(await auditRows()).toMatchObject([
        {
          action: 'organization-seats.set',
          actorUserId: 1,
          actorKind: 'ui',
          flag: null,
          targetUserId: null,
          targetOrganizationId: id,
          before: { seats: null },
          after: { seats: 25 },
          createdAt: NOW,
        },
        { before: { seats: 25 }, after: { seats: null } },
      ])
    })

    it('leaves no record without a change', async () => {
      const id = await insertOrganization('acme')
      const context = buildContext()

      for (const result of [
        await setOrganizationSeats(context, db(), id, null),
        await restoreOrganization(context, db(), id),
        await setOrganizationFeatureAllowed(
          context, db(), id, { feature: 'voice-chat', isAllowed: true },
        ),
      ]) {
        expect(result).toEqual({ isChanged: false })
      }

      expect(await auditRows()).toEqual([])
      expect(logger.set).not.toHaveBeenCalled()
    })

    it('answers 404 for an organization that is gone', async () => {
      const context = buildContext()

      for (const work of [
        () => setOrganizationSeats(context, db(), 99, 5),
        () => suspendOrganization(context, db(), 99),
        () => restoreOrganization(context, db(), 99),
        () => setOrganizationFeatureAllowed(
          context, db(), 99, { feature: 'voice-chat', isAllowed: false },
        ),
      ]) {
        await expect(work()).rejects.toMatchObject({ status: 404 })
      }

      expect(await auditRows()).toEqual([])
    })

    it('takes only a sensible number of seats and a known feature', () => {
      for (const seats of [0, -1, 1.5, MAX_ORGANIZATION_SEATS + 1, '5']) {
        expect(adminOrganizationSeatsSchema.safeParse({ seats }).success)
          .toBe(false)
      }

      expect(adminOrganizationSeatsSchema.safeParse({ seats: null }).success)
        .toBe(true)
      expect(adminOrganizationFeatureSchema.safeParse({
        feature: 'organizations', isAllowed: false,
      }).success).toBe(false)
    })

    it('blocks one feature and keeps what the organization chose', async () => {
      const id = await insertOrganization('acme')
      const context = buildContext()

      await db().update(schema.organizations)
        .set({ featureRules: { 'voice-chat': 'on', 'skills': 'off' } })
        .where(eq(schema.organizations.id, id))
      await setOrganizationFeatureAllowed(
        context, db(), id, { feature: 'voice-chat', isAllowed: false },
      )
      await setOrganizationFeatureAllowed(
        context, db(), id, { feature: 'code-execution', isAllowed: false },
      )

      const blocked = await loadOrganizationPolicy(db(), id)

      expect([...blocked!.blockedFeatures])
        .toEqual(['voice-chat', 'code-execution'])
      expect(blocked!.featureRules).toEqual({ 'voice-chat': 'on', 'skills': 'off' })

      await setOrganizationFeatureAllowed(
        context, db(), id, { feature: 'voice-chat', isAllowed: true },
      )

      expect((await getAdminOrganizationDetail(db(), id))!.blockedFeatures)
        .toEqual(['code-execution'])
      expect((await auditRows()).map(({ before, after }) => {
        return { before, after }
      })).toEqual([
        {
          before: { feature: 'voice-chat', isAllowed: true },
          after: { feature: 'voice-chat', isAllowed: false },
        },
        {
          before: { feature: 'code-execution', isAllowed: true },
          after: { feature: 'code-execution', isAllowed: false },
        },
        {
          before: { feature: 'voice-chat', isAllowed: false },
          after: { feature: 'voice-chat', isAllowed: true },
        },
      ])
    })

    it('opens one part of what it blocked as a whole before', async () => {
      const id = await insertOrganization('acme')
      const context = buildContext()

      await db().update(schema.organizations)
        .set({ siteFeatureRules: { voice: 'off' } as never })
        .where(eq(schema.organizations.id, id))

      const read = async () => {
        return (await getAdminOrganizationDetail(db(), id))!.blockedFeatures
      }

      expect(new Set(await read()))
        .toEqual(new Set(['dictation', 'voice-chat', 'read-aloud']))

      await setOrganizationFeatureAllowed(
        context, db(), id, { feature: 'dictation', isAllowed: true },
      )

      expect(new Set(await read()))
        .toEqual(new Set(['voice-chat', 'read-aloud']))
    })

    it('suspends, ends the voice calls there, and restores', async () => {
      const member = await insertUser('member')
      const id = await insertOrganization('acme', [[member, 'owner']])
      const other = await insertOrganization('other', [[member, 'owner']])
      const callers = await Promise.all(['a', 'b', 'c'].map(insertUser))

      await db().insert(schema.voiceCalls).values(
        [id, other, null].map((organizationId, index) => {
          return {
            userId: callers[index]!,
            organizationId,
            provider: 'google' as const,
            model: 'model',
            voice: 'voice',
            providerSessionId: `call-${index}`,
            startedAt: NOW,
          }
        }),
      )

      expect(await suspendOrganization(buildContext(), db(), id))
        .toEqual({ isChanged: true })
      expect(await getAdminOrganizationDetail(db(), id)).toMatchObject({
        isSuspended: true, suspendedDay: '2026-12-27', members: 1,
      })
      expect((await db().select().from(schema.voiceCalls)).map((call) => {
        return call.endReason
      })).toEqual(['access-ended', null, null])
      expect((await loadOrganizationPolicy(db(), id))!.isSuspended).toBe(true)

      await suspendOrganization(buildContext(), db(), id)
      await restoreOrganization(buildContext(), db(), id)

      expect(await getAdminOrganizationDetail(db(), id))
        .toMatchObject({ isSuspended: false, suspendedDay: null })
      expect(await auditRows()).toMatchObject([
        {
          action: 'organization.suspend',
          before: { isSuspended: false },
          after: { isSuspended: true },
        },
        {
          action: 'organization.restore',
          before: { isSuspended: true },
          after: { isSuspended: false },
        },
      ])
    })

    it('lists the record of one organization, also after it is gone', async () => {
      const id = await insertOrganization('acme')
      const other = await insertOrganization('other')

      await setOrganizationSeats(buildContext(), db(), id, 5)
      await setOrganizationSeats(buildContext(), db(), other, 6)

      expect((await listAdminAuditLog(db(), { targetOrganizationId: id }))
        .entries).toMatchObject([{
        targetOrganizationId: id, targetOrganizationName: 'ACME',
      }])

      await db().delete(schema.organizations)
        .where(eq(schema.organizations.id, id))

      expect((await listAdminAuditLog(db(), {})).entries).toMatchObject([
        { targetOrganizationName: 'OTHER' },
        { targetOrganizationId: id, targetOrganizationName: null },
      ])
    })
  })

  describe('who may create an organization', () => {
    async function canCreate(userId: number) {
      return (await loadOrganizationAccess(db(), userId)).canCreate
    }

    it('starts with site admins and chosen people', async () => {
      const person = await insertUser('person')

      expect(await readOrganizationCreation(db()))
        .toEqual({ mode: 'chosen', people: [] })
      expect(await canCreate(1)).toBe(true)
      expect(await canCreate(person)).toBe(false)

      await addOrganizationCreator(buildContext(), db(), config, person)

      expect(await canCreate(person)).toBe(true)

      const { people } = await readOrganizationCreation(db())

      expect(people).toMatchObject([{
        userId: person, email: 'person@example.test',
      }])

      await revokeFeatureGrant(buildContext(), people[0]!.grantId)

      expect(await loadOrganizationAccess(db(), person))
        .toMatchObject({ canUse: true, canCreate: false })
      expect((await auditRows()).map((row) => {
        return [row.action, row.flag, row.targetUserId]
      })).toEqual([
        ['grant.set', 'organizations', person],
        ['grant.set', 'organizations.create', person],
        ['grant.revoke', 'organizations.create', person],
      ])
    })

    it('writes nothing for a person who is already chosen', async () => {
      const person = await insertUser('person')

      await addOrganizationCreator(buildContext(), db(), config, person)
      await addOrganizationCreator(buildContext(), db(), config, person)

      expect((await auditRows()).map(row => row.flag))
        .toEqual(['organizations', 'organizations.create'])
    })

    it('gives no second grant to who already has organizations', async () => {
      await addOrganizationCreator(buildContext(), db(), config, 1)

      expect((await auditRows()).map(row => row.flag))
        .toEqual(['organizations.create'])
    })

    it('stops everybody, site admins too, and lets them back', async () => {
      const person = await insertUser('person')

      await addOrganizationCreator(buildContext(), db(), config, person)
      await setOrganizationCreationMode(buildContext(), 'nobody')

      expect(await canCreate(1)).toBe(false)
      expect(await loadOrganizationAccess(db(), person))
        .toMatchObject({ canUse: true, canCreate: false })

      await setOrganizationCreationMode(buildContext(), 'chosen')

      expect(await canCreate(1)).toBe(true)
      expect(await canCreate(person)).toBe(true)
    })

    it('opens to everyone who has organizations, and nobody else', async () => {
      const member = await insertUser('member')
      const outsider = await insertUser('outsider')

      await db().insert(schema.featureGrants).values({
        userId: member, flag: 'organizations', effect: 'allow',
      })
      await setOrganizationCreationMode(buildContext(), 'everyone')

      expect((await readOrganizationCreation(db())).mode)
        .toBe('everyone')
      expect(await canCreate(member)).toBe(true)
      expect(await loadOrganizationAccess(db(), outsider))
        .toMatchObject({ canUse: false, canCreate: false })
    })

    it('cannot open while the site cannot roll out features', async () => {
      await expect(setOrganizationCreationMode(
        buildContext(false), 'everyone',
      )).rejects.toMatchObject({ status: 409 })
      expect(await auditRows()).toEqual([])
    })

    it('names a rule of the Features page that is none of the three', () => {
      const rule = { enabled: true, rolloutBps: 0, allowRoles: null }

      expect(toOrganizationCreationMode({ ...rule, allowRoles: ['admin'] }))
        .toBe('chosen')
      expect(toOrganizationCreationMode({ ...rule, allowRoles: ['tester'] }))
        .toBe('custom')
      expect(toOrganizationCreationMode({ ...rule, rolloutBps: 500 }))
        .toBe('custom')
    })
  })
})
