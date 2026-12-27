import { eq } from 'drizzle-orm'
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import type { OrganizationRole } from '#shared/utils/organizations'
import { ADMIN_STEP_UP_REQUIRED } from '#shared/utils/admin-step-up'
import {
  ORGANIZATION_SUSPENDED_CODE,
  ORGANIZATION_TWO_FACTOR_REQUIRED,
} from '#shared/utils/organizations'
import * as schema from '~~/server/db/schema'
import {
  createMemoryExtractionTestDb,
  seedUser,
} from '../../setup/helpers/memory-extraction-db'
import type {
  MemoryExtractionTestDb,
} from '../../setup/helpers/memory-extraction-db'

const DAY_IN_MS = 24 * 60 * 60 * 1000
const PNG = new Uint8Array([
  0x89, 0x50, 0x4E, 0x47, 0x0D, 0x0A, 0x1A, 0x0A,
  0, 0, 0, 13, 0x49, 0x48, 0x44, 0x52, 0, 0, 0, 1, 0, 0, 0, 1, 8, 2, 0, 0, 0,
  0x90, 0x77, 0x53, 0xDE,
  0, 0, 0, 0, 0x49, 0x45, 0x4E, 0x44, 0xAE, 0x42, 0x60, 0x82,
])

function withPngWidth(png: Uint8Array, width: number) {
  const copy = new Uint8Array(png)

  new DataView(copy.buffer).setUint32(16, width)

  return copy
}

interface Person {
  id: number
  email: string
}

interface RouteResult {
  status: number
  payload: any
  headers: Headers
}

const routes = {
  list: () => import('~~/server/api/v1/organizations/index.get'),
  invitation: () => {
    return import('~~/server/api/v1/organizations/invitations/[id].get')
  },
  detail: () => import('~~/server/api/v1/organizations/[slug]/index.get'),
  members: () => import('~~/server/api/v1/organizations/[slug]/members.get'),
  invitations: () => {
    return import('~~/server/api/v1/organizations/[slug]/invitations.get')
  },
  putLogo: () => {
    return import('~~/server/api/v1/organizations/[slug]/logo/index.put')
  },
  deleteLogo: () => {
    return import('~~/server/api/v1/organizations/[slug]/logo/index.delete')
  },
  getLogo: () => {
    return import('~~/server/api/v1/organizations/[slug]/logo/[name].get')
  },
}

