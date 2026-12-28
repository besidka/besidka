import { eq } from 'drizzle-orm'
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import type { OrganizationRole } from '#shared/utils/organizations'
import { ADMIN_STEP_UP_REQUIRED } from '#shared/utils/admin-step-up'
import {
  MAX_ORGANIZATION_DOMAINS,
  buildDomainRecordName,
  buildDomainRecordValue,
} from '#shared/utils/organization-domains'
import * as schema from '~~/server/db/schema'
import {
  createMemoryExtractionTestDb,
  seedUser,
} from '../../setup/helpers/memory-extraction-db'
import type {
  MemoryExtractionTestDb,
} from '../../setup/helpers/memory-extraction-db'

const HOUR_IN_MS = 60 * 60 * 1000
const DAY_IN_MS = 24 * HOUR_IN_MS

const mocks = vi.hoisted(() => ({
  sendEmail: vi.fn(async () => {}),
}))

vi.mock('~~/server/utils/files/logger', () => ({
  resolveServerLogger: () => ({ set: vi.fn() }),
}))

interface Person {
  id: number
  email: string
}

const routes = {
  list: () => import('~~/server/api/v1/organizations/index.get'),
  joinable: () => import('~~/server/api/v1/organizations/join/index.get'),
  join: () => import('~~/server/api/v1/organizations/join/index.post'),
  cancel: () => import('~~/server/api/v1/organizations/join/index.delete'),
  domains: () => {
    return import('~~/server/api/v1/organizations/[slug]/domains/index.get')
  },
  addDomain: () => {
    return import('~~/server/api/v1/organizations/[slug]/domains/index.post')
  },
  setMode: () => {
    return import(
      '~~/server/api/v1/organizations/[slug]/domains/[id]/index.put'
    )
  },
  deleteDomain: () => {
    return import(
      '~~/server/api/v1/organizations/[slug]/domains/[id]/index.delete'
    )
  },
  check: () => {
    return import(
      '~~/server/api/v1/organizations/[slug]/domains/[id]/check.post'
    )
  },
  requests: () => {
    return import(
      '~~/server/api/v1/organizations/[slug]/join-requests/index.get'
    )
  },
  approve: () => {
    return import(
      '~~/server/api/v1/organizations/[slug]/join-requests/[id]/approve.post'
    )
  },
  decline: () => {
    return import(
      '~~/server/api/v1/organizations/[slug]/join-requests/[id]/decline.post'
    )
  },
}

