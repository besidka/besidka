import type {
  OrganizationConnectorAppSetup,
  OrganizationConnectorHistoryPayload,
  OrganizationConnectorItem,
  OrganizationConnectorsPayload,
} from '#shared/types/organization-connectors.d'
import type { OrganizationRole } from '#shared/utils/organizations'
import type {
  FakeConnectorKv,
  MockAuthServer,
  MockAuthServerOptions,
} from '../../setup/helpers/connectors-oauth'
import type {
  MemoryExtractionTestDb,
} from '../../setup/helpers/memory-extraction-db'
import { eq } from 'drizzle-orm'
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import { CONNECTOR_CONSENT_VERSION } from '#shared/utils/connectors-policy'
import { SPACE_HEADER } from '#shared/utils/spaces'
import * as schema from '~~/server/db/schema'
import { getValidAccessToken } from '~~/server/utils/connectors/credentials'
import {
  createConnectorGate,
} from '~~/server/utils/organizations/connector-rules'
import {
  createFakeConnectorKv,
  createMockAuthServer,
  defaultMetadata,
  fakeDecrypt,
  fakeEncrypt,
  MCP_ORIGIN,
  MCP_SERVER_URL,
  REGISTER_URL,
  REVOKE_URL,
  TOKEN_URL,
} from '../../setup/helpers/connectors-oauth'
import {
  createMemoryExtractionTestDb,
  seedUser,
} from '../../setup/helpers/memory-extraction-db'

const DAY_IN_MS = 24 * 60 * 60 * 1000
const CLIENT_ID = 'acme-client-1'
const SECRET = 'acme-app-secret-AAAA'
const NEW_SECRET = 'acme-app-secret-BBBB'
const APP_PATH = '~~/server/api/v1/organizations/[slug]/connectors/[id]/app'

const routes = {
  list: () => {
    return import('~~/server/api/v1/organizations/[slug]/connectors/index.get')
  },
  add: () => {
    return import('~~/server/api/v1/organizations/[slug]/connectors/index.post')
  },
  history: () => {
    return import(
      '~~/server/api/v1/organizations/[slug]/connectors/history.get'
    )
  },
  change: () => {
    return import(
      '~~/server/api/v1/organizations/[slug]/connectors/[id]/index.put'
    )
  },
  delete: () => {
    return import(
      '~~/server/api/v1/organizations/[slug]/connectors/[id]/index.delete'
    )
  },
  block: () => {
    return import(
      '~~/server/api/v1/organizations/[slug]/connectors/blocked-hosts/index.post'
    )
  },
  discoverApp: () => import(`${APP_PATH}/discover.post.ts`),
  saveApp: () => import(`${APP_PATH}/index.put.ts`),
  deleteApp: () => import(`${APP_PATH}/index.delete.ts`),
  memberDiscover: () => {
    return import('~~/server/api/v1/connectors/connect/discover.post')
  },
  memberKey: () => import('~~/server/api/v1/connectors/index.post'),
  memberNewKey: () => {
    return import('~~/server/api/v1/connectors/[id]/credentials.post')
  },
  start: () => import('~~/server/api/v1/connectors/oauth/start.post'),
  reconnect: () => {
    return import('~~/server/api/v1/connectors/[id]/oauth/start.post')
  },
  callback: () => import('~~/server/api/v1/connectors/oauth/callback.get'),
}

interface Person {
  id: number
}

interface RequestOptions {
  params?: Record<string, string>
  query?: Record<string, string>
  body?: unknown
  space?: number
}

vi.mock('cloudflare:workers', () => ({ env: {} }))

vi.mock('~~/server/utils/request-public-origin', () => ({
  resolveRequestPublicOrigin: () => 'https://besidka.com',
}))