describe('organization area routes', () => {
  let testDb: MemoryExtractionTestDb
  let previousCi: string | undefined
  let kvValues: Map<string, string>
  let objects: Map<string, { bytes: Uint8Array, contentType: string }>
  let viewer: Person | null

  function db() {
    return testDb.db
  }

  async function createPerson(
    name: string,
    options: {
      canUse?: boolean
      isEmailVerified?: boolean
      hasTwoFactor?: boolean
      isSteppedUp?: boolean
    } = {},
  ): Promise<Person> {
    const id = await seedUser(db())
    const email = `${name}@example.test`

    await db().update(schema.users).set({
      name,
      email,
      emailVerified: options.isEmailVerified !== false,
      twoFactorEnabled: options.hasTwoFactor !== false,
    }).where(eq(schema.users.id, id))
    await db().insert(schema.sessions).values({
      userId: id,
      token: `token-${id}`,
      expiresAt: new Date(Date.now() + DAY_IN_MS),
      steppedUpAt: options.isSteppedUp === false ? null : new Date(),
    })

    if (options.canUse !== false) {
      await db().insert(schema.featureGrants).values({
        userId: id, flag: 'organizations', effect: 'allow',
      })
    }

    return { id, email }
  }

  async function createOrganization(
    slug: string,
    members: [Person, OrganizationRole][],
    values: Partial<typeof schema.organizations.$inferInsert> = {},
  ): Promise<number> {
    const [organization] = await db().insert(schema.organizations)
      .values({ name: slug, slug, ...values })
      .returning()

    for (const [person, role] of members) {
      await db().insert(schema.organizationMembers).values({
        organizationId: organization!.id, userId: person.id, role,
      })
    }

    return organization!.id
  }

  async function createInvitation(
    organizationId: number,
    inviter: Person,
    email: string,
    values: Partial<typeof schema.organizationInvitations.$inferInsert> = {},
  ): Promise<string> {
    const [invitation] = await db().insert(schema.organizationInvitations)
      .values({
        organizationId,
        email,
        inviterId: inviter.id,
        role: 'member',
        status: 'pending',
        expiresAt: new Date(Date.now() + DAY_IN_MS),
        ...values,
      })
      .returning()

    return String(invitation!.id)
  }

  async function request(
    person: Person | null,
    route: keyof typeof routes,
    params: Record<string, string> = {},
    init: { query?: string, body?: Uint8Array, type?: string } = {},
  ): Promise<RouteResult> {
    viewer = person

    const url = new URL(`https://besidka.com/${init.query ?? ''}`)
    const event = {
      context: { params, log: { set: vi.fn() } },
      path: `${url.pathname}${url.search}`,
      url,
      req: new Request(url, init.body
        ? {
          method: 'PUT',
          body: init.body as BodyInit,
          headers: { 'content-type': init.type ?? 'image/png' },
        }
        : {}),
      res: { headers: new Headers() },
    }
    const handler = (await routes[route]()).default as unknown as (
      input: unknown,
    ) => Promise<unknown>

    try {
      const payload = await handler(event)

      return { status: 200, payload, headers: event.res.headers }
    } catch (exception) {
      const failure = exception as { status?: number }

      if (!failure.status) {
        throw exception
      }

      return {
        status: failure.status,
        payload: failure,
        headers: event.res.headers,
      }
    }
  }

  beforeEach(() => {
    previousCi = process.env.CI
    process.env.CI = ''
    testDb = createMemoryExtractionTestDb()
    kvValues = new Map()
    objects = new Map()
    vi.stubGlobal('useDb', () => testDb.db)
    vi.stubGlobal('useKV', () => ({
      get: async (key: string) => kvValues.get(key) ?? null,
      put: async (key: string, value: string) => {
        kvValues.set(key, value)
      },
      delete: async (key: string) => {
        kvValues.delete(key)
      },
    }))
    vi.stubGlobal('useFileStorage', () => ({
      put: async (
        key: string,
        bytes: Uint8Array,
        options: { httpMetadata: { contentType: string } },
      ) => {
        objects.set(key, {
          bytes, contentType: options.httpMetadata.contentType,
        })
      },
      get: async (key: string) => {
        const object = objects.get(key)

        return object
          ? {
            body: object.bytes,
            size: object.bytes.byteLength,
            httpMetadata: { contentType: object.contentType },
          }
          : null
      },
      delete: async (keys: string[]) => {
        keys.forEach(key => objects.delete(key))
      },
    }))
    vi.stubGlobal('useUserSession', async () => {
      return viewer
        ? {
          user: { id: String(viewer.id), email: viewer.email },
          session: { token: `token-${viewer.id}` },
        }
        : null
    })
    vi.stubGlobal('useUnauthorizedError', () => {
      throw Object.assign(new Error('Unauthorized'), { status: 401 })
    })
  })

  afterEach(() => {
    testDb.close()
    process.env.CI = previousCi
    vi.unstubAllGlobals()
  })

  it('lists my organizations and the invitations I can accept', async () => {
    const owner = await createPerson('owner')
    const admin = await createPerson('admin')
    const guest = await createPerson('guest')
    const first = await createOrganization('first', [[owner, 'owner']])
    const second = await createOrganization('second', [
      [owner, 'owner'], [admin, 'admin'],
    ])

    await createOrganization('mine', [[guest, 'member']])

    const open = await createInvitation(first, owner, guest.email)

    await createInvitation(second, admin, guest.email, { role: 'owner' })
    await createInvitation(first, guest, guest.email)
    await createInvitation(first, owner, guest.email, { status: 'canceled' })
    await createInvitation(first, owner, guest.email, {
      expiresAt: new Date(Date.now() - DAY_IN_MS),
    })
    await createInvitation(first, owner, 'other@example.test')

    const { payload, headers } = await request(guest, 'list')

    expect(payload).toMatchObject({
      organizations: [{ slug: 'mine', role: 'member', logoUrl: null }],
      invitations: [{
        id: open,
        organizationName: 'first',
        inviterName: 'owner',
        inviterEmail: 'owner@example.test',
      }],
      canUse: true,
      canCreate: false,
      isTwoFactorMissing: false,
    })
    expect(payload.invitations).toHaveLength(1)
    expect(headers.get('Cache-Control')).toBe('private, no-store')
    expect((await request(guest, 'invitation', { id: open })).status).toBe(200)
  })

  it('hides an invitation from everyone but its address', async () => {
    const owner = await createPerson('owner')
    const stranger = await createPerson('stranger')
    const unverified = await createPerson('new', { isEmailVerified: false })
    const withoutFlag = await createPerson('plain', { canUse: false })
    const organizationId = await createOrganization('acme', [[owner, 'owner']])
    const invitation = await createInvitation(
      organizationId, owner, 'someone@example.test',
    )
    const forUnverified = await createInvitation(
      organizationId, owner, unverified.email,
    )
    const forWithoutFlag = await createInvitation(
      organizationId, owner, withoutFlag.email,
    )

    for (const [person, id] of [
      [stranger, invitation],
      [owner, invitation],
      [unverified, forUnverified],
      [withoutFlag, forWithoutFlag],
      [stranger, `0${invitation}`],
      [stranger, 'x'],
    ] as const) {
      expect((await request(person, 'invitation', { id })).status).toBe(404)
    }

    expect((await request(null, 'invitation', { id: invitation })).status)
      .toBe(401)
  })

  it('shows each role what it may see', async () => {
    const owner = await createPerson('owner')
    const admin = await createPerson('admin')
    const member = await createPerson('member')
    const stranger = await createPerson('stranger')
    const params = { slug: 'acme' }
    const organizationId = await createOrganization('acme', [
      [member, 'member'], [admin, 'admin'], [owner, 'owner'],
    ], { seats: 5 })

    await createInvitation(organizationId, owner, 'a@example.test', {
      role: 'owner',
    })
    await createInvitation(organizationId, member, 'b@example.test')
    await createInvitation(organizationId, owner, 'c@example.test', {
      expiresAt: new Date(Date.now() - DAY_IN_MS),
    })

    expect((await request(owner, 'detail', params)).payload).toMatchObject({
      role: 'owner',
      seats: { total: 5, members: 3, openInvitations: 2, left: 0 },
    })
    expect((await request(owner, 'members', params)).payload).toMatchObject({
      total: 3,
      members: [
        { name: 'owner', isYou: true },
        { name: 'admin', isYou: false },
        { name: 'member', email: member.email },
      ],
    })
    expect((await request(owner, 'members', params, { query: '?page=2' }))
      .payload).toMatchObject({ total: 3, members: [] })
    expect((await request(owner, 'members', params, { query: '?page=x' }))
      .status).toBe(400)
    expect((await request(owner, 'invitations', params)).payload.invitations)
      .toMatchObject([
        { email: 'c@example.test', state: 'expired' },
        { email: 'b@example.test', state: 'blocked', inviterName: 'member' },
        { email: 'a@example.test', state: 'open', role: 'owner' },
      ])
    expect((await request(admin, 'invitations', params)).payload.invitations)
      .toHaveLength(2)

    expect((await request(member, 'detail', params)).payload)
      .toMatchObject({ role: 'member', seats: null })

    for (const route of ['members', 'invitations', 'putLogo'] as const) {
      expect((await request(member, route, params)).status).toBe(403)
      expect((await request(stranger, route, params)).status).toBe(404)
    }

    expect((await request(stranger, 'detail', params)).status).toBe(404)
  })

  it('keeps the ways out for an owner who lost the flag', async () => {
    const owner = await createPerson('owner', { canUse: false })
    const plain = await createPerson('plain', { canUse: false })
    const params = { slug: 'acme' }

    await createOrganization('acme', [[owner, 'owner']])

    expect((await request(owner, 'list')).payload)
      .toMatchObject({ canUse: false, organizations: [{ slug: 'acme' }] })
    expect((await request(owner, 'detail', params)).payload.canUse).toBe(false)
    expect((await request(owner, 'members', params)).status).toBe(200)
    expect((await request(owner, 'invitations', params)).status).toBe(404)
    expect((await request(owner, 'putLogo', params)).status).toBe(404)
    expect((await request(plain, 'list')).status).toBe(404)
  })

  it('keeps only the ways out while it is suspended', async () => {
    const owner = await createPerson('owner')
    const guest = await createPerson('guest')
    const params = { slug: 'acme' }
    const id = await createOrganization('acme', [[owner, 'owner']])
    const invitation = await createInvitation(id, owner, guest.email)

    await db().update(schema.organizations).set({ suspendedAt: new Date() })

    expect((await request(owner, 'list')).payload).toMatchObject({
      canUse: true, organizations: [{ slug: 'acme', isSuspended: true }],
    })
    expect((await request(owner, 'detail', params)).payload)
      .toMatchObject({ canUse: false, isSuspended: true })
    expect((await request(owner, 'members', params)).status).toBe(200)

    for (const route of ['invitations', 'putLogo', 'deleteLogo'] as const) {
      expect((await request(owner, route, params)).payload.code)
        .toBe(ORGANIZATION_SUSPENDED_CODE)
    }

    expect((await request(guest, 'detail', params)).status).toBe(404)
    expect((await request(guest, 'list')).payload.invitations).toEqual([])
    expect((await request(guest, 'invitation', { id: invitation })).status)
      .toBe(404)
  })

  it('asks a manager for two-factor and a fresh code', async () => {
    const unprotected = await createPerson('owner', { hasTwoFactor: false })
    const stale = await createPerson('admin', { isSteppedUp: false })
    const params = { slug: 'acme' }

    await createOrganization('acme', [
      [unprotected, 'owner'], [stale, 'admin'],
    ])

    expect((await request(unprotected, 'detail', params)).payload)
      .toMatchObject({ isTwoFactorMissing: true, seats: null })
    expect((await request(unprotected, 'members', params)).payload.code)
      .toBe(ORGANIZATION_TWO_FACTOR_REQUIRED)
    expect((await request(stale, 'members', params)).status).toBe(200)
    expect((await request(stale, 'deleteLogo', params)).payload.code)
      .toBe(ADMIN_STEP_UP_REQUIRED)
  })

  it('sets, serves, replaces and deletes a logo', async () => {
    const owner = await createPerson('owner')
    const guest = await createPerson('guest')
    const stranger = await createPerson('stranger')
    const params = { slug: 'acme' }
    const organizationId = await createOrganization('acme', [[owner, 'owner']])

    await createInvitation(organizationId, owner, guest.email)

    const first = await request(owner, 'putLogo', params, { body: PNG })
    const name = String(first.payload.logoUrl).split('/').at(-1)!

    expect(first.payload.logoUrl)
      .toBe(`/api/v1/organizations/acme/logo/${name}`)
    expect([...objects.keys()])
      .toEqual([`organization-logos/${organizationId}/${name}`])

    const served = await request(owner, 'getLogo', { ...params, name })

    expect(served.headers.get('Content-Type')).toBe('image/png')
    expect(served.headers.get('Content-Security-Policy')).toContain('sandbox')
    expect((await request(guest, 'getLogo', { ...params, name })).status)
      .toBe(200)
    expect((await request(stranger, 'getLogo', { ...params, name })).status)
      .toBe(404)

    await request(owner, 'putLogo', params, { body: PNG })
    expect(objects.size).toBe(1)
    expect((await request(owner, 'getLogo', { ...params, name })).status)
      .toBe(404)

    expect((await request(owner, 'deleteLogo', params)).payload)
      .toEqual({ logoUrl: null })
    expect(objects.size).toBe(0)
    expect(await db().select().from(schema.organizations))
      .toMatchObject([{ logo: null }])
  })

  it('refuses a file that is not an image or is too large', async () => {
    const owner = await createPerson('owner')
    const params = { slug: 'acme' }

    await createOrganization('acme', [[owner, 'owner']])

    const text = new TextEncoder().encode('<svg onload="alert(1)">')

    for (const [body, type, status] of [
      [text, 'image/png', 415],
      [text, 'image/svg+xml', 415],
      [PNG, 'image/jpeg', 415],
      [new Uint8Array(2 * 1024 * 1024 + 1), 'image/png', 413],
      [withPngWidth(PNG, 2049), 'image/png', 413],
    ] as const) {
      expect((await request(owner, 'putLogo', params, { body, type })).status)
        .toBe(status)
    }

    expect(objects.size).toBe(0)
  })

  it('keeps the winner when two people change the logo at once', async () => {
    const { saveOrganizationLogo } = await import(
      '~~/server/utils/organizations/logo'
    )
    const owner = await createPerson('owner')
    const id = await createOrganization('acme', [[owner, 'owner']])
    const input = { fileData: PNG, declaredType: 'image/png' as const }
    const logger = { set: vi.fn() }
    const name = await saveOrganizationLogo({ id, logo: null }, input, logger)

    await expect(saveOrganizationLogo({ id, logo: null }, input, logger))
      .rejects.toMatchObject({ status: 409 })
    expect([...objects.keys()]).toEqual([`organization-logos/${id}/${name}`])
  })

  it('deletes invitations that ended more than 30 days ago', async () => {
    vi.stubGlobal('defineNitroPlugin', (plugin: unknown) => plugin)

    const { runOrganizationInvitationSweep } = await import(
      '~~/server/plugins/organization-invitation-sweep'
    )
    const owner = await createPerson('owner')
    const id = await createOrganization('acme', [[owner, 'owner']])
    const now = Date.now()
    const daysAgo = (days: number) => new Date(now - days * DAY_IN_MS)

    await createInvitation(id, owner, 'a@example.test', {
      expiresAt: daysAgo(31),
    })
    await createInvitation(id, owner, 'b@example.test', {
      expiresAt: daysAgo(31), status: 'accepted',
    })
    await createInvitation(id, owner, 'c@example.test', {
      expiresAt: daysAgo(29),
    })
    await createInvitation(id, owner, 'd@example.test')

    await db().insert(schema.organizationInvitationEmails).values([
      { recipientHash: 'old', senderId: owner.id, createdAt: daysAgo(1.1) },
      { recipientHash: 'new', senderId: owner.id, createdAt: daysAgo(0.9) },
    ])

    const logger = { set: vi.fn(), emit: vi.fn(() => null) }

    await runOrganizationInvitationSweep({
      controller: { cron: '0 * * * *', scheduledTime: now },
      createLogger: () => logger as never,
      shipWideEvent: vi.fn(),
      db: db(),
    })

    expect(await db().select().from(schema.organizationInvitations))
      .toMatchObject([{ email: 'c@example.test' }, { email: 'd@example.test' }])
    expect(await db().select().from(schema.organizationInvitationEmails))
      .toMatchObject([{ recipientHash: 'new' }])
    expect(logger.set).toHaveBeenCalledWith({
      attributes: { organizationInvitationSweep: { deleted: 2 } },
    })
  })
})
