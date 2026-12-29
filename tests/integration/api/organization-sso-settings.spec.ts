import { eq } from 'drizzle-orm'
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import type { OrganizationRole } from '#shared/utils/organizations'
import { ADMIN_STEP_UP_REQUIRED } from '#shared/utils/admin-step-up'
import * as schema from '~~/server/db/schema'
import {
  createMemoryExtractionTestDb,
  seedUser,
} from '../../setup/helpers/memory-extraction-db'
import type {
  MemoryExtractionTestDb,
} from '../../setup/helpers/memory-extraction-db'

const DAY_IN_MS = 24 * 60 * 60 * 1000
const ISSUER = 'https://id.acme.example'
const TENANT = '11111111-2222-3333-4444-555555555555'
const SECRET = 'very-secret-value'

vi.mock('~~/server/utils/files/logger', () => ({
  resolveServerLogger: () => ({ set: vi.fn() }),
}))

interface Person {
  id: number
  email: string
}

const routes = {
  read: () => import('~~/server/api/v1/organizations/[slug]/sso/index.get'),
  save: () => import('~~/server/api/v1/organizations/[slug]/sso/index.put'),
  remove: () => {
    return import('~~/server/api/v1/organizations/[slug]/sso/index.delete')
  },
  offer: () => import('~~/server/api/v1/company-sign-in/index.get'),
}