describe('joining an organization by a work email', () => {
  let testDb: MemoryExtractionTestDb
  let previousCi: string | undefined
  let kvValues: Map<string, string>
  let viewer: Person | null
  let dnsRecords: { name: string, type: number, data: string }[]
  let dnsStatus: number

  function db() {
    return testDb.db
  }

  async function createPerson(
    email: string,
    options: {
      canUse?: boolean
      isEmailVerified?: boolean
      hasTwoFactor?: boolean
      isSteppedUp?: boolean
    } = {},
  ): Promise<Person> {
    const id = await seedUser(db())

    await db().update(schema.users).set({
      name: email.split('@')[0],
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

  async function createDomain(
    organizationId: number,
    values: Partial<typeof schema.organizationDomains.$inferInsert> = {},
  ): Promise<number> {
    const now = new Date()
    const [row] = await db().insert(schema.organizationDomains).values({
      organizationId,
      domain: 'acme.test',
      token: `token-of-${organizationId}`,
      joinMode: 'join',
      verifiedAt: now,
      provenAt: now,
      checkedAt: values.provenAt ?? now,
      ...values,
    }).returning()

    return row!.id
  }

  async function request(
    person: Person | null,
    route: keyof typeof routes,
    params: Record<string, string | number> = {},
    body?: unknown,
  ): Promise<{ status: number, payload: any }> {
    viewer = person
    kvValues.clear()

    const url = new URL('https://besidka.com/')
    const method = route.startsWith('list') || body === undefined
      ? 'GET'
      : 'POST'
    const headers = new Headers({ 'content-type': 'application/json' })
    const text = body === undefined ? undefined : JSON.stringify(body)
    const event = {
      method,
      context: {
        params: Object.fromEntries(Object.entries({ slug: 'acme', ...params })
          .map(([key, value]) => [key, String(value)])),
        log: { set: vi.fn() },
      },
      path: '/',
      url,
      headers,
      req: new Request(url, { method, headers, body: text }),
      res: { headers: new Headers() },
      node: {
        req: { headers: Object.fromEntries(headers), method },
        res: {},
      },
    }
    const handler = (await routes[route]()).default as unknown as (
      input: unknown,
    ) => Promise<unknown>

    try {
      return { status: 200, payload: await handler(event) }
    } catch (exception) {
      const failure = exception as { status?: number }

      if (!failure.status) {
        throw exception
      }

      return { status: failure.status, payload: failure }
    }
  }

  function join(person: Person, organizationId: number | string) {
    return request(person, 'join', {}, {
      organizationId: String(organizationId),
    })
  }

  async function memberIds(organizationId: number): Promise<number[]> {
    const rows = await db().select().from(schema.organizationMembers)
      .where(eq(schema.organizationMembers.organizationId, organizationId))

    return rows.map(row => row.userId)
  }

  async function publishRecord(domainId: number, name?: string) {
    const [row] = await db().select().from(schema.organizationDomains)
      .where(eq(schema.organizationDomains.id, domainId))

    dnsRecords.push({
      name: name ?? buildDomainRecordName(row!.domain),
      type: 16,
      data: `"${buildDomainRecordValue(row!.token)}"`,
    })
  }

  beforeEach(() => {
    previousCi = process.env.CI
    process.env.CI = ''
    testDb = createMemoryExtractionTestDb()
    kvValues = new Map()
    dnsRecords = []
    dnsStatus = 0
    mocks.sendEmail.mockClear()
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
    vi.stubGlobal('sendTemplateEmail', mocks.sendEmail)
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
    vi.stubGlobal('fetch', vi.fn(async (input: string) => {
      const name = new URL(input).searchParams.get('name')

      return Response.json({
        Status: dnsStatus,
        Answer: dnsRecords.filter(record => record.name.startsWith(name!)
          || record.type === 5),
      })
    }))
  })

  afterEach(() => {
    testDb.close()
    process.env.CI = previousCi
    vi.unstubAllGlobals()
  })

  describe('a domain', () => {
    it('opens the organization only after its record is seen', async () => {
      const owner = await createPerson('owner@home.test')
      const olena = await createPerson('olena@acme.test')
      const id = await createOrganization('acme', [[owner, 'owner']])
      const added = await request(owner, 'addDomain', {}, {
        domain: ' @ACME.test. ',
      })

      expect(added).toMatchObject({
        status: 200,
        payload: {
          domain: 'acme.test',
          state: 'unverified',
          joinMode: 'approval',
          recordName: '_besidka.acme.test',
        },
      })
      expect(added.payload.recordValue)
        .toMatch(/^besidka-domain-verification=[0-9a-f]{32}$/)

      const params = { id: added.payload.id }

      await request(owner, 'setMode', params, { joinMode: 'join' })

      expect(await request(owner, 'check', params))
        .toMatchObject({ status: 200, payload: { state: 'unverified' } })
      expect((await request(olena, 'list')).payload.joinable).toBeNull()
      expect((await request(olena, 'joinable')).status).toBe(404)
      expect((await join(olena, id)).status).toBe(404)

      await publishRecord(Number(params.id))

      expect(await request(owner, 'check', params))
        .toMatchObject({ status: 200, payload: { state: 'verified' } })
      expect((await request(olena, 'list')).payload.joinable).toEqual({
        organizationId: String(id),
        organizationName: 'acme',
        logoUrl: null,
        domain: 'acme.test',
        joinMode: 'join',
        requestState: 'none',
      })
      expect(await join(olena, id))
        .toMatchObject({ status: 200, payload: { state: 'joined' } })
      expect(await db().select().from(schema.organizationMembers)
        .where(eq(schema.organizationMembers.userId, olena.id)))
        .toMatchObject([{ organizationId: id, role: 'member' }])
    })

    it.each([
      ['another name behind a CNAME', { name: 'txt.host.test' }],
      ['another type', { type: 5 }],
      ['another value', { data: '"besidka-domain-verification=nope"' }],
      ['a longer value', { data: '"besidka-domain-verification=token-of-1x"' }],
    ])('is not proven by %s', async (_case, change) => {
      const owner = await createPerson('owner@home.test')
      const id = await createOrganization('acme', [[owner, 'owner']])
      const domainId = await createDomain(id, {
        verifiedAt: null, provenAt: null, checkedAt: null,
      })

      await publishRecord(domainId)

      dnsRecords = [
        { name: '_besidka.acme.test', type: 5, data: 'txt.host.test.' },
        { ...dnsRecords[0]!, ...change },
      ]
      vi.stubGlobal('fetch', async () => {
        return Response.json({ Status: 0, Answer: dnsRecords })
      })

      expect((await request(owner, 'check', { id: domainId })).payload.state)
        .toBe('unverified')
    })

    it('reads a value that DNS splits, and a name with a dot', async () => {
      const owner = await createPerson('owner@home.test')
      const id = await createOrganization('acme', [[owner, 'owner']])
      const domainId = await createDomain(id, {
        verifiedAt: null, provenAt: null, checkedAt: null,
      })

      dnsRecords = [{
        name: '_Besidka.acme.test.',
        type: 16,
        data: `"besidka-domain-verif" "ication=token-of-${id}"`,
      }]
      vi.stubGlobal('fetch', async () => {
        return Response.json({ Status: 0, Answer: dnsRecords })
      })

      expect((await request(owner, 'check', { id: domainId })).payload.state)
        .toBe('verified')
    })

    it('stays as it was when DNS does not answer', async () => {
      const owner = await createPerson('owner@home.test')
      const id = await createOrganization('acme', [[owner, 'owner']])
      const domainId = await createDomain(id)

      dnsStatus = 2

      expect((await request(owner, 'check', { id: domainId })).status).toBe(503)

      vi.stubGlobal('fetch', async () => {
        throw new Error('offline')
      })

      expect((await request(owner, 'check', { id: domainId })).status).toBe(503)
      expect((await request(owner, 'domains')).payload.domains)
        .toMatchObject([{ state: 'verified' }])
    })

    it('belongs to one organization, and a claim blocks nobody', async () => {
      const owner = await createPerson('owner@home.test')
      const rival = await createPerson('rival@home.test')
      const first = await createOrganization('acme', [[owner, 'owner']])
      const second = await createOrganization('rival', [[rival, 'owner']])
      const claim = { verifiedAt: null, provenAt: null, checkedAt: null }
      const rivalDomainId = await createDomain(second, claim)
      const domainId = await createDomain(first, claim)
      const rivalParams = { slug: 'rival', id: rivalDomainId }

      await publishRecord(domainId)

      expect((await request(rival, 'check', rivalParams)).payload.state)
        .toBe('unverified')
      expect((await request(owner, 'check', { id: domainId })).payload.state)
        .toBe('verified')

      await publishRecord(rivalDomainId)

      expect(await request(rival, 'check', rivalParams)).toMatchObject({
        status: 409, payload: { code: 'DOMAIN_TAKEN' },
      })

      await db().update(schema.organizationDomains)
        .set({ provenAt: new Date(Date.now() - 4 * DAY_IN_MS) })
        .where(eq(schema.organizationDomains.id, domainId))

      expect((await request(rival, 'check', rivalParams)).payload.state)
        .toBe('verified')
      expect((await request(owner, 'domains')).payload.domains)
        .toMatchObject([{ state: 'unverified' }])
      expect((await request(owner, 'check', { id: domainId })).status)
        .toBe(409)
    })

    it('cannot be a public mail service or no domain at all', async () => {
      const owner = await createPerson('owner@home.test')

      await createOrganization('acme', [[owner, 'owner']])

      for (const domain of [
        'gmail.com', 'GMAIL.com', 'yahoo.co.uk', 'outlook.de', 'ukr.net',
        'proton.me', 'ｇmail.com',
      ]) {
        expect(await request(owner, 'addDomain', {}, { domain }), domain)
          .toMatchObject({
            status: 400, payload: { code: 'PUBLIC_MAIL_DOMAIN' },
          })
      }

      for (const domain of [
        '', 'acme', '127.0.0.1', 'https://acme.test', 'acme.test/x',
        'a b.test', '-a.test', 'acme..test', '*.acme.test', '_x.acme.test',
        `${'a'.repeat(64)}.test`, 'me@acme.test', 'éa/b.test', 7, null,
      ]) {
        expect(
          (await request(owner, 'addDomain', {}, { domain })).status,
          String(domain),
        ).toBe(400)
      }

      expect((await request(owner, 'addDomain', {}, { domain: 'bücher.test' }))
        .payload.domain).toBe('xn--bcher-kva.test')
    })

    it('is on a list once, and a list has a limit', async () => {
      const owner = await createPerson('owner@home.test')

      await createOrganization('acme', [[owner, 'owner']])

      for (let index = 0; index < MAX_ORGANIZATION_DOMAINS; index++) {
        const domain = `acme-${index}.test`

        expect((await request(owner, 'addDomain', {}, { domain })).status)
          .toBe(200)

        if (index === 0) {
          expect((await request(owner, 'addDomain', {}, { domain })).payload)
            .toMatchObject({ status: 409, message: `${domain} is on the list `
              + 'already' })
        }
      }

      expect((await request(owner, 'addDomain', {}, { domain: 'more.test' })))
        .toMatchObject({
          status: 409, payload: { message: expect.stringContaining('10') },
        })
    })

    it('is changed by an owner with a fresh code and nobody else', async () => {
      const owner = await createPerson('owner@home.test', {
        isSteppedUp: false,
      })
      const weak = await createPerson('weak@home.test', {
        hasTwoFactor: false,
      })
      const admin = await createPerson('admin@home.test')
      const member = await createPerson('member@home.test')
      const stranger = await createPerson('stranger@home.test')
      const id = await createOrganization('acme', [
        [owner, 'owner'], [weak, 'owner'], [admin, 'admin'],
        [member, 'member'],
      ])
      const domainId = await createDomain(id, { joinMode: 'approval' })

      await createOrganization('other', [[admin, 'owner']])

      const changes = [
        ['addDomain', {}, { domain: 'new.test' }],
        ['setMode', { id: domainId }, { joinMode: 'join' }],
        ['check', { id: domainId }, undefined],
        ['deleteDomain', { id: domainId }, undefined],
      ] as const

      for (const [route, params, body] of changes) {
        expect((await request(owner, route, params, body)).payload.code, route)
          .toBe(ADMIN_STEP_UP_REQUIRED)
        expect((await request(weak, route, params, body)).status).toBe(403)
        expect((await request(admin, route, params, body)).payload.code)
          .toBe('NOT_AN_ORGANIZATION_OWNER')
        expect((await request(member, route, params, body)).status).toBe(403)
        expect((await request(stranger, route, params, body)).status).toBe(404)
      }

      for (const route of ['setMode', 'check', 'deleteDomain'] as const) {
        expect((await request(
          admin, route, { slug: 'other', id: domainId }, { joinMode: 'join' },
        )).status, route).toBe(404)
      }

      expect((await request(admin, 'domains')).payload.domains).toHaveLength(1)
      expect((await request(member, 'domains')).status).toBe(403)
      expect((await request(stranger, 'domains')).status).toBe(404)
      expect(await db().select().from(schema.organizationDomains))
        .toMatchObject([{ id: domainId, joinMode: 'approval' }])
    })
  })

  describe('a person', () => {
    it.each([
      ['an address that is not verified', 'olena@acme.test', {
        isEmailVerified: false,
      }],
      ['another domain', 'olena@acme.example', {}],
      ['a subdomain', 'olena@mail.acme.test', {}],
      ['a longer domain', 'olena@notacme.test', {}],
      ['the domain in front', 'olena@acme.test.evil.test', {}],
      ['two at signs', '"x@acme.test"@evil.test', {}],
      ['a letter that only looks the same', 'olena@aсme.test', {}],
      ['no access to organizations', 'olena@acme.test', { canUse: false }],
    ])('with %s sees and joins nothing', async (_case, email, options) => {
      const owner = await createPerson('owner@home.test')
      const olena = await createPerson(email, options)
      const id = await createOrganization('acme', [[owner, 'owner']], {
        logo: 'logo.png',
      })

      await createDomain(id)

      expect((await request(olena, 'joinable')).status).toBe(404)
      expect((await join(olena, id)).status).toBe(404)

      const { joinOrganization, requestToJoin, approveJoinRequest }
        = await import('~~/server/utils/organizations/join')
      const joiner = { userId: olena.id, email: 'olena@acme.test' }

      if (options.canUse !== false) {
        await db().insert(schema.organizationJoinRequests).values({
          organizationId: id, userId: olena.id, status: 'pending',
        })

        expect(await joinOrganization(db(), joiner, id)).toBe(false)
        expect(await requestToJoin(db(), joiner, id)).toBeNull()
        expect(await approveJoinRequest(db(), joiner, id)).toBe(false)
        expect((await request(owner, 'requests')).payload.requests).toEqual([])
      }

      expect(await memberIds(id)).toEqual([owner.id])
    })

    it.each([
      ['never verified', { verifiedAt: null }],
      ['not seen for days', {
        provenAt: new Date(Date.now() - 3 * DAY_IN_MS - HOUR_IN_MS),
      }],
    ])('joins nothing through a domain that was %s', async (_case, values) => {
      const owner = await createPerson('owner@home.test')
      const olena = await createPerson('olena@acme.test')
      const id = await createOrganization('acme', [[owner, 'owner']])

      await createDomain(id, values)
      await db().insert(schema.organizationJoinRequests).values({
        organizationId: id, userId: olena.id, status: 'pending',
      })

      const [saved] = await db().select()
        .from(schema.organizationJoinRequests)

      expect((await join(olena, id)).status).toBe(404)
      expect((await request(owner, 'approve', { id: saved!.id })).status)
        .toBe(404)
      expect(await memberIds(id)).toEqual([owner.id])
    })

    it('joins nothing in a suspended organization', async () => {
      const owner = await createPerson('owner@home.test')
      const olena = await createPerson('olena@acme.test')
      const id = await createOrganization('acme', [[owner, 'owner']], {
        suspendedAt: new Date(),
      })

      await createDomain(id)

      expect((await request(olena, 'list')).payload.joinable).toBeNull()
      expect((await join(olena, id)).status).toBe(404)
      expect((await request(owner, 'addDomain', {}, { domain: 'a.test' }))
        .status).toBe(403)
    })

    it('matches an address in capital letters', async () => {
      const owner = await createPerson('owner@home.test')
      const olena = await createPerson('Olena@ACME.test')
      const id = await createOrganization('acme', [[owner, 'owner']])
      const domainId = await createDomain(id, { joinMode: 'approval' })

      expect((await join(olena, id)).payload).toEqual({ state: 'requested' })
      expect((await request(owner, 'requests')).payload.requests)
        .toMatchObject([{ email: 'olena@acme.test' }])

      await request(owner, 'setMode', { id: domainId }, { joinMode: 'join' })

      expect((await join(olena, id)).payload).toEqual({ state: 'joined' })
      expect(await db().select().from(schema.organizationJoinRequests))
        .toEqual([])
    })

    it('joins only the organization that the page showed', async () => {
      const owner = await createPerson('owner@home.test')
      const olena = await createPerson('olena@acme.test')
      const id = await createOrganization('acme', [[owner, 'owner']])
      const other = await createOrganization('other', [[owner, 'owner']])

      await createDomain(id)

      expect((await join(olena, other)).status).toBe(409)
      expect((await join(olena, '01')).status).toBe(400)
      expect((await request(null, 'join', {}, { organizationId: '1' })).status)
        .toBe(401)
      expect(await memberIds(id)).toEqual([owner.id])
      expect(await memberIds(other)).toEqual([owner.id])
    })

    it('needs a free seat, and open invitations hold seats', async () => {
      const owner = await createPerson('owner@home.test')
      const olena = await createPerson('olena@acme.test')
      const id = await createOrganization('acme', [[owner, 'owner']], {
        seats: 2,
      })
      const invitation = {
        organizationId: id,
        role: 'member' as const,
        status: 'pending' as const,
        inviterId: owner.id,
        expiresAt: new Date(Date.now() + DAY_IN_MS),
      }

      await createDomain(id)
      await db().insert(schema.organizationInvitations)
        .values({ ...invitation, email: 'guest@home.test' })

      expect(await join(olena, id)).toMatchObject({
        status: 409, payload: { code: 'ORGANIZATION_HAS_NO_SEATS' },
      })

      await db().update(schema.organizationInvitations)
        .set({ email: olena.email })

      expect((await request(olena, 'list')).payload).toMatchObject({
        invitations: [{ organizationId: String(id) }],
        joinable: null,
      })
      expect((await join(olena, id)).status).toBe(200)
      expect(await db().select().from(schema.organizationInvitations))
        .toMatchObject([{ status: 'canceled' }])
      expect((await join(olena, id)).status).toBe(404)
    })
  })

  describe('a request', () => {
    async function setUp() {
      const owner = await createPerson('owner@home.test')
      const admin = await createPerson('admin@home.test')
      const member = await createPerson('member@home.test')
      const olena = await createPerson('olena@acme.test')
      const id = await createOrganization('acme', [
        [owner, 'owner'], [admin, 'admin'], [member, 'member'],
      ])
      const domainId = await createDomain(id, { joinMode: 'approval' })

      return { owner, admin, member, olena, id, domainId }
    }

    async function getRequestId(person: Person) {
      return (await request(person, 'requests')).payload.requests[0]?.id
    }

    it('waits for an owner or admin with a fresh code', async () => {
      const { owner, admin, member, olena, id } = await setUp()

      expect((await join(olena, id)).payload).toEqual({ state: 'requested' })
      expect((await request(olena, 'joinable')).payload.requestState)
        .toBe('pending')
      expect(await memberIds(id)).not.toContain(olena.id)

      const requestId = await getRequestId(admin)

      for (const person of [member, olena]) {
        expect((await request(person, 'requests')).status)
          .toBe(person === member ? 403 : 404)
        expect((await request(person, 'approve', { id: requestId })).status)
          .toBe(person === member ? 403 : 404)
      }

      await db().update(schema.sessions).set({ steppedUpAt: null })
        .where(eq(schema.sessions.userId, admin.id))

      expect((await request(admin, 'approve', { id: requestId })).payload.code)
        .toBe(ADMIN_STEP_UP_REQUIRED)
      expect((await request(owner, 'approve', { id: requestId })).status)
        .toBe(200)
      expect(await memberIds(id)).toContain(olena.id)
      expect((await request(owner, 'approve', { id: requestId })).status)
        .toBe(404)
      expect(await db().select().from(schema.organizationJoinRequests))
        .toEqual([])
    })

    it('belongs to its own organization', async () => {
      const { olena, id, owner } = await setUp()
      const rival = await createPerson('rival@home.test')

      await createOrganization('rival', [[rival, 'owner']])
      await join(olena, id)

      const params = { slug: 'rival', id: await getRequestId(owner) }

      expect((await request(rival, 'approve', params)).status).toBe(404)
      expect((await request(rival, 'decline', params)).status).toBe(404)
      expect((await request(rival, 'requests', params)).payload.requests)
        .toEqual([])
    })

    it('cannot be approved after the address changed', async () => {
      const { owner, olena, id } = await setUp()

      await join(olena, id)

      const requestId = await getRequestId(owner)

      await db().update(schema.users).set({ emailVerified: false })
        .where(eq(schema.users.id, olena.id))

      expect((await request(owner, 'approve', { id: requestId })).status)
        .toBe(404)

      await db().update(schema.users)
        .set({ emailVerified: true, email: 'olena@home.test' })
        .where(eq(schema.users.id, olena.id))

      expect((await request(owner, 'approve', { id: requestId })).status)
        .toBe(404)
      expect(await memberIds(id)).not.toContain(olena.id)
    })

    it('cannot be approved after the person lost the feature', async () => {
      const { owner, olena, id } = await setUp()

      await join(olena, id)

      const requestId = await getRequestId(owner)

      await db().delete(schema.featureGrants)
        .where(eq(schema.featureGrants.userId, olena.id))

      expect((await request(owner, 'approve', { id: requestId })).status)
        .toBe(404)
      expect(await memberIds(id)).not.toContain(olena.id)
    })

    it('is not declined for a person who just became a member', async () => {
      const { owner, olena, id } = await setUp()
      const taras = await createPerson('taras@acme.test')

      await join(olena, id)
      await join(taras, id)

      const { requests } = (await request(owner, 'requests')).payload
      const [olenaId, tarasId] = [olena, taras].map((person) => {
        return requests.find((item: any) => item.email === person.email).id
      })

      await db().insert(schema.organizationMembers).values({
        organizationId: id, userId: olena.id, role: 'member',
      })

      expect((await request(owner, 'decline', { id: olenaId })).status)
        .toBe(404)
      expect((await request(owner, 'decline', { id: tarasId })).status)
        .toBe(200)
    })

    it('can be canceled while the domain does not work', async () => {
      const { owner, olena, id } = await setUp()

      await join(olena, id)
      await db().update(schema.organizationDomains).set({ verifiedAt: null })

      expect((await request(olena, 'cancel')).status).toBe(200)

      await db().update(schema.organizationDomains)
        .set({ verifiedAt: new Date() })

      expect((await request(owner, 'requests')).payload.requests).toEqual([])
      expect((await request(olena, 'cancel')).status).toBe(404)
    })

    it('says when no seat is left, and stays open', async () => {
      const { owner, olena, id } = await setUp()

      await db().update(schema.organizations).set({ seats: 3 })
      await join(olena, id)

      const requestId = await getRequestId(owner)

      expect(await request(owner, 'approve', { id: requestId })).toMatchObject({
        status: 409, payload: { code: 'ORGANIZATION_HAS_NO_SEATS' },
      })
      expect(await getRequestId(owner)).toBe(requestId)
    })

    it('that was declined closes the domain for the person', async () => {
      const { owner, olena, id, domainId } = await setUp()

      await join(olena, id)
      await request(owner, 'decline', { id: await getRequestId(owner) })

      expect((await request(olena, 'joinable')).payload.requestState)
        .toBe('declined')
      expect((await join(olena, id)).status).toBe(403)
      expect((await request(olena, 'cancel')).status).toBe(404)

      await request(owner, 'setMode', { id: domainId }, { joinMode: 'join' })

      expect((await join(olena, id)).status).toBe(403)

      const { joinOrganization, requestToJoin } = await import(
        '~~/server/utils/organizations/join'
      )
      const joiner = { userId: olena.id, email: olena.email }

      expect(await joinOrganization(db(), joiner, id)).toBe(false)
      expect(await requestToJoin(db(), joiner, id)).toBeNull()
      expect(await memberIds(id)).not.toContain(olena.id)
    })

    it('can be canceled and sent again, with one email an hour', async () => {
      const { owner, admin, olena, id } = await setUp()
      const taras = await createPerson('taras@acme.test')

      await join(olena, id)

      expect(mocks.sendEmail.mock.calls.map(([email]: any) => email.to))
        .toEqual([owner.email, admin.email])

      expect((await request(olena, 'cancel')).status).toBe(200)
      expect((await request(owner, 'requests')).payload.requests).toEqual([])
      expect((await request(olena, 'joinable')).payload.requestState)
        .toBe('none')

      await join(olena, id)
      await join(taras, id)

      expect((await request(owner, 'requests')).payload.requests)
        .toHaveLength(2)
      expect(mocks.sendEmail).toHaveBeenCalledTimes(2)

      await db().update(schema.organizationJoinRequests)
        .set({ notifiedAt: new Date(Date.now() - 2 * HOUR_IN_MS) })
      await join(taras, id)

      expect(mocks.sendEmail).toHaveBeenCalledTimes(4)

      await request(owner, 'approve', { id: await getRequestId(owner) })

      expect(mocks.sendEmail).toHaveBeenCalledTimes(5)
      expect(mocks.sendEmail.mock.calls.at(-1)).toMatchObject([
        { to: olena.email },
      ])
    })

    it('send no name that a mail app turns into a link', async () => {
      const { id, olena, owner } = await setUp()

      await db().update(schema.organizations)
        .set({ name: 'evil.com' })
        .where(eq(schema.organizations.id, id))
      await db().update(schema.users)
        .set({ name: 'www.evil.com' })
        .where(eq(schema.users.id, olena.id))
      await join(olena, id)
      await request(owner, 'approve', { id: await getRequestId(owner) })

      const emails = mocks.sendEmail.mock.calls.map(([email]: any) => email)

      expect(emails.map(email => email.subject)).toEqual([
        'A request to join evil. com on Besidka',
        'A request to join evil. com on Besidka',
        'You joined evil. com on Besidka',
      ])
      expect(JSON.stringify(emails)).not.toMatch(/evil\.com|www\.evil/)
    })
  })

  describe('the hourly jobs', () => {
    beforeEach(() => {
      vi.stubGlobal('defineNitroPlugin', (plugin: unknown) => plugin)
    })

    function buildInput(now: number) {
      const logger = { set: vi.fn(), emit: vi.fn(() => null) }

      return {
        logger,
        input: {
          controller: { cron: '0 * * * *', scheduledTime: now },
          createLogger: () => logger as never,
          shipWideEvent: vi.fn(),
          db: db(),
        },
      }
    }

    it('check the record once a day and end a domain without it', async () => {
      const { runOrganizationDomainSweep } = await import(
        '~~/server/plugins/organization-domain-sweep'
      )
      const owner = await createPerson('owner@home.test')
      const id = await createOrganization('acme', [[owner, 'owner']])
      const now = Date.now()
      const daysAgo = (days: number) => new Date(now - days * DAY_IN_MS)
      const kept = await createDomain(id, {
        domain: 'kept.test', provenAt: daysAgo(1.1), token: 'kept',
      })

      await publishRecord(kept)
      await createDomain(id, { domain: 'fresh.test', provenAt: daysAgo(0.5) })
      await createDomain(id, { domain: 'gone.test', provenAt: daysAgo(1.1) })
      await createDomain(id, { domain: 'lapsed.test', provenAt: daysAgo(3.1) })
      await createDomain(id, { domain: 'claim.test', verifiedAt: null })

      const { input, logger } = buildInput(now)

      await runOrganizationDomainSweep(input)

      expect((await request(owner, 'domains')).payload.domains).toMatchObject([
        { domain: 'claim.test', state: 'unverified' },
        { domain: 'fresh.test', state: 'verified' },
        { domain: 'gone.test', state: 'missing' },
        { domain: 'kept.test', state: 'verified' },
        { domain: 'lapsed.test', state: 'unverified' },
      ])
      expect(fetch).toHaveBeenCalledTimes(3)
      expect(logger.set).toHaveBeenCalledWith({
        attributes: {
          organizationDomainSweep: { checked: 3, missing: 2, unanswered: 0 },
        },
      })
    })

    it('delete old requests, but not a refusal or a removal', async () => {
      const { runOrganizationInvitationSweep } = await import(
        '~~/server/plugins/organization-invitation-sweep'
      )
      const now = Date.now()
      const statuses = ['pending', 'canceled', 'declined', 'removed'] as const

      for (const days of [29, 31]) {
        for (const [index, status] of statuses.entries()) {
          await db().insert(schema.organizationJoinRequests).values({
            organizationId: days,
            userId: index,
            status,
            updatedAt: new Date(now - days * DAY_IN_MS),
          })
        }
      }

      await runOrganizationInvitationSweep(buildInput(now).input)

      expect((await db().select().from(schema.organizationJoinRequests))
        .map(row => [row.organizationId, row.status])).toEqual([
        [29, 'pending'], [29, 'canceled'], [29, 'declined'], [29, 'removed'],
        [31, 'declined'], [31, 'removed'],
      ])
    })
  })

  it('keeps the logo for people whose address opens it', async () => {
    const { findOrganizationOfLogo } = await import(
      '~~/server/utils/organizations/queries'
    )
    const owner = await createPerson('owner@home.test')
    const olena = await createPerson('olena@acme.test')
    const id = await createOrganization('acme', [[owner, 'owner']], {
      logo: 'a.png',
    })
    const logo = { slug: 'acme', name: 'a.png' }

    await createDomain(id)

    expect(await findOrganizationOfLogo(
      db(), { userId: olena.id, verifiedEmail: olena.email }, logo,
    )).toBe(id)
    expect(await findOrganizationOfLogo(
      db(), { userId: olena.id, verifiedEmail: 'olena@other.test' }, logo,
    )).toBeNull()
  })
})