describe('the app of an organization', () => {
  let testDb: MemoryExtractionTestDb
  let kv: FakeConnectorKv
  let server: MockAuthServer
  let viewer: Person | null
  let alice: Person
  let adam: Person
  let bob: Person
  let eve: Person
  let acme: number
  let id: string
  let logs: unknown[]
  let answers: unknown[]

  function db() {
    return testDb.db
  }

  async function createPerson(name: string, isSteppedUp = true) {
    const userId = await seedUser(db())

    await db().update(schema.users)
      .set({ name, email: `${name}@example.test`, twoFactorEnabled: true })
      .where(eq(schema.users.id, userId))
    await db().insert(schema.sessions).values({
      userId,
      token: `token-${userId}`,
      expiresAt: new Date(Date.now() + DAY_IN_MS),
      steppedUpAt: isSteppedUp ? new Date() : null,
    })
    await db().insert(schema.featureGrants).values(
      (['organizations', 'connectors', 'connectors.oauth'] as const)
        .map(flag => ({ userId, flag, effect: 'allow' as const })),
    )

    return { id: userId }
  }

  async function createOrganization(
    slug: string,
    members: [Person, OrganizationRole][],
  ): Promise<number> {
    const [organization] = await db().insert(schema.organizations)
      .values({ name: slug, slug })
      .returning()

    for (const [person, role] of members) {
      await db().insert(schema.organizationMembers).values({
        organizationId: organization!.id, userId: person.id, role,
      })
    }

    return organization!.id
  }

  function createEvent(options: RequestOptions) {
    const url = new URL('https://besidka.com/')

    for (const [name, value] of Object.entries(options.query ?? {})) {
      url.searchParams.set(name, value)
    }

    const body = options.body === undefined
      ? undefined
      : JSON.stringify(options.body)
    const method = body ? 'POST' : 'GET'
    const headers = new Headers({
      'content-type': 'application/json',
      'origin': url.origin,
      'sec-fetch-site': 'same-origin',
      ...options.space ? { [SPACE_HEADER]: String(options.space) } : {},
      ...body ? { 'content-length': String(body.length) } : {},
    })

    return {
      method,
      context: {
        params: { slug: 'acme', ...options.params },
        log: { set: (values: unknown) => logs.push(values) },
      },
      path: `/${url.search}`,
      url,
      headers,
      req: new Request(url, { method, headers, body }),
      res: { headers: new Headers() },
      node: {
        req: { headers: Object.fromEntries(headers), method },
        res: {
          setHeader: vi.fn(), getHeader: vi.fn(), end: vi.fn(),
        },
      },
      waitUntil: vi.fn(),
    } as any
  }

  async function request<Payload = any>(
    person: Person | null,
    route: keyof typeof routes,
    options: RequestOptions = {},
  ): Promise<{ status: number, payload: Payload, event: any }> {
    viewer = person

    for (const key of [...kv.values.keys()]) {
      if (!key.startsWith('connectors:oauth:')) {
        kv.values.delete(key)
      }
    }

    const event = createEvent(options)

    vi.stubGlobal('useEvent', () => event)

    const handler = (await routes[route]()).default as unknown as (
      input: unknown,
    ) => Promise<unknown>

    try {
      const payload = await handler(event) as Payload

      answers.push(payload)

      return { status: 200, payload, event }
    } catch (exception) {
      const failure = exception as { status?: number, message: string }

      if (!failure.status) {
        throw exception
      }

      answers.push({ ...failure, message: failure.message })

      return { status: failure.status, payload: failure as Payload, event }
    }
  }

  function useServer(options: MockAuthServerOptions = {}) {
    server = createMockAuthServer(options)
    vi.stubGlobal('fetch', server.fetch)

    return server
  }

  async function item(
    host = new URL(MCP_SERVER_URL).host,
  ): Promise<OrganizationConnectorItem> {
    const { payload } = await request<OrganizationConnectorsPayload>(
      alice,
      'list',
    )

    return payload.connectors.find((connector) => {
      return connector.host === host
    })!
  }

  function saveApp(
    body: Record<string, unknown> = {},
    person: Person | null = alice,
  ) {
    return request(person, 'saveApp', {
      params: { id },
      body: {
        clientId: CLIENT_ID,
        clientSecret: SECRET,
        scopes: 'read',
        tokenEndpoint: TOKEN_URL,
        ...body,
      },
    })
  }

  async function startSignIn(person: Person): Promise<URL> {
    const { status, payload } = await request(person, 'start', {
      space: acme,
      body: {
        organizationConnectorId: id,
        consent: {
          accepted: true,
          version: CONNECTOR_CONSENT_VERSION,
          issuerHost: 'auth.example.com',
        },
      },
    })

    expect(status, JSON.stringify(payload)).toBe(200)

    return new URL(payload.authorizationUrl)
  }

  async function finishSignIn(person: Person, url: URL): Promise<string> {
    const { code, state, iss } = server.authorize(url.toString())
    const { event } = await request(person, 'callback', {
      query: { code, state, iss },
    })
    const location = event.res.headers.get('location')
      ?? event.node.res.setHeader.mock.calls
        .find(([name]: [string]) => name.toLowerCase() === 'location')?.[1]

    return String(location)
  }

  async function signIn(person: Person): Promise<string> {
    const location = await finishSignIn(person, await startSignIn(person))

    expect(location).toContain('connected=')

    return new URL(location, MCP_ORIGIN).searchParams.get('connected')!
  }

  async function connectionOf(person: Person) {
    const [row] = await db().select()
      .from(schema.connectors)
      .where(eq(schema.connectors.userId, person.id))

    return row ?? null
  }

  async function apps() {
    return await db().select().from(schema.organizationConnectorApps)
  }

  async function history(): Promise<string[]> {
    const { payload } = await request<OrganizationConnectorHistoryPayload>(
      alice,
      'history',
    )

    return payload.events.map(({ action }) => action)
  }

  function tokenForms(): URLSearchParams[] {
    return server.requestsTo(TOKEN_URL)
      .map(({ body }) => new URLSearchParams(body))
  }

  beforeEach(async () => {
    vi.stubEnv('CI', '')
    testDb = createMemoryExtractionTestDb()
    kv = createFakeConnectorKv()
    logs = []
    answers = []
    vi.stubGlobal('useDb', () => testDb.db)
    vi.stubGlobal('useKV', () => kv)
    vi.stubGlobal('useEncryptText', async (text: string) => fakeEncrypt(text))
    vi.stubGlobal('useDecryptText', async (text: string) => fakeDecrypt(text))
    vi.stubGlobal('useAnalytics', () => undefined)
    vi.stubGlobal('assertNotCrossSiteRequest', () => undefined)
    vi.stubGlobal('useUserSession', async () => {
      return viewer
        ? {
          user: { id: String(viewer.id) },
          session: { token: `token-${viewer.id}`, activeOrganizationId: null },
        }
        : null
    })
    vi.stubGlobal('useUnauthorizedError', () => {
      throw Object.assign(new Error('Unauthorized'), { status: 401 })
    })

    alice = await createPerson('alice')
    adam = await createPerson('adam', false)
    bob = await createPerson('bob')
    eve = await createPerson('eve')
    acme = await createOrganization('acme', [
      [alice, 'owner'], [adam, 'admin'], [bob, 'member'],
    ])
    await createOrganization('other', [[eve, 'owner'], [bob, 'member']])
    useServer({
      metadata: {
        ...defaultMetadata(),
        token_endpoint_auth_methods_supported: ['client_secret_post'],
      },
    })
    await request(alice, 'add', {
      body: { url: MCP_SERVER_URL, title: 'Notes' },
    })
    id = (await item()).id
  })

  afterEach(() => {
    testDb.close()
    vi.unstubAllEnvs()
    vi.unstubAllGlobals()
  })

  it('shows where the secret goes and suggests what only reads', async () => {
    const { status, payload } = await request<OrganizationConnectorAppSetup>(
      alice,
      'discoverApp',
      { params: { id }, body: {} },
    )

    expect(status).toBe(200)
    expect(payload).toEqual({
      redirectUrl: 'https://besidka.com/api/v1/connectors/oauth/callback',
      tokenEndpoint: TOKEN_URL,
      suggestedScopes: ['read'],
    })
  })

  it('lets a member sign in through it, before any other client', async () => {
    expect((await saveApp({ scopes: 'read,  read notes:view' })).status)
      .toBe(200)

    const url = await startSignIn(bob)

    expect(url.searchParams.get('client_id')).toBe(CLIENT_ID)
    expect(url.searchParams.get('scope')).toBe('read notes:view')
    expect(url.searchParams.get('code_challenge_method')).toBe('S256')
    expect(url.toString()).not.toContain(SECRET)
    expect(await finishSignIn(bob, url)).toContain('connected=')

    const [form] = tokenForms()

    expect(form!.get('client_id')).toBe(CLIENT_ID)
    expect(form!.get('client_secret')).toBe(SECRET)
    expect(server.requestsTo(REGISTER_URL)).toEqual([])
    expect((await connectionOf(bob))!.organizationAppRevision)
      .toBe((await apps())[0]!.revision)
  })

  it('keeps the secret in one encrypted place and sends it to one address',
    async () => {
      await saveApp()

      const url = await startSignIn(bob)
      const pending = [...kv.values.values()]
        .map(value => fakeDecrypt(value)).join()

      expect(pending).toContain('organizationAppRevision')
      expect(pending).not.toContain(SECRET)
      await finishSignIn(bob, url)
      await item()
      await history()
      await request(bob, 'memberDiscover', {
        space: acme, body: { organizationConnectorId: id },
      })
      await request(alice, 'delete', { params: { id } })

      const [app] = await apps()

      expect(app).toBeUndefined()

      const stored = await db().select()
        .from(schema.connectorCredentials)

      expect(JSON.stringify(stored)).not.toContain(SECRET)
      expect(JSON.stringify([answers, logs])).not.toContain(SECRET)

      for (const { url: address, body, headers } of server.requests) {
        const sent = `${address}${body}${JSON.stringify([...headers])}`

        expect(sent.includes(SECRET)).toBe(address === TOKEN_URL)
      }
    })

  it('is encrypted in the table and never answered', async () => {
    await saveApp()

    const [app] = await apps()

    expect(app!.clientSecretEncrypted).not.toContain(SECRET)
    expect(fakeDecrypt(app!.clientSecretEncrypted)).toBe(SECRET)
    expect((await item()).app).toEqual({
      clientId: CLIENT_ID,
      tokenHost: 'auth.example.com',
      scopes: 'read',
      isRejected: false,
    })
  })

  it('sends the secret in a header when the service asks for that',
    async () => {
      useServer({
        metadata: {
          ...defaultMetadata(),
          token_endpoint_auth_methods_supported: ['client_secret_basic'],
        },
      })
      await saveApp()
      await signIn(bob)

      const [sent] = server.requestsTo(TOKEN_URL)

      expect(sent!.headers.get('authorization'))
        .toBe(`Basic ${btoa(`${CLIENT_ID}:${SECRET}`)}`)
      expect(sent!.body).not.toContain(SECRET)
    })

  it('renews the access with the same app', async () => {
    await saveApp()

    const connectorId = await signIn(bob)
    const token = await getValidAccessToken(
      { userId: bob.id, connectorId, rejectedToken: 'access-token-1' },
      { db: db(), kv: kv as never },
    )

    expect(token).toBe('access-token-r1')
    expect(tokenForms().at(-1)!.get('client_secret')).toBe(SECRET)
  })

  it('never tries another client after a refusal', async () => {
    await saveApp()

    const url = await startSignIn(bob)

    server.state.tokenAnswer = {
      status: 401, body: { error: 'invalid_client' },
    }

    expect(await finishSignIn(bob, url))
      .toContain('error=CONNECTOR_ORGANIZATION_APP_REJECTED')
    expect(server.requestsTo(TOKEN_URL)).toHaveLength(1)
    expect(server.requestsTo(REGISTER_URL)).toEqual([])
    expect(await connectionOf(bob)).toBeNull()
    expect((await item()).app!.isRejected).toBe(true)

    server.state.tokenAnswer = null
    await signIn(bob)
    expect((await item()).app!.isRejected).toBe(false)
  })

  it('reads a refusal that comes with status 200', async () => {
    await saveApp()

    const url = await startSignIn(bob)

    server.state.tokenAnswer = {
      status: 200, body: { ok: false, error: 'bad_client_secret' },
    }

    expect(await finishSignIn(bob, url))
      .toContain('error=CONNECTOR_ORGANIZATION_APP_REJECTED')
  })

  it('keeps the sign-in when only the secret stopped working', async () => {
    await saveApp()

    const connectorId = await signIn(bob)

    server.state.tokenAnswer = {
      status: 401, body: { error: 'invalid_client' },
    }
    await expect(getValidAccessToken(
      { userId: bob.id, connectorId, rejectedToken: 'access-token-1' },
      { db: db(), kv: kv as never },
    )).rejects.toMatchObject({ code: 'CONNECTOR_ORGANIZATION_APP_REJECTED' })
    expect((await connectionOf(bob))!.status).not.toBe('needs-auth')
    expect((await item()).app!.isRejected).toBe(true)
  })

  it.each([
    ['a first app', async () => undefined, () => saveApp()],
    ['a new app', () => saveApp(), () => saveApp({ clientSecret: NEW_SECRET })],
    ['no app', () => saveApp(), () => {
      return request(alice, 'deleteApp', { params: { id } })
    }],
  ])('ends the sign-ins that were made before %s', async (
    _name,
    prepare,
    change,
  ) => {
    await prepare()
    await signIn(bob)
    expect((await item()).connectedMembers).toBe(1)
    expect((await change()).status).toBe(200)
    expect(await connectionOf(bob)).toBeNull()
    expect(server.requestsTo(REVOKE_URL).length).toBeGreaterThan(0)
    await signIn(bob)
    expect(await connectionOf(bob)).not.toBeNull()
  })

  it('refuses a sign-in that was open while the app changed', async () => {
    await saveApp()

    const replaced = await startSignIn(bob)

    await saveApp({ clientSecret: NEW_SECRET })
    expect(await finishSignIn(bob, replaced))
      .toContain('error=CONNECTOR_ORGANIZATION_APP_CHANGED')

    const deleted = await startSignIn(bob)

    await request(alice, 'deleteApp', { params: { id } })
    expect(await finishSignIn(bob, deleted))
      .toContain('error=CONNECTOR_ORGANIZATION_APP_CHANGED')

    const added = await startSignIn(bob)

    await saveApp()
    expect(await finishSignIn(bob, added))
      .toContain('error=CONNECTOR_ORGANIZATION_APP_CHANGED')
    expect(server.requestsTo(TOKEN_URL)).toEqual([])
    expect(await connectionOf(bob)).toBeNull()
  })

  it('refuses a connection of an older app in a message', async () => {
    await saveApp()

    const connectorId = await signIn(bob)

    await db().update(schema.organizationConnectorApps)
      .set({ revision: 'another' })

    const gate = await createConnectorGate(db(), {
      organizationId: acme,
      userId: bob.id,
      connectorIds: [connectorId],
      logger: { set: vi.fn() },
    })

    expect([...gate.refusals.keys()]).toEqual([connectorId])

    expect(await getValidAccessToken(
      { userId: bob.id, connectorId, rejectedToken: 'access-token-1' },
      { db: db(), kv: kv as never },
    )).toBeNull()
    expect(server.requestsTo(TOKEN_URL)).toHaveLength(1)
  })

  it('never sends the secret to an address that came later', async () => {
    await saveApp()
    server.state.metadata = {
      ...defaultMetadata(),
      token_endpoint: 'https://auth.example.com/other-token',
    }

    const { status, payload } = await request(bob, 'start', {
      space: acme,
      body: {
        organizationConnectorId: id,
        consent: {
          accepted: true,
          version: CONNECTOR_CONSENT_VERSION,
          issuerHost: 'auth.example.com',
        },
      },
    })

    expect(status).toBe(409)
    expect(payload.code).toBe('CONNECTOR_ORGANIZATION_APP_OUTDATED')
    expect(server.requestsTo(REGISTER_URL)).toEqual([])
  })

  it('is not saved for another address than the form showed', async () => {
    expect((await saveApp({ tokenEndpoint: `${MCP_ORIGIN}/token` })).status)
      .toBe(409)
    expect(await apps()).toEqual([])
  })

  it('takes no key from a member', async () => {
    const consent = {
      accepted: true, version: CONNECTOR_CONSENT_VERSION, issuerHost: null,
    }
    const auth = { kind: 'bearer', token: 'personal-key' }

    await saveApp()

    const { payload } = await request(bob, 'memberDiscover', {
      space: acme, body: { organizationConnectorId: id },
    })

    expect(payload.usesOrganizationApp).toBe(true)
    expect(await request(bob, 'memberKey', {
      space: acme,
      body: { organizationConnectorId: id, auth, consent },
    })).toMatchObject({
      payload: { code: 'CONNECTOR_ORGANIZATION_APP_ONLY' },
    })
    expect(await request(bob, 'memberNewKey', {
      params: { id: await signIn(bob) }, body: { auth, consent },
    })).toMatchObject({
      payload: { code: 'CONNECTOR_ORGANIZATION_APP_ONLY' },
    })
  })

  it('says that a service needs an app of the organization', async () => {
    useServer({
      metadata: {
        ...defaultMetadata(),
        client_id_metadata_document_supported: false,
        registration_endpoint: undefined,
      },
    })

    const { payload } = await request(bob, 'start', {
      space: acme,
      body: {
        organizationConnectorId: id,
        consent: {
          accepted: true,
          version: CONNECTOR_CONSENT_VERSION,
          issuerHost: 'auth.example.com',
        },
      },
    })

    expect(payload.code).toBe('CONNECTOR_ORGANIZATION_APP_NEEDED')
    expect((await saveApp()).status).toBe(200)
    await signIn(bob)
  })

  it('says so before the consent for a service that takes nothing else', async () => {
    await request(alice, 'delete', { params: { id } })
    await request(alice, 'add', {
      body: { url: 'https://mcp.slack.com/mcp', title: 'Slack' },
    })
    server.requests.length = 0

    const organizationConnectorId = (await item('mcp.slack.com')).id
    const { payload } = await request(bob, 'memberDiscover', {
      space: acme, body: { organizationConnectorId },
    })

    expect(payload.code).toBe('CONNECTOR_ORGANIZATION_APP_NEEDED')
    expect(server.requests).toEqual([])
  })

  it('is refused for a service that takes no secret', async () => {
    useServer({
      metadata: {
        ...defaultMetadata(),
        token_endpoint_auth_methods_supported: ['none'],
      },
    })
    expect((await saveApp()).payload.code)
      .toBe('CONNECTOR_ORGANIZATION_APP_UNSUPPORTED')
  })

  it.each([
    ['clientId', ''],
    ['clientId', 'with space'],
    ['clientSecret', ''],
    ['clientSecret', 'line\nbreak'],
    ['scopes', 'read"write'],
    ['scopes', 'read\\'],
  ])('refuses a broken %s', async (field, value) => {
    expect((await saveApp({ [field]: value })).status).toBe(400)
    expect(await apps()).toEqual([])
  })

  it('is for owners and admins with a fresh code', async () => {
    for (const person of [null, bob, eve, adam]) {
      expect((await saveApp({}, person)).status).toBeGreaterThanOrEqual(400)
    }

    expect(await apps()).toEqual([])
    await saveApp()

    for (const person of [null, bob, eve, adam]) {
      expect((await request(person, 'deleteApp', { params: { id } })).status)
        .toBeGreaterThanOrEqual(400)
    }

    for (const person of [null, bob, eve]) {
      expect((await request(person, 'discoverApp', {
        params: { id }, body: {},
      })).status).toBeGreaterThanOrEqual(400)
    }

    expect(await apps()).toHaveLength(1)
  })

  it('writes each change into the history once', async () => {
    await saveApp()
    await saveApp({ clientSecret: NEW_SECRET })
    await request(alice, 'deleteApp', { params: { id } })
    await request(alice, 'deleteApp', { params: { id } })

    expect((await history()).filter(action => action.startsWith('app-')))
      .toEqual(['app-deleted', 'app-replaced', 'app-saved'])
  })

  it('leaves with its connector and with a blocked host', async () => {
    await saveApp()
    await request(alice, 'delete', { params: { id } })
    expect(await apps()).toEqual([])

    await request(alice, 'add', {
      body: { url: MCP_SERVER_URL, title: 'Notes' },
    })
    id = (await item()).id
    await saveApp()
    await request(alice, 'block', { body: { address: 'example.com' } })
    expect(await apps()).toEqual([])
    expect((await saveApp()).status).toBeGreaterThanOrEqual(400)
  })

  it('signs a person in again through the same app', async () => {
    await saveApp()

    const connectorId = await signIn(bob)
    const { payload } = await request(bob, 'reconnect', {
      params: { id: connectorId }, body: {},
    })

    expect(await finishSignIn(bob, new URL(payload.authorizationUrl)))
      .toContain('connected=')
    expect(tokenForms().every((form) => {
      return form.get('client_secret') === SECRET
    })).toBe(true)
  })
})
