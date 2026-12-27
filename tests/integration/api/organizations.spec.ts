import { eq } from 'drizzle-orm'
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import { ADMIN_STEP_UP_REQUIRED } from '#shared/utils/admin-step-up'
import {
  DEFAULT_ORGANIZATION_SEATS,
  ORGANIZATION_SOLE_OWNER,
  ORGANIZATION_SUSPENDED_CODE,
  ORGANIZATION_TWO_FACTOR_REQUIRED,
} from '#shared/utils/organizations'
import type { OrganizationRole } from '#shared/utils/organizations'
import * as schema from '~~/server/db/schema'
import {
  createAuthHarness,
  insertAuthUser,
  mergeCookies,
} from '../../setup/helpers/auth-harness'
import type { AuthHarness } from '../../setup/helpers/auth-harness'

vi.mock('~~/server/utils/files/logger', () => ({
  resolveServerLogger: () => ({ set: vi.fn() }),
}))

vi.mock('~~/server/utils/analytics/activation', () => ({
  recordSignupActivation: vi.fn(async () => {}),
  resolveSignupUtm: vi.fn(async () => null),
}))

const PASSWORD = 'Password123!'

interface Person {
  id: number
  email: string
  cookie: string
}

interface PersonOptions {
  canUse?: boolean
  canCreate?: boolean
  isEmailVerified?: boolean
  hasTwoFactor?: boolean
}

type Payload = Record<string, unknown> & { id: string, code?: string }

