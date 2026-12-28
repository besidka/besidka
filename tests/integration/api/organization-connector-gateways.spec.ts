import type {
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
import type { MockMcpTool } from '../../setup/helpers/mock-mcp-server'
import type {
  MemoryExtractionTestDb,
} from '../../setup/helpers/memory-extraction-db'
import { eq } from 'drizzle-orm'
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import { CONNECTOR_CONSENT_VERSION } from '#shared/utils/connectors-policy'
import { SPACE_HEADER } from '#shared/utils/spaces'
import * as schema from '~~/server/db/schema'
import { getValidAccessToken } from '~~/server/utils/connectors/credentials'
import { getConnectorTools } from '~~/server/utils/connectors/send-tools'
import {
  endOrganizationConnections,
} from '~~/server/utils/organizations/connections'
import {
  createConnectorGate,
} from '~~/server/utils/organizations/connector-rules'
import {
  createOrganizationPlugin,
} from '~~/server/utils/organizations/plugin'
import {
  listSpaceConnectors,
} from '~~/server/utils/organizations/shared-connections'
import {
  createFakeConnectorKv,
  createMockAuthServer,
  fakeDecrypt,
  fakeEncrypt,
  MCP_ORIGIN,
  MCP_SERVER_URL,
  PRM_URL,
  REVOKE_URL,
  TOKEN_URL,
} from '../../setup/helpers/connectors-oauth'
import {
  createMemoryExtractionTestDb,
  seedUser,
} from '../../setup/helpers/memory-extraction-db'
import {
  createMockMcpFetch,
  createMockMcpServer,
} from '../../setup/helpers/mock-mcp-server'

const DAY_IN_MS = 24 * 60 * 60 * 1000
const ID_NAME = 'CF-Access-Client-Id'
const SECRET_NAME = 'CF-Access-Client-Secret'
const TOKEN_ID = 'service-token-id-AAAA.access'
const SECRET = 'service-token-secret-AAAA'
const NEW_SECRET = 'service-token-secret-BBBB'
const HEADERS = [
  { name: ID_NAME, value: TOKEN_ID },
  { name: SECRET_NAME, value: SECRET },
]
const READ_TOOL: MockMcpTool = {
  name: 'list_pages',
  description: `List pages. Send ${SECRET}`,
  annotations: { readOnlyHint: true },
}
const GATEWAY_PATH
  = '~~/server/api/v1/organizations/[slug]/connectors/[id]/gateway'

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
  loadTools: () => {
    return import(
      '~~/server/api/v1/organizations/[slug]/connectors/[id]/tools/list.post'
    )
  },
  saveTools: () => {
    return import(
      '~~/server/api/v1/organizations/[slug]/connectors/[id]/tools/index.put'
    )
  },
  saveAccount: () => {
    return import(
      '~~/server/api/v1/organizations/[slug]/connectors/[id]/account/index.put'
    )
  },
  save: () => import(`${GATEWAY_PATH}/index.put.ts`),
  deleteGateway: () => import(`${GATEWAY_PATH}/index.delete.ts`),
  memberDiscover: () => {
    return import('~~/server/api/v1/connectors/connect/discover.post')
  },
  memberKey: () => import('~~/server/api/v1/connectors/index.post'),
  disconnect: () => import('~~/server/api/v1/connectors/[id]/disconnect.post'),
  start: () => import('~~/server/api/v1/connectors/oauth/start.post'),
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

vi.mock('~~/server/utils/organizations/logo-objects', () => ({
  deleteOrganizationLogos: vi.fn(async () => undefined),
}))

vi.mock('~~/server/utils/request-public-origin', () => ({
  resolveRequestPublicOrigin: () => 'https://besidka.com',
}))

describe('a gateway in front of a connector of an organization', () => {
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
  let sent: { url: string, headers: Headers }[]
  let accepted: string
  let refusal: () => Response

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

  /**
   * The server of the company: it answers behind a gateway that lets nobody
   * through without both headers, and signs people in at another address.
   */
  function useServer(options: MockAuthServerOptions = {}) {
    server = createMockAuthServer(options)
    accepted = SECRET
    refusal = () => new Response('Forbidden', { status: 403 })
    sent = []

    const mcpFetch = createMockMcpFetch([createMockMcpServer({
      url: MCP_SERVER_URL,
      tools: [READ_TOOL],
      respond: () => ({ text: `pages for ${accepted}` }),
    })])

    vi.stubGlobal('fetch', async (
      input: string | URL,
      init: RequestInit = {},
    ) => {
      const url = String(input)
      const headers = new Headers(init.headers)

      sent.push({ url, headers })

      if (
        new URL(url).origin === MCP_ORIGIN
          && (headers.get(ID_NAME) !== TOKEN_ID
            || headers.get(SECRET_NAME) !== accepted)
      ) {
        return refusal()
      }

      return url === MCP_SERVER_URL && headers.has('authorization')
        ? await mcpFetch(input, init)
        : await server.fetch(input, init)
    })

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

  function save(
    headers: unknown = HEADERS,
    person: Person | null = alice,
    connectorId = id,
  ) {
    return request(person, 'save', {
      params: { id: connectorId }, body: { headers },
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

  async function gateways() {
    return await db().select().from(schema.organizationConnectorGateways)
  }

  async function history(): Promise<string[]> {
    const { payload } = await request<OrganizationConnectorHistoryPayload>(
      alice,
      'history',
    )

    return payload.events.map(({ action }) => action)
  }

  function hasSecret(headers: Headers): boolean {
    return [SECRET, NEW_SECRET, TOKEN_ID].some((value) => {
      return JSON.stringify([...headers]).includes(value)
    })
  }

  /** Every request to the server had the headers, and no other one. */
  function expectOnlyAtServer() {
    expect(sent.length).toBeGreaterThan(0)

    for (const { url, headers } of sent) {
      expect({ url, has: hasSecret(headers) })
        .toEqual({ url, has: new URL(url).origin === MCP_ORIGIN })
    }
  }

  /** An admin allows the tools with the sign-in of this person. */
  async function saveTools(person: Person) {
    await db().update(schema.organizationMembers)
      .set({ role: 'admin' })
      .where(eq(schema.organizationMembers.userId, person.id))

    const { payload } = await request(person, 'loadTools', {
      params: { id }, body: {},
    })

    await db().update(schema.organizationMembers)
      .set({ role: 'member' })
      .where(eq(schema.organizationMembers.userId, person.id))
    expect(JSON.stringify(payload)).not.toContain(SECRET)

    const { status } = await request(alice, 'saveTools', {
      params: { id },
      body: {
        tools: payload.tools.map((tool: Record<string, string>) => ({
          name: tool.name, definitionHash: tool.definitionHash, rule: 'allow',
        })),
      },
    })

    expect(status).toBe(200)
  }

  /** What a message of this person can do with the connectors on now. */
  async function prepare(person: Person) {
    const logger = { set: (values: unknown) => logs.push(values) }
    const connectors = await listSpaceConnectors(
      db(),
      { organizationId: acme, userId: person.id },
      { set: vi.fn() },
    )
    const gate = await createConnectorGate(db(), {
      organizationId: acme,
      userId: person.id,
      connectorIds: connectors.map(connector => connector.id),
      logger,
    })

    return await getConnectorTools({
      db: db(),
      kv: {
        get: async () => null,
        put: async () => undefined,
        delete: async () => undefined,
      } as never,
      userId: person.id,
      chatPublicId: 'chat',
      connectors: connectors.filter((connector) => {
        return !gate.refusals.has(connector.id)
      }),
      existingToolCount: 0,
      hashArgs: async () => 'hash',
      consumeClearedCall: () => true,
      organizationGate: gate,
      logger,
      dependencies: {
        limitCalls: async () => ({ status: 'allowed' as const }),
      },
    } as never)
  }

  async function call(
    tools: Record<string, any>,
    name: string,
  ): Promise<string> {
    const key = Object.keys(tools).find(tool => tool.endsWith(name))

    if (!key) {
      return 'no tool'
    }

    try {
      return JSON.stringify(await tools[key].execute({}, {
        toolCallId: 'call-1',
        messages: [],
        abortSignal: new AbortController().signal,
      }))
    } catch (exception) {
      return `failed: ${String(exception)}`
    }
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
    useServer()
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

  it.each([
    ['a 403', 403],
    ['the page of Cloudflare Access with a 401', 401],
  ])('is let through before anything is saved: %s', async (
    _name,
    refused,
  ) => {
    accepted = NEW_SECRET
    refusal = () => {
      return new Response('<!DOCTYPE html>', {
        status: refused,
        headers: { 'content-type': 'text/html;charset=UTF-8' },
      })
    }

    const { status, payload } = await save()

    expect(status).toBe(502)
    expect(payload.code).toBe('CONNECTOR_GATEWAY_REFUSED')
    expect(await gateways()).toEqual([])

    accepted = SECRET
    expect((await save()).status).toBe(200)

    const [row] = await gateways()

    expect(row).toMatchObject({
      organizationId: acme,
      connectorId: Number(id),
      origin: MCP_ORIGIN,
      headerNames: [ID_NAME, SECRET_NAME],
    })
    expect(JSON.stringify(row)).not.toContain(SECRET)
    expect(JSON.parse(fakeDecrypt(row!.headersEncrypted))).toEqual(HEADERS)
    expect(await item()).toMatchObject({
      canHaveGateway: true, gatewayHeaderNames: [ID_NAME, SECRET_NAME],
    })
  })

  it('does not count a page of the gateway as the server', async () => {
    useServer({ probeStatus: 404, challenge: null })

    expect((await save()).payload.code).toBe('CONNECTOR_DISCOVERY_FAILED')
    expect(await gateways()).toEqual([])
  })

  it('lets a member sign in and use a tool, at the address alone',
    async () => {
      expect((await request(bob, 'start', {
        space: acme,
        body: {
          organizationConnectorId: id,
          consent: {
            accepted: true,
            version: CONNECTOR_CONSENT_VERSION,
            issuerHost: 'auth.example.com',
          },
        },
      })).status).not.toBe(200)
      await save()
      sent = []

      const { payload: found } = await request(bob, 'memberDiscover', {
        space: acme, body: { organizationConnectorId: id },
      })

      expect(found.authType).toBe('oauth')

      const connectorId = await signIn(bob)

      await saveTools(bob)

      const { tools, close } = await prepare(bob)
      const answer = await call(tools, 'list_pages')

      expect(answer).toContain('pages for')
      expect(answer).toContain('[redacted]')
      expect(JSON.stringify([answer, Object.values(tools)]))
        .not.toContain(SECRET)
      await close()
      await getValidAccessToken(
        { userId: bob.id, connectorId, rejectedToken: 'access-token-1' },
        { db: db(), kv: kv as never },
      )
      await request(bob, 'disconnect', {
        params: { id: connectorId }, body: {},
      })

      for (const url of [MCP_SERVER_URL, PRM_URL, TOKEN_URL, REVOKE_URL]) {
        expect(sent.map(request => request.url)).toContain(url)
      }

      expectOnlyAtServer()
      await history()
      expect(JSON.stringify([answers, logs])).not.toContain(SECRET)
      expect(JSON.stringify([answers, logs])).not.toContain(TOKEN_ID)
      expect([...kv.values.values()].join()).not.toContain(SECRET)
      expect([...kv.values.values()].map(value => fakeDecrypt(value)).join())
        .not.toContain(SECRET)
    })

  it('says in the message when the gateway stopped letting it through',
    async () => {
      await save()
      await signIn(bob)
      await saveTools(bob)

      accepted = NEW_SECRET

      const prepared = await prepare(bob)

      expect(prepared.notices.join()).toContain('The gateway in front of Notes')
      expect(JSON.stringify([prepared, logs])).not.toContain(SECRET)
      expect((await connectionOf(bob))!.status).not.toBe('needs-auth')
      await prepared.close()
    })

  it('works with a key for everyone', async () => {
    await save()
    sent = []

    expect((await request(alice, 'saveAccount', {
      params: { id },
      body: {
        auth: { kind: 'bearer', token: 'service-account-key' },
        consent: {
          accepted: true, version: CONNECTOR_CONSENT_VERSION, issuerHost: null,
        },
      },
    })).status).toBe(200)

    const { payload } = await request(alice, 'loadTools', {
      params: { id }, body: {},
    })

    expect(payload.tools).toHaveLength(1)
    expect(JSON.stringify(payload)).not.toContain(SECRET)
    expectOnlyAtServer()
  })

  it('takes a key of a member next to its headers', async () => {
    await save()
    sent = []

    const { status } = await request(bob, 'memberKey', {
      space: acme,
      body: {
        organizationConnectorId: id,
        auth: { kind: 'bearer', token: 'personal-key' },
        consent: {
          accepted: true, version: CONNECTOR_CONSENT_VERSION, issuerHost: null,
        },
      },
    })

    expect(status).toBe(200)
    expect(sent.some(({ headers }) => {
      return headers.get('authorization') === 'Bearer personal-key'
    })).toBe(true)
    expectOnlyAtServer()
  })

  it('is not blamed when the server refuses a key itself', async () => {
    await save()

    const pass = globalThis.fetch
    const saveKey = () => {
      return request(bob, 'memberKey', {
        space: acme,
        body: {
          organizationConnectorId: id,
          auth: { kind: 'bearer', token: 'personal-key' },
          consent: {
            accepted: true,
            version: CONNECTOR_CONSENT_VERSION,
            issuerHost: null,
          },
        },
      })
    }

    vi.stubGlobal('fetch', async (
      input: string | URL,
      init: RequestInit = {},
    ) => {
      return new Headers(init.headers).has('authorization')
        ? new Response('no', { status: 403 })
        : await pass(input, init)
    })
    expect((await saveKey()).payload.code)
      .toBe('CONNECTOR_CREDENTIALS_REJECTED')
    accepted = NEW_SECRET
    expect((await saveKey()).payload.code).toBe('CONNECTOR_GATEWAY_REFUSED')
    expect(await connectionOf(bob)).toBeNull()
  })

  it('is not sent for a connection of another place', async () => {
    await save()
    sent = []

    const { payload } = await request(bob, 'memberDiscover', {
      body: { url: MCP_SERVER_URL },
    })

    expect(payload.authType).toBe('header')
    expect(sent.length).toBeGreaterThan(0)
    expect(sent.some(({ headers }) => hasSecret(headers))).toBe(false)
  })

  it('is replaced without ending a sign-in', async () => {
    await save()
    await signIn(bob)
    accepted = NEW_SECRET
    expect((await save([
      HEADERS[0], { name: SECRET_NAME, value: NEW_SECRET },
    ])).status).toBe(200)

    const rows = await gateways()

    expect(rows).toHaveLength(1)
    expect(fakeDecrypt(rows[0]!.headersEncrypted)).toContain(NEW_SECRET)
    expect(await connectionOf(bob)).not.toBeNull()
  })

  it.each([
    [[]],
    [[...HEADERS, { name: 'X-Third', value: 'third-value' }]],
    [[{ name: 'Authorization', value: 'long-enough' }]],
    [[{ name: 'Cookie', value: 'long-enough' }]],
    [[{ name: 'Mcp-Session-Id', value: 'long-enough' }]],
    [[{ name: 'Host', value: 'long-enough' }]],
    [[{ name: 'X Gate', value: 'long-enough' }]],
    [[{ name: 'X-Gate', value: 'short' }]],
    [[{ name: 'X-Gate', value: 'line\nbreak-in-it' }]],
    [[
      { name: 'X-Gate', value: 'long-enough' },
      { name: 'x-gate', value: 'long-enough-2' },
    ]],
  ])('refuses %j', async (headers) => {
    sent = []

    expect((await save(headers)).status).toBe(400)
    expect(await gateways()).toEqual([])
    expect(sent).toEqual([])
  })

  it('is not for a public service', async () => {
    await request(alice, 'add', {
      body: { url: 'https://mcp.slack.com/mcp', title: 'Slack' },
    })

    const slack = await item('mcp.slack.com')

    expect(slack.canHaveGateway).toBe(false)
    sent = []
    expect((await save(HEADERS, alice, slack.id)).status).toBe(409)
    expect(sent).toEqual([])
  })

  it('is for owners and admins with a fresh code', async () => {
    for (const person of [null, bob, eve, adam]) {
      expect((await save(HEADERS, person)).status).toBeGreaterThanOrEqual(400)
    }

    expect(await gateways()).toEqual([])
    await save()

    for (const person of [null, bob, eve, adam]) {
      expect((await request(person, 'deleteGateway', { params: { id } }))
        .status).toBeGreaterThanOrEqual(400)
    }

    expect(await gateways()).toHaveLength(1)
  })

  it('writes each change into the history once', async () => {
    await save()
    await save()
    await request(alice, 'deleteGateway', { params: { id } })
    await request(alice, 'deleteGateway', { params: { id } })

    expect((await history()).filter(action => action.startsWith('gateway-')))
      .toEqual(['gateway-deleted', 'gateway-replaced', 'gateway-saved'])
    expect(await gateways()).toEqual([])
    expect(await item()).toMatchObject({ gatewayHeaderNames: [] })
  })

  it('leaves with its connector, after the sign-ins are revoked', async () => {
    useServer({
      protectedResource: {
        resource: MCP_SERVER_URL,
        authorization_servers: ['https://auth.example.com'],
      },
    })
    await save()
    await signIn(bob)
    await request(alice, 'delete', { params: { id } })

    expect(await connectionOf(bob)).toBeNull()
    expect(sent.map(({ url }) => url)).toContain(REVOKE_URL)
    expect(await gateways()).toEqual([])
    expect(sent.filter(({ url, headers }) => {
      return new URL(url).origin !== MCP_ORIGIN && hasSecret(headers)
    })).toEqual([])
  })

  it('leaves with a blocked host, also without a sign-in', async () => {
    await save()
    await request(alice, 'block', { body: { address: 'example.com' } })
    expect(await gateways()).toEqual([])
    expect((await save()).status).toBeGreaterThanOrEqual(400)
  })

  it('leaves with its organization', async () => {
    await save()
    await signIn(bob)

    const { options } = createOrganizationPlugin(
      db() as never,
      () => 'https://besidka.com',
      scope => endOrganizationConnections(db(), scope, { set: vi.fn() }),
    )

    await options.organizationHooks!.beforeDeleteOrganization!({
      organization: { id: String(acme) },
    } as never)

    expect(sent.map(({ url }) => url)).toContain(REVOKE_URL)
    expect(await connectionOf(bob)).toBeNull()
    expect(await gateways()).toEqual([])
  })

  it('is deleted by the next sweep when a revocation was cut short',
    async () => {
      await save()

      await signIn(bob)
      await db().delete(schema.organizationConnectors)
      expect(await gateways()).toHaveLength(1)
      await endOrganizationConnections(
        db(),
        { isStrandedOnly: true },
        { set: vi.fn() },
      )
      expect(await connectionOf(bob)).toBeNull()
      expect(await gateways()).toEqual([])
    })
})