describe('the settings of company sign-in', () => {
  let testDb: MemoryExtractionTestDb
  let previousCi: string | undefined
  let kvValues: Map<string, string>
  let viewer: Person | null
  let owner: Person
  let organizationId: number
  let discovery: Record<string, unknown> | null
  let requested: string[]

  function db() {
    return testDb.db
  }

  async function createPerson(
    email: string,
    options: { canUse?: boolean, isSteppedUp?: boolean } = {},
  ): Promise<Person> {
    const id = await seedUser(db())

    await db().update(schema.users).set({
      email, emailVerified: true, twoFactorEnabled: true,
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

  async function addMember(person: Person, role: OrganizationRole) {
    await db().insert(schema.organizationMembers).values({
      organizationId, userId: person.id, role,
    })
  }

  async function addDomain(
    domain: string,
    provenAt: Date | null = new Date(),
  ): Promise<void> {
    await db().insert(schema.organizationDomains).values({
      organizationId,
      domain,
      token: `token-${domain}`,
      joinMode: 'approval',
      verifiedAt: provenAt,
      provenAt,
      checkedAt: provenAt,
    })
  }

  async function request(
    person: Person | null,
    route: keyof typeof routes,
    body?: unknown,
  ): Promise<{ status: number, payload: any }> {
    viewer = person
    kvValues.clear()

    const url = new URL('https://besidka.com/')
    const method = route === 'save' ? 'PUT' : 'POST'
    const headers = new Headers({
      'content-type': 'application/json', 'host': 'besidka.com',
    })
    const text = body === undefined ? undefined : JSON.stringify(body)
    const event = {
      method,
      context: { params: { slug: 'acme' }, log: { set: vi.fn() } },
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

  function save(values: Record<string, unknown> = {}, person = owner) {
    return request(person, 'save', {
      issuer: ISSUER, clientId: 'client-1', clientSecret: SECRET, ...values,
    })
  }

  function announce(issuer: string, values: Record<string, unknown> = {}) {
    discovery = {
      issuer,
      authorization_endpoint: `${issuer}/authorize`,
      token_endpoint: `${issuer}/token`,
      jwks_uri: `${issuer}/keys`,
      userinfo_endpoint: `${issuer}/userinfo`,
      ...values,
    }
  }

  async function savedConfig(): Promise<Record<string, unknown>> {
    const { useDecryptText } = await import('~~/server/utils/encryption')
    const [row] = await db().select().from(schema.ssoProviders)

    return JSON.parse(await useDecryptText(row!.oidcConfig))
  }

  beforeEach(async () => {
    previousCi = process.env.CI
    process.env.CI = ''
    testDb = createMemoryExtractionTestDb()
    kvValues = new Map()
    requested = []
    announce(ISSUER)

    const config = useRuntimeConfig() as unknown as Record<string, unknown>

    Object.assign(config, {
      encryptionKey: 'organization-sso-settings-key',
      adminEmails: '',
      featuresRolloutEnabled: 'true',
      public: {
        ...config.public as object,
        baseUrl: 'https://besidka.com',
      },
    })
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
    vi.stubGlobal('fetch', vi.fn(async (input: string | Request | URL) => {
      requested.push(input instanceof Request ? input.url : String(input))

      return discovery
        ? Response.json(discovery)
        : new Response('Not found', { status: 404 })
    }))
    owner = await createPerson('owner@acme.example')

    const [organization] = await db().insert(schema.organizations)
      .values({ name: 'Acme', slug: 'acme' }).returning()

    organizationId = organization!.id
    await addMember(owner, 'owner')
  })

  afterEach(() => {
    testDb.close()
    process.env.CI = previousCi
    vi.unstubAllGlobals()
  })

  it('shows where to register Besidka before anything is saved', async () => {
    await addDomain('acme.example')
    await addDomain('old.example', new Date(Date.now() - 4 * DAY_IN_MS))
    await addDomain('new.example', null)

    expect(await request(owner, 'read')).toEqual({
      status: 200,
      payload: {
        redirectUrl: 'https://besidka.com/api/auth/sso/callback/'
          + `org-${organizationId}`,
        activeDomains: ['acme.example'],
        provider: null,
      },
    })
  })

  it('saves the provider and never gives the secret back', async () => {
    const saved = await save({ issuer: ` ${ISSUER}/ ` })

    expect(saved).toMatchObject({
      status: 200,
      payload: {
        provider: { issuer: ISSUER, clientId: 'client-1', kind: 'other' },
      },
    })
    expect(JSON.stringify(saved.payload)).not.toContain(SECRET)
    expect(JSON.stringify(await db().select().from(schema.ssoProviders)))
      .not.toContain(SECRET)
    expect(requested)
      .toEqual([`${ISSUER}/.well-known/openid-configuration`])
    expect(await savedConfig()).toMatchObject({
      issuer: ISSUER,
      clientSecret: SECRET,
      pkce: true,
      scopes: ['openid', 'email', 'profile'],
      tokenEndpointAuthentication: 'client_secret_basic',
      userInfoEndpoint: `${ISSUER}/userinfo`,
    })
  })

  it('keeps one provider for an organization', async () => {
    await save()
    await save({ clientId: 'client-2' })

    expect(await db().select().from(schema.ssoProviders))
      .toMatchObject([{ organizationId, clientId: 'client-2' }])
  })

  it.each([
    'https://accounts.google.com',
    `https://login.microsoftonline.com/${TENANT}/v2.0`,
  ])('trusts only the signed token of %s', async (issuer) => {
    announce(issuer, {
      token_endpoint_auth_methods_supported: ['client_secret_post'],
    })

    expect((await save({ issuer })).status).toBe(200)

    const config = await savedConfig()

    expect(config.userInfoEndpoint).toBeUndefined()
    expect(config.tokenEndpointAuthentication).toBe('client_secret_post')
  })

  it.each([
    'http://id.acme.example',
    'https://localhost',
    'https://127.0.0.1',
    'https://169.254.169.254',
    'https://user:pass@id.acme.example',
    'https://id.acme.example/?a=1',
    'id.acme.example',
    'https://gitlab.com',
    'https://appleid.apple.com',
    'https://login.microsoftonline.com/common/v2.0',
    'https://login.microsoftonline.com/organizations/v2.0',
    'https://login.microsoftonline.com/'
    + '9188040d-6c67-4c5b-b112-36a304b66dad/v2.0',
    'https://sts.windows.net/9188040d-6c67-4c5b-b112-36a304b66dad',
  ])('refuses the issuer %s without a request', async (issuer) => {
    announce(issuer)

    expect((await save({ issuer })).status).toBe(400)
    expect(requested).toEqual([])
    expect(await db().select().from(schema.ssoProviders)).toHaveLength(0)
  })

  it.each<[string, () => void]>([
    ['does not answer', () => {
      discovery = null
    }],
    ['calls itself by another name', () => {
      announce('https://evil.example')
    }],
    ['leaves out an address', () => {
      announce(ISSUER, { jwks_uri: undefined })
    }],
    ['names a private address', () => {
      announce(ISSUER, { token_endpoint: 'https://10.0.0.1/token' })
    }],
    ['names an address without encryption', () => {
      announce(ISSUER, { jwks_uri: 'http://id.acme.example/keys' })
    }],
  ])('refuses a provider that %s', async (_name, prepare) => {
    prepare()

    expect((await save()).status).toBe(400)
    expect(await db().select().from(schema.ssoProviders)).toHaveLength(0)
  })

  it('needs all three values', async () => {
    for (const values of [
      { clientSecret: '' }, { clientId: ' ' }, { issuer: '' }, { extra: 1 },
    ]) {
      expect((await save(values)).status).toBe(400)
    }
  })

  it('lets an owner with a fresh code change it, and an admin see it',
    async () => {
      const admin = await createPerson('admin@acme.example')
      const member = await createPerson('member@acme.example')
      const stranger = await createPerson('eve@evil.example')
      const tired = await createPerson('tired@acme.example', {
        isSteppedUp: false,
      })

      await addMember(admin, 'admin')
      await addMember(member, 'member')
      await addMember(tired, 'owner')
      await save()

      expect((await request(admin, 'read')).status).toBe(200)
      expect((await request(member, 'read')).status).toBe(403)
      expect((await request(stranger, 'read')).status).toBe(404)
      expect((await request(null, 'read')).status).toBe(401)

      for (const [person, status] of [
        [admin, 403], [member, 403], [stranger, 404], [null, 401],
      ] as const) {
        expect((await request(person, 'save', {
          issuer: ISSUER, clientId: 'evil', clientSecret: 'evil',
        })).status).toBe(status)
        expect((await request(person, 'remove')).status).toBe(status)
      }

      for (const route of ['save', 'remove'] as const) {
        expect(await request(tired, route, {
          issuer: ISSUER, clientId: 'evil', clientSecret: 'evil',
        })).toMatchObject({
          status: 403, payload: { code: ADMIN_STEP_UP_REQUIRED },
        })
      }

      expect(await db().select().from(schema.ssoProviders))
        .toMatchObject([{ clientId: 'client-1' }])
    })

  it('ends the links with the provider and keeps the members', async () => {
    await save()
    await db().insert(schema.accounts).values([
      {
        userId: owner.id,
        providerId: `org-${organizationId}`,
        accountId: 'sub-1',
      },
      { userId: owner.id, providerId: 'org-999', accountId: 'sub-1' },
      { userId: owner.id, providerId: 'google', accountId: 'g-1' },
    ])

    expect((await request(owner, 'remove')).status).toBe(200)
    expect(await db().select().from(schema.ssoProviders)).toHaveLength(0)
    expect((await db().select().from(schema.accounts))
      .map(account => account.providerId)).toEqual(['org-999', 'google'])
    expect(await db().select().from(schema.organizationMembers))
      .toHaveLength(1)
  })

  describe('what the pages offer', () => {
    it('hides the page until somebody can use it', async () => {
      expect((await request(null, 'offer')).payload)
        .toEqual({ isAvailable: false, company: null })

      await save()

      expect((await request(null, 'offer')).payload)
        .toEqual({ isAvailable: true, company: null })
    })

    it('shows the page to everybody once organizations are open', async () => {
      await db().insert(schema.featureFlagRules).values({
        flag: 'organizations',
        enabled: true,
        rolloutBps: 10_000,
        salt: 'salt',
      })

      expect((await request(null, 'offer')).payload.isAvailable).toBe(true)
    })

    it('names the company only to people with its address', async () => {
      const stranger = await createPerson('eve@evil.example')
      const outsider = await createPerson('out@acme.example', {
        canUse: false,
      })

      await save()

      expect((await request(owner, 'offer')).payload.company).toBeNull()

      await addDomain('acme.example')

      expect((await request(owner, 'offer')).payload.company).toEqual({
        providerId: `org-${organizationId}`,
        organizationName: 'Acme',
        willJoin: false,
      })

      const colleague = await createPerson('new@acme.example')

      expect((await request(colleague, 'offer')).payload.company)
        .toMatchObject({ organizationName: 'Acme', willJoin: true })

      await db().insert(schema.organizationInvitations).values({
        organizationId,
        email: colleague.email,
        role: 'member',
        status: 'pending',
        inviterId: owner.id,
        expiresAt: new Date(Date.now() + DAY_IN_MS),
      })

      expect((await request(colleague, 'offer')).payload.company)
        .toMatchObject({ willJoin: false })
      expect((await request(stranger, 'offer')).payload.company).toBeNull()
      expect((await request(outsider, 'offer')).payload.company).toBeNull()
    })
  })
})