describe('organizations through Better Auth', () => {
  let harness: AuthHarness
  let previousCi: string | undefined

  function db() {
    return harness.testDb.db
  }

  async function createPerson(
    name: string,
    options: PersonOptions = {},
  ): Promise<Person> {
    const { useServerAuth } = await import('~~/server/utils/auth')
    const context = await useServerAuth().$context
    const email = `${name}@example.test`
    const user = await insertAuthUser(harness.testDb.db, {
      name,
      email,
      emailVerified: true,
    })
    const id = Number(user.id)

    await context.internalAdapter.linkAccount({
      userId: user.id,
      providerId: 'credential',
      accountId: user.id,
      password: await context.password.hash(PASSWORD),
    })

    const flags = [
      options.canUse === false ? null : 'organizations',
      options.canCreate ? 'organizations.create' : null,
    ].filter(flag => flag !== null)

    if (flags.length > 0) {
      await db().insert(schema.featureGrants).values(flags.map((flag) => {
        return { userId: id, flag, effect: 'allow' as const }
      }))
    }

    const cookie = await signIn(email)

    await db().update(schema.users).set({
      emailVerified: options.isEmailVerified !== false,
      twoFactorEnabled: options.hasTwoFactor !== false,
    }).where(eq(schema.users.id, id))
    await db().update(schema.sessions).set({ steppedUpAt: new Date() })
      .where(eq(schema.sessions.userId, id))
    harness.kv.values.clear()

    return { id, email, cookie: withoutSessionCache(cookie) }
  }

  function withoutSessionCache(cookie: string): string {
    return cookie.split('; ')
      .filter(part => !part.includes('session_data'))
      .join('; ')
  }

  async function signIn(email: string): Promise<string> {
    harness.kv.values.clear()

    const response = await harness.request('/api/auth/sign-in/email', {
      body: { email, password: PASSWORD },
    })

    expect(response.status).toBe(200)

    return mergeCookies('', response)
  }

  async function call(
    person: Person | null,
    path: string,
    body?: unknown,
  ): Promise<{ status: number, payload: Payload }> {
    harness.kv.values.clear()

    const response = await harness.request(`/api/auth/organization/${path}`, {
      body,
      cookie: person?.cookie,
    })
    const text = await response.text()

    return {
      status: response.status,
      payload: text ? JSON.parse(text) as Payload : {} as Payload,
    }
  }

  async function createOrganization(
    owner: Person,
    slug: string = 'acme',
  ): Promise<string> {
    const created = await call(owner, 'create', { name: 'Acme', slug })

    expect(created.status, JSON.stringify(created.payload)).toBe(200)

    return created.payload.id
  }

  async function addMember(
    organizationId: string,
    person: Person,
    role: OrganizationRole,
  ): Promise<string> {
    const [member] = await db().insert(schema.organizationMembers).values({
      organizationId: Number(organizationId),
      userId: person.id,
      role,
    }).returning()

    return String(member!.id)
  }

  async function memberIdOf(
    organizationId: string,
    person: Person,
  ): Promise<string> {
    const members = await db().select().from(schema.organizationMembers)
    const member = members.find((row) => {
      return row.organizationId === Number(organizationId)
        && row.userId === person.id
    })

    return String(member!.id)
  }

  async function roleOf(person: Person): Promise<string | undefined> {
    const [member] = await db().select().from(schema.organizationMembers)
      .where(eq(schema.organizationMembers.userId, person.id))

    return member?.role
  }

  function invite(
    inviter: Person,
    organizationId: string,
    email: string,
    role: string = 'member',
  ) {
    return call(inviter, 'invite-member', { organizationId, email, role })
  }

  async function activeOrganizationOf(person: Person) {
    const [session] = await db().select().from(schema.sessions)
      .where(eq(schema.sessions.userId, person.id))

    return session!.activeOrganizationId
  }

  beforeEach(async () => {
    vi.resetModules()
    previousCi = process.env.CI
    process.env.CI = ''
    harness = await createAuthHarness()
  })

  afterEach(() => {
    harness.close()
    process.env.CI = previousCi
    vi.unstubAllGlobals()
  })

  it('creates, invites, accepts, changes a role and removes', async () => {
    const owner = await createPerson('owner', { canCreate: true })
    const guest = await createPerson('guest')
    const organizationId = await createOrganization(owner)

    expect(organizationId).toBe('1')
    expect(await activeOrganizationOf(owner)).toBe('1')
    expect(await roleOf(owner)).toBe('owner')

    const invited = await invite(owner, organizationId, 'Guest@Example.test')

    expect(invited.status, JSON.stringify(invited.payload)).toBe(200)

    const mine = await call(guest, 'list-user-invitations')

    expect(mine.payload).toMatchObject([
      { id: invited.payload.id, organizationName: 'Acme', role: 'member' },
    ])
    expect((await call(guest, `get-invitation?id=${invited.payload.id}`)))
      .toMatchObject({ status: 200, payload: { organizationName: 'Acme' } })

    const accepted = await call(guest, 'accept-invitation', {
      invitationId: invited.payload.id,
    })

    expect(accepted.status, JSON.stringify(accepted.payload)).toBe(200)
    expect(await roleOf(guest)).toBe('member')
    expect(await activeOrganizationOf(guest)).toBe('1')

    const memberId = await memberIdOf(organizationId, guest)
    const promoted = await call(owner, 'update-member-role', {
      organizationId, memberId, role: 'admin',
    })

    expect(promoted.status, JSON.stringify(promoted.payload)).toBe(200)
    expect(await roleOf(guest)).toBe('admin')

    const listed = await call(
      guest,
      `list-members?organizationId=${organizationId}&limit=10`,
    )

    expect(listed).toMatchObject({ status: 200, payload: { total: 2 } })

    const removed = await call(owner, 'remove-member', {
      organizationId, memberIdOrEmail: memberId,
    })

    expect(removed.status, JSON.stringify(removed.payload)).toBe(200)
    expect(await roleOf(guest)).toBeUndefined()
    expect(await call(guest, 'get-organization?organizationId=1'))
      .toMatchObject({ status: 403 })
    expect((await call(guest, 'list')).payload).toEqual([])
  })

  it('renames, leaves and deletes', async () => {
    const owner = await createPerson('owner', { canCreate: true })
    const member = await createPerson('member')
    const organizationId = await createOrganization(owner)

    await addMember(organizationId, member, 'member')
    await invite(owner, organizationId, 'later@example.test')

    expect((await call(owner, 'update', {
      organizationId, data: { name: '  Acme Labs  ', slug: 'acme-labs' },
    })).status).toBe(200)
    expect((await db().select().from(schema.organizations))[0])
      .toMatchObject({ name: 'Acme Labs', slug: 'acme-labs', seats: null })
    expect((await call(member, 'leave', { organizationId })).status).toBe(200)
    expect(await call(owner, 'leave', { organizationId }))
      .toMatchObject({ status: 400 })
    expect((await call(owner, 'delete', { organizationId })).status).toBe(200)

    expect(await db().select().from(schema.organizations)).toEqual([])
    expect(await db().select().from(schema.organizationMembers)).toEqual([])
    expect(await db().select().from(schema.organizationInvitations))
      .toEqual([])
    expect(await activeOrganizationOf(owner)).toBeNull()
  })

  it('keeps one account in several organizations and in none', async () => {
    const owner = await createPerson('owner', { canCreate: true })
    const first = await createOrganization(owner, 'first')
    const second = await createOrganization(owner, 'second')

    expect((await call(owner, 'list')).payload).toHaveLength(2)
    expect(await activeOrganizationOf(owner)).toBe(second)
    await call(owner, 'set-active', { organizationId: first })
    expect(await activeOrganizationOf(owner)).toBe(first)
    await call(owner, 'set-active', { organizationId: null })
    expect(await activeOrganizationOf(owner)).toBeNull()
    expect((await call(owner, 'create', { name: 'Other', slug: 'first' }))
      .status).toBe(400)
  })

  describe('who is refused', () => {
    it('hides everything without the feature', async () => {
      const owner = await createPerson('owner', { canCreate: true })
      const stranger = await createPerson('stranger', { canUse: false })
      const organizationId = await createOrganization(owner)
      const invited = await invite(owner, organizationId, stranger.email)

      for (const [path, body] of [
        ['list', undefined],
        ['list-user-invitations', undefined],
        ['create', { name: 'Mine', slug: 'mine' }],
        ['accept-invitation', { invitationId: invited.payload.id }],
      ] as const) {
        expect((await call(stranger, path, body)).status, path).toBe(404)
      }

      expect((await call(null, 'list')).status).toBe(401)
    })

    it('lets only the allowed people create an organization', async () => {
      const person = await createPerson('person')

      expect((await call(person, 'create', { name: 'Mine', slug: 'mine' }))
        .status).toBe(403)
      expect(await db().select().from(schema.organizations)).toEqual([])
    })

    it('refuses every change and list by a member and a stranger', async () => {
      const owner = await createPerson('owner', { canCreate: true })
      const member = await createPerson('member')
      const stranger = await createPerson('stranger')
      const organizationId = await createOrganization(owner)

      await addMember(organizationId, member, 'member')

      const invited = await invite(owner, organizationId, 'new@example.test')
      const ownerId = await memberIdOf(organizationId, owner)
      const memberId = await memberIdOf(organizationId, member)
      const before = await db().select().from(schema.organizationMembers)

      for (const person of [member, stranger]) {
        for (const [path, body] of [
          ['update', { organizationId, data: { name: 'Taken' } }],
          ['delete', { organizationId }],
          ['invite-member', {
            organizationId, email: 'friend@example.test', role: 'member',
          }],
          ['cancel-invitation', { invitationId: invited.payload.id }],
          ['remove-member', { organizationId, memberIdOrEmail: ownerId }],
          ['update-member-role', { organizationId, memberId, role: 'admin' }],
          [`list-members?organizationId=${organizationId}`, undefined],
          [`list-invitations?organizationId=${organizationId}`, undefined],
        ] as const) {
          const { status } = await call(person, path, body)

          expect([400, 401, 403], `${person.email} ${path}`).toContain(status)
        }
      }

      expect(await call(stranger, 'set-active', { organizationId }))
        .toMatchObject({ status: 403 })
      expect(await db().select().from(schema.organizationMembers))
        .toEqual(before)
      expect(await db().select().from(schema.organizationInvitations))
        .toMatchObject([{ status: 'pending' }])
      expect(await db().select().from(schema.organizations))
        .toMatchObject([{ name: 'Acme' }])
    })

    it('keeps the owner out of reach of an admin', async () => {
      const owner = await createPerson('owner', { canCreate: true })
      const admin = await createPerson('admin')
      const organizationId = await createOrganization(owner)
      const adminId = await addMember(organizationId, admin, 'admin')
      const ownerId = await memberIdOf(organizationId, owner)

      for (const [path, body] of [
        ['delete', { organizationId }],
        ['remove-member', { organizationId, memberIdOrEmail: ownerId }],
        ['update-member-role', {
          organizationId, memberId: ownerId, role: 'member',
        }],
        ['update-member-role', {
          organizationId, memberId: adminId, role: 'owner',
        }],
        ['invite-member', {
          organizationId, email: 'second@example.test', role: 'owner',
        }],
      ] as const) {
        const { status } = await call(admin, path, body)

        expect([400, 403], path).toContain(status)
      }

      expect(await roleOf(owner)).toBe('owner')
      expect(await roleOf(admin)).toBe('admin')
      expect((await invite(admin, organizationId, 'new@example.test')).status)
        .toBe(200)
    })

    it('does not reach a member of another organization', async () => {
      const owner = await createPerson('owner', { canCreate: true })
      const other = await createPerson('other', { canCreate: true })
      const worker = await createPerson('worker')
      const mine = await createOrganization(owner, 'mine')
      const theirs = await createOrganization(other, 'theirs')
      const workerId = await addMember(theirs, worker, 'member')
      const invited = await invite(other, theirs, 'new@example.test')

      for (const [path, body] of [
        ['remove-member', {
          organizationId: mine, memberIdOrEmail: workerId,
        }],
        ['update-member-role', {
          organizationId: mine, memberId: workerId, role: 'admin',
        }],
        ['cancel-invitation', { invitationId: invited.payload.id }],
      ] as const) {
        const { status } = await call(owner, path, body)

        expect([400, 403], path).toContain(status)
      }

      expect(await roleOf(worker)).toBe('member')
    })

    it('needs two-factor authentication and a fresh code', async () => {
      const owner = await createPerson('owner', { canCreate: true })
      const organizationId = await createOrganization(owner)
      const list = `list-members?organizationId=${organizationId}`

      await db().update(schema.sessions).set({ steppedUpAt: null })

      expect(await invite(owner, organizationId, 'new@example.test'))
        .toMatchObject({
          status: 403, payload: { code: ADMIN_STEP_UP_REQUIRED },
        })
      expect((await call(owner, list)).status).toBe(200)

      await db().update(schema.sessions).set({ steppedUpAt: new Date() })
      await db().update(schema.users).set({ twoFactorEnabled: false })

      for (const [path, body] of [
        [list, undefined],
        ['delete', { organizationId }],
        ['create', { name: 'Second', slug: 'second' }],
      ] as const) {
        expect(await call(owner, path, body), path).toMatchObject({
          status: 403,
          payload: { code: ORGANIZATION_TWO_FACTOR_REQUIRED },
        })
      }

      expect((await call(owner, 'list')).status).toBe(200)
    })
  })

  describe('the last owner', () => {
    // Two owners who act at the same moment both count two owners before
    // either write. SQLite in this harness never overlaps two requests, so
    // the count is made stale by hand.
    async function countTwoOwners() {
      const { useServerAuth } = await import('~~/server/utils/auth')
      const { adapter } = await useServerAuth().$context
      const findMany = adapter.findMany.bind(adapter)

      vi.spyOn(adapter, 'findMany').mockImplementation(async (query) => {
        const rows = await findMany(query)

        return (query.model === 'member' ? [...rows, ...rows] : rows) as never
      })
    }

    it.each(['leave', 'remove-member', 'update-member-role'])(
      'stays when %s counted an owner who is gone', async (path) => {
        const owner = await createPerson('owner', { canCreate: true })
        const member = await createPerson('member')
        const organizationId = await createOrganization(owner)
        const ownerId = await memberIdOf(organizationId, owner)

        await addMember(organizationId, member, 'member')
        await countTwoOwners()

        const answer = await call(owner, path, {
          'leave': { organizationId },
          'remove-member': { organizationId, memberIdOrEmail: ownerId },
          'update-member-role': {
            organizationId, memberId: ownerId, role: 'member',
          },
        }[path])

        expect(answer).toMatchObject({
          status: 400,
          payload: {
            code: 'YOU_CANNOT_LEAVE_THE_ORGANIZATION_WITHOUT_AN_OWNER',
          },
        })
        expect(await roleOf(owner)).toBe('owner')
      })

    it('is kept by the database, whatever the code does', async () => {
      const owner = await createPerson('owner', { canCreate: true })
      const second = await createPerson('second')
      const organizationId = await createOrganization(owner)
      const { organizationMembers, organizations } = schema

      await addMember(organizationId, second, 'owner')
      await expect(db().delete(organizationMembers)).rejects.toThrow()
      await expect(db().update(organizationMembers).set({ role: 'member' }))
        .rejects.toThrow()
      expect(await db().select().from(organizationMembers))
        .toMatchObject([{ role: 'owner' }, { role: 'owner' }])

      await db().delete(organizationMembers)
        .where(eq(organizationMembers.userId, owner.id))
      expect(await roleOf(second)).toBe('owner')

      await db().delete(organizations)
      await db().delete(organizationMembers)
      expect(await db().select().from(organizationMembers)).toEqual([])
    })
  })

  describe('a member who lost the feature', () => {
    it('can still hand over, leave and delete', async () => {
      const owner = await createPerson('owner', { canCreate: true })
      const member = await createPerson('member')
      const first = await createOrganization(owner, 'first')
      const second = await createOrganization(owner, 'second')
      const memberId = await addMember(first, member, 'member')

      await addMember(second, member, 'member')
      await db().delete(schema.featureGrants)

      expect((await call(owner, 'list')).payload).toHaveLength(2)
      expect(await call(owner, `list-members?organizationId=${first}`))
        .toMatchObject({ status: 200, payload: { total: 2 } })
      expect((await call(owner, 'update-member-role', {
        organizationId: first, memberId, role: 'owner',
      })).status).toBe(200)
      expect((await call(owner, 'leave', { organizationId: first })).status)
        .toBe(200)
      expect((await call(member, 'delete', { organizationId: second })).status)
        .toBe(403)
      expect((await call(owner, 'delete', { organizationId: second })).status)
        .toBe(200)
      expect(await db().select().from(schema.organizationMembers))
        .toMatchObject([{ userId: member.id, role: 'owner' }])
    })

    it('gets nothing else, and a stranger gets nothing', async () => {
      const owner = await createPerson('owner', { canCreate: true })
      const stranger = await createPerson('stranger')
      const organizationId = await createOrganization(owner)
      const { ORGANIZATION_REQUEST_RULES } = await import(
        '~~/server/utils/organizations/guard'
      )

      await db().delete(schema.featureGrants)

      for (const [path, rule] of Object.entries(ORGANIZATION_REQUEST_RULES)) {
        const name = path.replace('/organization/', '')

        expect((await call(stranger, name)).status, name).toBe(404)

        if (!rule.isWayOut) {
          expect((await call(owner, name)).status, name).toBe(404)
        }
      }

      expect((await call(stranger, 'leave', { organizationId })).status)
        .toBe(404)
    })
  })

  describe('a suspended organization', () => {
    it('keeps the ways out and refuses the rest', async () => {
      const owner = await createPerson('owner', { canCreate: true })
      const member = await createPerson('member')
      const guest = await createPerson('guest')
      const stranger = await createPerson('stranger')
      const organizationId = await createOrganization(owner)
      const memberId = await addMember(organizationId, member, 'member')
      const { payload: invitation } = await invite(
        owner, organizationId, guest.email,
      )

      await db().update(schema.organizations)
        .set({ suspendedAt: new Date() })

      for (const [person, path, body] of [
        [owner, 'update', { organizationId, data: { name: 'New' } }],
        [owner, 'invite-member', {
          organizationId, email: 'new@example.test', role: 'member',
        }],
        [owner, 'remove-member', {
          organizationId, memberIdOrEmail: memberId,
        }],
        [owner, `list-invitations?organizationId=${organizationId}`],
        [member, 'set-active', { organizationId }],
        [member, `get-organization?organizationId=${organizationId}`],
        [guest, 'accept-invitation', { invitationId: invitation.id }],
      ] as const) {
        expect(await call(person, path, body), path).toMatchObject({
          status: 403, payload: { code: ORGANIZATION_SUSPENDED_CODE },
        })
      }

      expect((await call(stranger, 'set-active', { organizationId }))
        .payload.code).not.toBe(ORGANIZATION_SUSPENDED_CODE)
      expect(await roleOf(guest)).toBeUndefined()
      expect((await call(owner, 'update-member-role', {
        organizationId, memberId, role: 'owner',
      })).status).toBe(200)
      expect((await call(owner, 'leave', { organizationId })).status).toBe(200)
      expect((await call(member, 'delete', { organizationId })).status)
        .toBe(200)
    })
  })

  it('reads who may create one from the database, not a cache', async () => {
    const owner = await createPerson('owner', { canCreate: true })
    const { loadOrganizationAccess } = await import(
      '~~/server/utils/organizations/access'
    )

    harness.kv.values.set('features:config:v1', '[]')
    await db().insert(schema.featureFlagRules).values({
      flag: 'organizations.create', enabled: false, salt: 'salt',
    })

    expect(await loadOrganizationAccess(db() as never, owner.id))
      .toMatchObject({ canUse: true, canCreate: false })
  })

  describe('invitations', () => {
    it('of an owner are canceled by an owner, and only while open', async () => {
      const owner = await createPerson('owner', { canCreate: true })
      const admin = await createPerson('admin')
      const guest = await createPerson('guest')
      const organizationId = await createOrganization(owner)

      await addMember(organizationId, admin, 'admin')

      const forOwner = await invite(
        owner, organizationId, 'second@example.test', 'owner',
      )
      const accepted = await invite(owner, organizationId, guest.email)

      await call(guest, 'accept-invitation', {
        invitationId: accepted.payload.id,
      })

      expect((await call(admin, 'cancel-invitation', {
        invitationId: forOwner.payload.id,
      })).status).toBe(403)
      expect((await call(owner, 'cancel-invitation', {
        invitationId: accepted.payload.id,
      })).status).toBe(400)
      expect(await db().select().from(schema.organizationInvitations))
        .toMatchObject([{ status: 'pending' }, { status: 'accepted' }])
      expect((await call(owner, 'cancel-invitation', {
        invitationId: forOwner.payload.id,
      })).status).toBe(200)
    })

    it('do not bring a removed person back', async () => {
      const owner = await createPerson('owner', { canCreate: true })
      const guest = await createPerson('guest')
      const organizationId = await createOrganization(owner)
      const { payload } = await invite(owner, organizationId, guest.email)
      const memberId = await addMember(organizationId, guest, 'member')

      expect((await call(owner, 'remove-member', {
        organizationId, memberIdOrEmail: memberId,
      })).status).toBe(200)
      expect((await call(guest, 'accept-invitation', {
        invitationId: payload.id,
      })).status).toBe(400)
      expect(await roleOf(guest)).toBeUndefined()
    })

    it('open the way back that a removal closes', async () => {
      const owner = await createPerson('owner', { canCreate: true })
      const guest = await createPerson('guest')
      const organizationId = await createOrganization(owner)
      const joiner = { userId: guest.id, email: guest.email }
      const now = new Date()
      const { findJoinableOrganization, joinOrganization } = await import(
        '~~/server/utils/organizations/join'
      )

      await db().insert(schema.organizationDomains).values({
        organizationId: Number(organizationId),
        domain: 'example.test',
        token: 'token',
        joinMode: 'join',
        verifiedAt: now,
        provenAt: now,
        checkedAt: now,
      })

      expect(await joinOrganization(db(), joiner, Number(organizationId)))
        .toBe(true)

      const [membership] = await db().select()
        .from(schema.organizationMembers)
        .where(eq(schema.organizationMembers.userId, guest.id))

      expect((await call(guest, 'leave', { organizationId })).status).toBe(200)
      expect(await joinOrganization(db(), joiner, Number(organizationId)))
        .toBe(true)
      expect((await call(owner, 'remove-member', {
        organizationId,
        memberIdOrEmail: String(membership!.id + 1),
      })).status).toBe(200)
      expect(await findJoinableOrganization(db(), joiner)).toBeNull()
      expect(await joinOrganization(db(), joiner, Number(organizationId)))
        .toBe(false)

      const { payload } = await invite(owner, organizationId, guest.email)

      expect((await call(guest, 'accept-invitation', {
        invitationId: payload.id,
      })).status).toBe(200)
      expect(await db().select().from(schema.organizationJoinRequests))
        .toEqual([])
      expect((await call(guest, 'leave', { organizationId })).status).toBe(200)
      expect(await joinOrganization(db(), joiner, Number(organizationId)))
        .toBe(true)

      await db().insert(schema.organizationJoinRequests).values({
        organizationId: Number(organizationId), userId: 999, status: 'removed',
      })
      expect((await call(owner, 'delete', { organizationId })).status)
        .toBe(200)
      expect(await db().select().from(schema.organizationDomains)).toEqual([])
      expect(await db().select().from(schema.organizationJoinRequests))
        .toEqual([])
    })

    it('belong to one verified address', async () => {
      const owner = await createPerson('owner', { canCreate: true })
      const guest = await createPerson('guest', { isEmailVerified: false })
      const stranger = await createPerson('stranger')
      const organizationId = await createOrganization(owner)
      const { payload } = await invite(owner, organizationId, guest.email)

      for (const person of [guest, stranger]) {
        for (const [path, body] of [
          [`get-invitation?id=${payload.id}`, undefined],
          ['accept-invitation', { invitationId: payload.id }],
          ['reject-invitation', { invitationId: payload.id }],
        ] as const) {
          expect((await call(person, path, body)).status, path).toBe(403)
        }

        expect(await roleOf(person)).toBeUndefined()
      }
    })

    it.each(['removed', 'member'] as const)(
      'stop working when the inviter is %s', async (state) => {
        const owner = await createPerson('owner', { canCreate: true })
        const admin = await createPerson('admin')
        const guest = await createPerson('guest')
        const organizationId = await createOrganization(owner)
        const adminId = await addMember(organizationId, admin, 'admin')
        const invited = await invite(admin, organizationId, guest.email)

        if (state === 'removed') {
          await call(owner, 'remove-member', {
            organizationId, memberIdOrEmail: adminId,
          })
        } else {
          await call(owner, 'update-member-role', {
            organizationId, memberId: adminId, role: 'member',
          })
        }

        const body = { invitationId: invited.payload.id }

        expect(await call(guest, 'accept-invitation', body)).toMatchObject({
          status: 403, payload: { code: 'INVITATION_NO_LONGER_VALID' },
        })
        expect(await roleOf(guest)).toBeUndefined()

        await db().update(schema.organizationMembers).set({ role: 'admin' })
          .where(eq(schema.organizationMembers.userId, admin.id))
      })

    it('work once, and not after they expire or are canceled', async () => {
      const owner = await createPerson('owner', { canCreate: true })
      const guest = await createPerson('guest')
      const organizationId = await createOrganization(owner)
      const first = await invite(owner, organizationId, guest.email)

      await call(owner, 'cancel-invitation', {
        invitationId: first.payload.id,
      })
      expect((await call(guest, 'accept-invitation', {
        invitationId: first.payload.id,
      })).status).toBe(400)

      const second = await invite(owner, organizationId, guest.email)
      const body = { invitationId: second.payload.id }

      await db().update(schema.organizationInvitations)
        .set({ expiresAt: new Date(Date.now() - 1000) })
      expect((await call(guest, 'accept-invitation', body)).status).toBe(400)

      await db().update(schema.organizationInvitations)
        .set({ expiresAt: new Date(Date.now() + 60_000) })

      const answers = await Promise.all([
        call(guest, 'accept-invitation', body),
        call(guest, 'accept-invitation', body),
      ])

      expect(answers.filter(answer => answer.status === 200)).toHaveLength(1)
      expect(await db().select().from(schema.organizationMembers))
        .toHaveLength(2)
    })

    it('stop at the number of seats of the organization', async () => {
      const owner = await createPerson('owner', { canCreate: true })
      const guest = await createPerson('guest')
      const organizationId = await createOrganization(owner)

      expect(DEFAULT_ORGANIZATION_SEATS).toBeGreaterThan(2)
      await db().update(schema.organizations).set({ seats: 2 })

      const invited = await invite(owner, organizationId, guest.email)

      expect(invited.status).toBe(200)
      expect((await invite(owner, organizationId, 'late@example.test')).status)
        .toBe(403)

      await db().update(schema.organizations).set({ seats: 1 })
      expect((await call(guest, 'accept-invitation', {
        invitationId: invited.payload.id,
      })).status).toBe(403)
      expect(await roleOf(guest)).toBeUndefined()
    })
  })

  describe('input', () => {
    it('takes only the fields that Besidka uses', async () => {
      const owner = await createPerson('owner', { canCreate: true })
      const organizationId = await createOrganization(owner)

      for (const [path, body] of [
        ['create', { name: 'Big', slug: 'big', seats: 500 }],
        ['create', { name: 'Logo', slug: 'logo', logo: 'https://x.test/a' }],
        ['create', { name: 'Meta', slug: 'meta', metadata: { a: 1 } }],
        ['create', { name: 'For other', slug: 'other', userId: '2' }],
        ['create', { name: 'Slug', slug: 'Bad Slug' }],
        ['create', { name: '   ', slug: 'blank' }],
        ['update', { organizationId, data: { seats: 500 } }],
        ['update', { organizationId, data: {} }],
        ['update', { data: { name: 'No id' } }],
        ['delete', { organizationId: '01' }],
        ['delete', { organizationId: ' 1' }],
        ['invite-member', {
          organizationId, email: 'a@example.test', role: 'admin,owner',
        }],
        ['invite-member', {
          organizationId, email: 'a@example.test', role: ['member'],
        }],
        ['list-members', undefined],
        ['list-members?organizationId=1&organizationSlug=acme', undefined],
        ['list-members?organizationId=1&filterField=role', undefined],
        ['remove-member?organizationId=1', {
          organizationId, memberIdOrEmail: '1',
        }],
      ] as const) {
        expect(
          (await call(owner, path, body)).status,
          `${path} ${JSON.stringify(body)}`,
        ).toBe(400)
      }

      expect(await db().select().from(schema.organizations))
        .toMatchObject([{ slug: 'acme', seats: null }])
    })

    it('answers only on the listed endpoints', async () => {
      const { organization } = await import('better-auth/plugins')
      const { ORGANIZATION_REQUEST_RULES } = await import(
        '~~/server/utils/organizations/guard'
      )
      const owner = await createPerson('owner', { canCreate: true })

      await createOrganization(owner)

      const plugin = organization({
        teams: { enabled: true },
        dynamicAccessControl: { enabled: true },
      })
      const paths = Object.values(plugin.endpoints).flatMap((endpoint) => {
        const { path } = endpoint as { path?: string }

        return path ? [path] : []
      })

      expect(paths).toEqual(
        expect.arrayContaining(Object.keys(ORGANIZATION_REQUEST_RULES)),
      )

      const closed = paths.filter((path) => {
        return !Object.hasOwn(ORGANIZATION_REQUEST_RULES, path)
      })

      expect(closed).toContain('/organization/get-full-organization')

      for (const path of closed) {
        const name = path.replace('/organization/', '')

        expect((await call(owner, name)).status, path).toBe(404)
        expect((await call(owner, name, {})).status, path).toBe(404)
      }
    })
  })

  describe('invitation emails', () => {
    function sentEmails() {
      return vi.mocked(sendTemplateEmail).mock.calls.map(([email]) => email)
    }

    it('sends the link to the address and says that it did', async () => {
      const owner = await createPerson('owner', { canCreate: true })
      const organizationId = await createOrganization(owner)
      const invited = await invite(owner, organizationId, 'New@Example.test')

      expect(invited.payload).toMatchObject({
        isEmailSent: true,
        inviterId: String(owner.id),
      })
      expect(sentEmails()).toMatchObject([{
        to: 'new@example.test',
        subject: 'Join Acme on Besidka',
        template: 'ActionEmail',
        props: {
          intro: expect.stringContaining('owner (owner@example.test)'),
          url: `https://besidka.com/organizations/invitations/${
            invited.payload.id
          }`,
        },
      }])
    })

    it('keeps the invitation when the email fails', async () => {
      const owner = await createPerson('owner', { canCreate: true })
      const organizationId = await createOrganization(owner)

      vi.mocked(sendTemplateEmail).mockRejectedValueOnce(new Error('quota'))

      const invited = await invite(owner, organizationId, 'new@example.test')

      expect(invited).toMatchObject({
        status: 200,
        payload: { isEmailSent: false },
      })
      expect(await db().select().from(schema.organizationInvitations))
        .toMatchObject([{ status: 'pending' }])
    })

    it('stops the emails to one address after five in a day', async () => {
      const owner = await createPerson('owner', { canCreate: true })
      const organizationId = await createOrganization(owner)
      const body = {
        organizationId,
        email: 'new@example.test',
        role: 'member',
        resend: true,
      }
      const results: unknown[] = []

      for (let attempt = 0; attempt < 6; attempt++) {
        const response = await harness.request(
          '/api/auth/organization/invite-member',
          { body, cookie: owner.cookie },
        )

        results.push((await response.json() as Payload).isEmailSent)
      }

      expect(results).toEqual([true, true, true, true, true, false])
      expect(sentEmails()).toHaveLength(5)
      expect(await db().select().from(schema.organizationInvitations))
        .toHaveLength(1)
    })

    it('counts emails to one address again after a day', async () => {
      const owner = await createPerson('owner', { canCreate: true })
      const organizationId = await createOrganization(owner)
      const emails = schema.organizationInvitationEmails
      const isSent = async () => {
        return (await call(owner, 'invite-member', {
          organizationId,
          email: 'new@example.test',
          role: 'member',
          resend: true,
        })).payload.isEmailSent
      }

      expect(await isSent()).toBe(true)

      const [row] = await db().select().from(emails)

      expect(row!.recipientHash).not.toContain('new@example.test')
      await db().insert(emails).values(Array.from({ length: 4 }, () => {
        return { recipientHash: row!.recipientHash, senderId: 999 }
      }))
      expect(await isSent()).toBe(false)

      await db().update(emails).set({
        createdAt: new Date(Date.now() - 25 * 60 * 60 * 1000),
      })
      expect(await isSent()).toBe(true)
    })

    it('stops a sender after fifty emails in a day', async () => {
      const owner = await createPerson('owner', { canCreate: true })
      const organizationId = await createOrganization(owner)

      for (let index = 0; index < 50; index++) {
        await db().insert(schema.organizationInvitationEmails).values({
          recipientHash: `other-${index}`,
          senderId: owner.id,
        })
      }

      expect((await invite(owner, organizationId, 'new@example.test')).payload)
        .toMatchObject({ isEmailSent: false })
      expect(sentEmails()).toEqual([])
    })

    it('makes whoever sends it again answer for it', async () => {
      const owner = await createPerson('owner', { canCreate: true })
      const admin = await createPerson('admin')
      const guest = await createPerson('guest')
      const organizationId = await createOrganization(owner)
      const memberId = await addMember(organizationId, admin, 'admin')
      const invited = await invite(admin, organizationId, guest.email)

      await call(owner, 'remove-member', {
        organizationId, memberIdOrEmail: memberId,
      })

      const accept = () => call(guest, 'accept-invitation', {
        invitationId: invited.payload.id,
      })

      expect((await accept()).status).toBe(403)

      const resent = await call(owner, 'invite-member', {
        organizationId, email: guest.email, role: 'member', resend: true,
      })

      expect(resent.payload).toMatchObject({
        id: invited.payload.id,
        inviterId: String(owner.id),
      })
      expect((await accept()).status).toBe(200)
    })

    it('replaces an expired invitation with a new one', async () => {
      const owner = await createPerson('owner', { canCreate: true })
      const organizationId = await createOrganization(owner)

      await invite(owner, organizationId, 'new@example.test')
      await db().update(schema.organizationInvitations)
        .set({ expiresAt: new Date(Date.now() - 60_000) })
      await call(owner, 'invite-member', {
        organizationId,
        email: 'new@example.test',
        role: 'member',
        resend: true,
      })

      expect(await db().select().from(schema.organizationInvitations))
        .toMatchObject([{ status: 'canceled' }, { status: 'pending' }])
    })
  })

  describe('the keys and the running work', () => {
    async function startCall(person: Person, organizationId: string) {
      await db().insert(schema.voiceCalls).values({
        userId: person.id,
        organizationId: Number(organizationId),
        provider: 'chained',
        model: 'chained',
        voice: 'none',
        startedAt: new Date(),
      })
    }

    async function reasons() {
      return (await db().select().from(schema.voiceCalls))
        .map(row => row.endReason)
    }

    it('end for a removed person and for one who leaves', async () => {
      const owner = await createPerson('owner', { canCreate: true })
      const removed = await createPerson('removed')
      const leaver = await createPerson('leaver')
      const organizationId = await createOrganization(owner)

      for (const person of [removed, leaver]) {
        await addMember(organizationId, person, 'member')
        await startCall(person, organizationId)
      }

      const removedMember = await db().query.organizationMembers.findFirst({
        where: { userId: removed.id },
      })

      await startCall(owner, organizationId)

      expect((await call(owner, 'remove-member', {
        organizationId, memberIdOrEmail: String(removedMember!.id),
      })).status).toBe(200)
      expect(await reasons()).toEqual(['access-ended', null, null])

      expect((await call(leaver, 'leave', { organizationId })).status)
        .toBe(200)
      expect(await reasons()).toEqual(['access-ended', 'access-ended', null])
    })

    it('stay when the only owner cannot leave', async () => {
      const owner = await createPerson('owner', { canCreate: true })
      const organizationId = await createOrganization(owner)

      await startCall(owner, organizationId)

      expect((await call(owner, 'leave', { organizationId })).status)
        .toBe(400)
      expect(await reasons()).toEqual([null])
    })

    it('go with the organization', async () => {
      const owner = await createPerson('owner', { canCreate: true })
      const organizationId = await createOrganization(owner)
      const change = {
        organizationId: Number(organizationId), actorUserId: owner.id,
      }
      const { saveOrganizationKey } = await import(
        '~~/server/utils/keys/organization-store'
      )

      await saveOrganizationKey(db(), change, {
        provider: 'openai', encryptedApiKey: 'encrypted',
      })
      await startCall(owner, organizationId)

      expect((await call(owner, 'delete', { organizationId })).status)
        .toBe(200)
      expect(await reasons()).toEqual(['access-ended'])
      expect(await db().select().from(schema.organizationKeys)).toEqual([])
      expect(await db().select().from(schema.organizationKeyEvents))
        .toEqual([])
    })
  })

  it('deletes the logos together with the organization', async () => {
    const storage = {
      list: vi.fn(async () => {
        return { objects: [{ key: 'organization-logos/1/logo.png' }] }
      }),
      delete: vi.fn(async () => {}),
    }

    vi.stubGlobal('useFileStorage', () => storage)

    const owner = await createPerson('owner', { canCreate: true })
    const organizationId = await createOrganization(owner)

    expect((await call(owner, 'delete', { organizationId })).status).toBe(200)
    expect(storage.list).toHaveBeenCalledWith({
      prefix: 'organization-logos/1/',
    })
    expect(storage.delete).toHaveBeenCalledWith([
      'organization-logos/1/logo.png',
    ])
  })

  describe('account deletion', () => {
    function requestDeletion(person: Person) {
      harness.kv.values.clear()

      return harness.request('/api/auth/delete-user', {
        body: { callbackURL: '/' },
        cookie: person.cookie,
      })
    }

    it('waits until a shared organization has another owner', async () => {
      const owner = await createPerson('owner', { canCreate: true })
      const member = await createPerson('member')
      const organizationId = await createOrganization(owner)

      await addMember(organizationId, member, 'admin')

      const refused = await requestDeletion(owner)

      expect(refused.status).toBe(409)
      expect(await refused.json()).toMatchObject({
        code: ORGANIZATION_SOLE_OWNER,
      })

      await db().update(schema.organizationMembers).set({ role: 'owner' })
      expect((await requestDeletion(owner)).status).toBe(200)
    })

    it('stops when the other owner left after the check', async () => {
      const { purgeUserOrganizations } = await import(
        '~~/server/utils/organizations/cleanup'
      )
      const owner = await createPerson('owner', { canCreate: true })
      const member = await createPerson('member')
      const organizationId = await createOrganization(owner)

      await addMember(organizationId, member, 'member')

      await expect(purgeUserOrganizations(db(), owner.id)).rejects
        .toMatchObject({ body: { code: ORGANIZATION_SOLE_OWNER } })
      expect(await roleOf(owner)).toBe('owner')
      expect(await db().select().from(schema.organizations)).toHaveLength(1)
    })

    it('takes the memberships, own organizations and invitations', async () => {
      const { purgeUserOrganizations } = await import(
        '~~/server/utils/organizations/cleanup'
      )
      const owner = await createPerson('owner', { canCreate: true })
      const leaver = await createPerson('leaver', { canCreate: true })
      const shared = await createOrganization(owner, 'shared')
      const invited = await createOrganization(owner, 'invited')

      await createOrganization(leaver, 'alone')
      await addMember(shared, leaver, 'admin')
      await invite(leaver, shared, 'by-leaver@example.test')
      await invite(owner, invited, leaver.email)
      await invite(owner, shared, 'stays@example.test')
      await db().insert(schema.organizationJoinRequests).values(
        [leaver.id, owner.id].map((userId) => {
          return {
            organizationId: 999, userId, status: 'declined' as const,
          }
        }),
      )

      expect(await purgeUserOrganizations(db(), leaver.id)).toEqual({
        organizationsDeleted: 1,
        organizationMembershipsDeleted: 2,
        organizationInvitationsDeleted: 2,
      })
      expect(await db().select().from(schema.organizations))
        .toMatchObject([{ slug: 'shared' }, { slug: 'invited' }])
      expect(await db().select().from(schema.organizationInvitations))
        .toMatchObject([{ email: 'stays@example.test' }])
      expect(await db().select().from(schema.organizationJoinRequests))
        .toMatchObject([{ userId: owner.id }])
      expect(await db().select().from(schema.organizationInvitationEmails))
        .toMatchObject([
          { senderId: 0 }, { senderId: owner.id }, { senderId: owner.id },
        ])
      expect(await purgeUserOrganizations(db(), 999)).toEqual({
        organizationsDeleted: 0,
        organizationMembershipsDeleted: 0,
        organizationInvitationsDeleted: 0,
      })
    })
  })
})
