import type {
  OrganizationConnectorHistoryPayload,
  OrganizationConnectorItem,
  OrganizationConnectorsPayload,
} from '#shared/types/organization-connectors.d'
import type { OrganizationRole } from '#shared/utils/organizations'
import type {
  MemoryExtractionTestDb,
} from '../../setup/helpers/memory-extraction-db'
import type {
  MockMcpServer,
  MockMcpTool,
} from '../../setup/helpers/mock-mcp-server'
import { and, eq } from 'drizzle-orm'
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import { CONNECTOR_CONSENT_VERSION } from '#shared/utils/connectors-policy'
import { SPACE_HEADER } from '#shared/utils/spaces'
import * as schema from '~~/server/db/schema'
import { getConnectorTools } from '~~/server/utils/connectors/send-tools'
import {
  createConnector,
  updateConnector,
} from '~~/server/utils/connectors/store'
import {
  createConnectorGate,
} from '~~/server/utils/organizations/connector-rules'
import {
  deleteConnectorsOfOrganization,
  removePersonFromConnectors,
} from '~~/server/utils/organizations/connector-store'
import {
  endOrganizationAccess,
} from '~~/server/utils/organizations/end-work'
import {
  listSpaceConnectors,
} from '~~/server/utils/organizations/shared-connections'
import {
  fakeDecrypt,
  fakeEncrypt,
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
const NOTES_URL = 'https://mcp.notes.example.com/mcp'
const KEY = 'service-account-key-AAAA'
const NEW_KEY = 'service-account-key-BBBB'

const READ_TOOL: MockMcpTool = {
  name: 'list_pages',
  description: 'List pages.',
  annotations: { readOnlyHint: true },
}
const WRITE_TOOL: MockMcpTool = {
  name: 'create_page',
  description: 'Create a page.',
}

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
  block: () => {
    return import(
      '~~/server/api/v1/organizations/[slug]/connectors/blocked-hosts/index.post'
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
  addPerson: () => {
    return import(
      '~~/server/api/v1/organizations/[slug]/connectors/[id]/people/index.post'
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
  deleteAccount: () => {
    return import(
      '~~/server/api/v1/organizations/[slug]/connectors/[id]/account/index.delete'
    )
  },
  memberConnectors: () => import('~~/server/api/v1/connectors/index.get'),
  memberTools: () => {
    return import('~~/server/api/v1/connectors/[id]/tools/list.post')
  },
  memberCredentials: () => {
    return import('~~/server/api/v1/connectors/[id]/credentials.post')
  },
  memberConsent: () => {
    return import('~~/server/api/v1/connectors/[id]/consent/index.post')
  },
  withdraw: () => {
    return import('~~/server/api/v1/connectors/[id]/consent/withdraw.post')
  },
  disconnect: () => {
    return import('~~/server/api/v1/connectors/[id]/disconnect.post')
  },
  startSignIn: () => import('~~/server/api/v1/connectors/oauth/start.post'),
}

interface Person {
  id: number
}

interface RequestOptions {
  params?: Record<string, string>
  body?: unknown
  space?: number
}

vi.mock('cloudflare:workers', () => ({ env: {} }))

vi.mock('~~/server/utils/request-public-origin', () => ({
  resolveRequestPublicOrigin: () => 'https://besidka.com',
}))

describe('one account for everyone', () => {
  let testDb: MemoryExtractionTestDb
  let kvValues: Map<string, string>
  let viewer: Person | null
  let alice: Person
  let adam: Person
  let bob: Person
  let eve: Person
  let acme: number
  let logs: unknown[]
  let acceptedKey: string

  function db() {
    return testDb.db
  }

  async function createPerson(name: string, isSteppedUp = true) {
    const id = await seedUser(db())

    await db().update(schema.users)
      .set({
        name,
        email: `${name}@example.test`,
        twoFactorEnabled: true,
      })
      .where(eq(schema.users.id, id))
    await db().insert(schema.sessions).values({
      userId: id,
      token: `token-${id}`,
      expiresAt: new Date(Date.now() + DAY_IN_MS),
      steppedUpAt: isSteppedUp ? new Date() : null,
    })
    await db().insert(schema.featureGrants).values(
      (['organizations', 'connectors'] as const).map((flag) => {
        return { userId: id, flag, effect: 'allow' as const }
      }),
    )

    return { id }
  }

  async function createOrganization(
    slug: string,
    members: [Person, OrganizationRole][],
  ): Promise<number> {
    const [organization] = await db().insert(schema.organizations)
      .values({ name: slug === 'acme' ? 'Acme' : 'Other', slug })
      .returning()

    for (const [person, role] of members) {
      await db().insert(schema.organizationMembers).values({
        organizationId: organization!.id, userId: person.id, role,
      })
    }

    return organization!.id
  }

  function createEvent(options: RequestOptions = {}) {
    const url = new URL('https://besidka.com/')
    const headers = new Headers({
      'content-type': 'application/json',
      'origin': url.origin,
      'sec-fetch-site': 'same-origin',
    })

    if (options.space !== undefined) {
      headers.set(SPACE_HEADER, String(options.space))
    }

    const body = options.body === undefined
      ? undefined
      : JSON.stringify(options.body)

    if (body) {
      headers.set('content-length', String(body.length))
    }

    const method = body ? 'POST' : 'GET'

    return {
      method,
      context: {
        params: { slug: 'acme', ...options.params },
        log: { set: (values: unknown) => logs.push(values) },
      },
      path: '/',
      url,
      headers,
      req: new Request(url, { method, headers, body }),
      res: { headers: new Headers() },
      node: {
        req: { headers: Object.fromEntries(headers), method },
        res: {},
      },
      waitUntil: vi.fn(),
    } as any
  }

  async function request<Payload = any>(
    person: Person | null,
    route: keyof typeof routes,
    options: RequestOptions = {},
  ): Promise<{ status: number, payload: Payload }> {
    viewer = person
    kvValues.clear()

    const event = createEvent(options)

    vi.stubGlobal('useEvent', () => event)

    const handler = (await routes[route]()).default as unknown as (
      input: unknown,
    ) => Promise<unknown>

    try {
      return { status: 200, payload: await handler(event) as Payload }
    } catch (exception) {
      const failure = exception as { status?: number }

      if (!failure.status) {
        throw exception
      }

      return { status: failure.status, payload: failure as Payload }
    }
  }

  beforeEach(async () => {
    vi.stubEnv('CI', '')
    testDb = createMemoryExtractionTestDb()
    kvValues = new Map()
    logs = []
    acceptedKey = KEY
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
    adam = await createPerson('adam')
    bob = await createPerson('bob')
    eve = await createPerson('eve')
    acme = await createOrganization('acme', [
      [alice, 'owner'], [adam, 'admin'], [bob, 'member'],
    ])
    await createOrganization('other', [[eve, 'owner'], [bob, 'member']])
  })

  afterEach(() => {
    testDb.close()
    vi.unstubAllEnvs()
    vi.unstubAllGlobals()
  })

  /** The service answers only to this key, and may repeat it. */
  function serve(options: {
    key?: string
    tools?: MockMcpTool[]
    answer?: string
    result?: { content: unknown[], structuredContent?: unknown }
    url?: string
  } = {}): MockMcpServer {
    const server = createMockMcpServer({
      url: options.url ?? NOTES_URL,
      tools: options.tools ?? [READ_TOOL, WRITE_TOOL],
      respond: () => options.result ?? { text: options.answer ?? 'pages' },
    })
    const fetch = createMockMcpFetch([server])

    acceptedKey = options.key ?? KEY
    vi.stubGlobal('fetch', async (
      input: string | URL | Request,
      init?: RequestInit,
    ) => {
      const authorization = new Headers(init?.headers).get('authorization')

      return authorization === `Bearer ${acceptedKey}`
        ? await fetch(input, init)
        : new Response(`Bad key ${authorization}`, { status: 401 })
    })

    return server
  }

  async function add(url = NOTES_URL): Promise<string> {
    expect((await request(alice, 'add', {
      body: { url, title: 'Notes' },
    })).status).toBe(200)

    return (await item(new URL(url).host)).id
  }

  async function item(
    host = 'mcp.notes.example.com',
  ): Promise<OrganizationConnectorItem> {
    const { payload } = await request<OrganizationConnectorsPayload>(
      alice,
      'list',
    )

    return payload.connectors.find((connector) => {
      return connector.host === host
    })!
  }

  function saveAccount(
    id: string,
    key = KEY,
    { person = alice, version = CONNECTOR_CONSENT_VERSION } = {},
  ) {
    return request(person, 'saveAccount', {
      params: { id },
      body: {
        auth: { kind: 'bearer', token: key },
        consent: { accepted: true, version, issuerHost: null },
      },
    })
  }

  /** On the list, reviewed and with a key that works. */
  async function share(): Promise<string> {
    const id = await add()

    serve()
    expect((await saveAccount(id)).status).toBe(200)

    const { payload } = await request(alice, 'loadTools', {
      params: { id }, body: {},
    })

    await request(alice, 'saveTools', {
      params: { id },
      body: {
        tools: payload.tools.map((tool: {
          name: string
          definitionHash: string
          suggestedRule: string
        }) => {
          return {
            name: tool.name,
            definitionHash: tool.definitionHash,
            rule: tool.suggestedRule,
          }
        }),
      },
    })

    return id
  }

  async function connectionsOf(person: Person) {
    return await listSpaceConnectors(
      db(),
      { organizationId: acme, userId: person.id },
      { set: vi.fn() },
    )
  }

  async function signIn(person: Person, id: string): Promise<string> {
    const connector = await createConnector(db(), {
      userId: person.id,
      organization: {
        organizationId: acme, organizationConnectorId: Number(id),
      },
      title: 'Notes',
      url: NOTES_URL,
      slugBase: 'notes',
      createdVia: 'app',
      connected: {
        authType: 'oauth',
        consent: {
          issuerHost: null,
          version: CONNECTOR_CONSENT_VERSION,
          givenAt: new Date(),
        },
        toolMode: 'manual',
      },
    })

    return connector.id
  }

  /** What a message of this person can do with the connectors on now. */
  async function prepare(person: Person, logged: unknown[] = []) {
    const connectors = await connectionsOf(person)
    const logger = { set: (values: unknown) => logged.push(values) }
    const gate = await createConnectorGate(db(), {
      organizationId: acme,
      userId: person.id,
      connectorIds: connectors.map(({ id }) => id),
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
      connectors: connectors.filter(({ id }) => !gate.refusals.has(id)),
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
    const key = Object.keys(tools).find(tool => tool.endsWith(name))!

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

  async function history(): Promise<string[]> {
    const { payload } = await request<OrganizationConnectorHistoryPayload>(
      alice,
      'history',
    )

    return payload.events.map(({ action }) => action)
  }

  function optOuts() {
    return db().select().from(schema.organizationConnectorOptOuts)
  }

  function accounts() {
    return db().select().from(schema.organizationConnectorAccounts)
  }

  async function refuse(id: string) {
    acceptedKey = 'withdrawn'

    return await request(alice, 'loadTools', { params: { id }, body: {} })
  }

  describe('a new member', () => {
    it('uses the connector with no sign-in', async () => {
      await share()

      const { payload } = await request(bob, 'memberConnectors', {
        space: acme,
      })

      expect(payload.connectors).toMatchObject([{
        authType: 'shared',
        status: 'ready',
        enabled: true,
        consent: { state: 'current' },
      }])
      expect(payload.organization.listed).toMatchObject([{
        isShared: true, connectionId: payload.connectors[0].id,
      }])

      const { tools, close } = await prepare(bob)

      expect(await call(tools, 'list_pages')).toContain('pages')
      await close()
    })

    it('is not stopped by a blocked host of something else', async () => {
      await share()
      await request(alice, 'block', { body: { address: 'tracker.example' } })

      expect(await connectionsOf(bob)).toHaveLength(1)
    })

    it('has one connection when two lists open at the same time', async () => {
      await share()
      await Promise.all([connectionsOf(bob), connectionsOf(bob)])

      expect(await connectionsOf(bob)).toHaveLength(1)
    })

    it('gets it the first time a message is sent, too', async () => {
      await share()

      const { tools, close } = await prepare(bob)

      expect(Object.keys(tools)).toHaveLength(2)
      await close()
    })
  })

  it('takes the place of the app of the organization', async () => {
    const id = await add()

    await db().insert(schema.organizationConnectorApps).values({
      organizationId: acme,
      connectorId: Number(id),
      clientId: 'client',
      clientSecretEncrypted: fakeEncrypt('secret'),
      issuer: 'https://auth.example.com',
      tokenEndpoint: 'https://auth.example.com/token',
      tokenEndpointAuthMethod: 'client_secret_post',
      revision: 'one',
    })
    serve({ key: 'another' })
    expect((await saveAccount(id)).status).toBeGreaterThanOrEqual(400)
    expect((await item()).app).not.toBeNull()

    serve()
    expect((await saveAccount(id)).status).toBe(200)
    expect((await item()).app).toBeNull()
    expect(await history()).toContain('app-deleted')
  })

  describe('a member who may not use it', () => {
    it('is refused by the server until an admin chooses them', async () => {
      const id = await share()
      const [connection] = await connectionsOf(bob)

      await request(alice, 'change', {
        params: { id }, body: { access: 'chosen' },
      })

      const gate = await createConnectorGate(db(), {
        organizationId: acme,
        userId: bob.id,
        connectorIds: [connection!.id],
        logger: { set: vi.fn() },
      })

      expect(gate.refusals.get(connection!.id)).toBe('person')
      expect((await request(bob, 'memberTools', {
        params: { id: connection!.id }, body: {}, space: acme,
      })).status).toBeGreaterThanOrEqual(400)

      const server = serve()
      const { tools, close } = await prepare(bob)

      expect(tools).toEqual({})
      expect(server.requests).toEqual([])
      await close()

      await request(alice, 'addPerson', {
        params: { id }, body: { email: 'bob@example.test' },
      })

      const chosen = await prepare(bob)

      expect(await call(chosen.tools, 'list_pages')).toContain('pages')
      await chosen.close()
    })

    it('never gets a connection when they were not chosen before', async () => {
      const id = await add()

      await request(alice, 'change', {
        params: { id }, body: { access: 'chosen' },
      })
      serve()
      await saveAccount(id)

      expect(await connectionsOf(bob)).toEqual([])
      expect((await request(bob, 'memberConnectors', { space: acme }))
        .payload.organization.listed).toEqual([])
    })

    it('is refused in the middle of an answer', async () => {
      const id = await share()
      const { tools, close } = await prepare(bob)
      const server = serve()

      await request(alice, 'change', {
        params: { id }, body: { access: 'chosen' },
      })

      expect(await call(tools, 'list_pages')).not.toContain('pages"')
      expect(server.callCount('tools/call')).toBe(0)
      await close()
    })

    it('loses it when they leave, and a stranger never has it', async () => {
      await share()
      await connectionsOf(bob)
      await db().delete(schema.organizationMembers).where(and(
        eq(schema.organizationMembers.organizationId, acme),
        eq(schema.organizationMembers.userId, bob.id),
      ))
      await endOrganizationAccess(db(), {
        organizationId: acme, userId: bob.id,
      } as never, { set: vi.fn() } as never)

      expect(await connectionsOf(bob)).toEqual([])
      expect(await connectionsOf(eve)).toEqual([])
      expect(await accounts()).toHaveLength(1)
    })
  })

  describe('the key', () => {
    it('is in no answer, no log and no table but encrypted', async () => {
      const id = await share()
      const [connection] = await connectionsOf(bob)
      const params = { id: connection!.id }
      const answers = [
        await saveAccount(id),
        await request(alice, 'list'),
        await request(alice, 'history'),
        await request(alice, 'loadTools', { params: { id }, body: {} }),
        await request(bob, 'memberConnectors', { space: acme }),
        await request(bob, 'memberTools', { params, body: {}, space: acme }),
      ]

      expect(answers.map(({ status }) => status))
        .toEqual([200, 200, 200, 200, 200, 200])
      expect(JSON.stringify(answers)).not.toContain('service-account-key')
      expect(JSON.stringify(logs)).not.toContain('service-account-key')

      const [account] = await accounts()

      expect(JSON.stringify(account)).not.toContain('service-account-key')
      expect(JSON.stringify(answers)).not.toContain(
        account!.headerValueEncrypted,
      )
      expect(await db().select().from(schema.connectorCredentials)).toEqual([])
    })

    it('is never repeated by an error of the service', async () => {
      const id = await add()

      serve({ key: 'another-key-entirely' })

      const refused = await saveAccount(id)

      expect(refused).toMatchObject({
        status: 400, payload: { code: 'CONNECTOR_CREDENTIALS_REJECTED' },
      })
      expect(String(refused.payload) + JSON.stringify(refused.payload))
        .not.toContain(KEY)
      expect(JSON.stringify(logs)).not.toContain(KEY)
      expect(await accounts()).toEqual([])
    })

    it('is taken out of what the service answers', async () => {
      const id = await add()
      const leaky = [{ ...READ_TOOL, description: `Send Bearer ${KEY}` }]

      serve({ tools: leaky })
      expect((await saveAccount(id)).status).toBe(200)

      const { payload } = await request(alice, 'loadTools', {
        params: { id }, body: {},
      })

      expect(JSON.stringify(payload)).not.toContain(KEY)

      await request(alice, 'saveTools', {
        params: { id },
        body: {
          tools: [{
            name: 'list_pages',
            definitionHash: payload.tools[0].definitionHash,
            rule: 'allow',
          }],
        },
      })
      serve({ tools: leaky, answer: `Your key is ${KEY}.` })

      const { tools, close } = await prepare(bob)
      const answer = await call(tools, 'list_pages')

      expect(answer).toContain('Your key is')
      expect(answer).not.toContain(KEY)
      expect(JSON.stringify(Object.values(tools).map((tool) => {
        return (tool as { description?: string }).description
      }))).not.toContain(KEY)
      await close()
    })

    it.each(['resource', 'resource_link'])(
      'is taken out of an address before the address is cut: %s',
      async (type) => {
        const start = 'https://files.example.com/?key='

        await share()

        for (const visible of [1, 12, KEY.length - 1, KEY.length]) {
          const uri = `${start.padEnd(200 - visible, 'a')}${KEY}&more=1`
          const item = type === 'resource'
            ? { type, resource: { uri, text: 'one' } }
            : { type, name: 'file', uri }

          serve({ result: { content: [item] } })

          const { tools, close } = await prepare(bob)
          const answer = await call(tools, 'list_pages')

          expect(answer).toContain(start)
          expect(answer).not.toContain(`aaaa${KEY.slice(0, visible)}`)
          await close()
        }
      },
    )

    it('is taken out of JSON, also with a quote in it', async () => {
      const id = await add()
      const key = 'service"account\\key'

      serve({ key })
      expect((await saveAccount(id, key)).status).toBe(200)

      const { payload } = await request(alice, 'loadTools', {
        params: { id }, body: {},
      })

      await request(alice, 'saveTools', {
        params: { id },
        body: {
          tools: payload.tools.map((tool: Record<string, string>) => ({
            name: tool.name, definitionHash: tool.definitionHash, rule: 'allow',
          })),
        },
      })

      for (const result of [
        { content: [], structuredContent: { page: 'one', key } },
        { content: [{ type: 'text', text: JSON.stringify({ page: 'one', key }) }] },
      ]) {
        serve({ key, result })

        const { tools, close } = await prepare(bob)
        const answer = await call(tools, 'list_pages')

        expect(answer).toContain('one')
        expect(answer).toContain('[redacted]')
        expect(answer).not.toContain('account')
        await close()
      }
    })

    it('is refused when it is too short to be taken out', async () => {
      const id = await add()

      serve({ key: 'short' })

      expect((await saveAccount(id, 'short')).status).toBe(400)
      expect(await accounts()).toEqual([])
    })

    it('is replaced for everybody, and the old one is gone', async () => {
      const id = await share()

      await connectionsOf(bob)
      serve({ key: NEW_KEY })
      expect((await saveAccount(id, NEW_KEY)).status).toBe(200)

      const { tools, close } = await prepare(bob)

      expect(await call(tools, 'list_pages')).toContain('pages')
      expect(await accounts()).toHaveLength(1)
      expect(await history()).toEqual(expect.arrayContaining([
        'account-saved', 'account-replaced',
      ]))
      await close()
    })

    it.each(['delete', 'block', 'organization'] as const)(
      'is deleted with its connector: %s',
      async (way) => {
        const id = await share()

        if (way === 'delete') {
          await request(alice, 'delete', { params: { id } })
        } else if (way === 'block') {
          await request(alice, 'block', { body: { address: 'example.com' } })
        } else {
          await db().batch(deleteConnectorsOfOrganization(db(), acme) as never)
        }

        expect(await accounts()).toEqual([])
      },
    )
  })

  describe('a key that stopped working', () => {
    it('is shown to the admins until it is replaced', async () => {
      const id = await share()

      expect((await item()).account).toBe('ready')
      expect((await refuse(id)).payload)
        .toMatchObject({ code: 'CONNECTOR_ACCOUNT_REJECTED' })
      expect((await item()).account).toBe('rejected')

      serve({ key: NEW_KEY })
      await saveAccount(id, NEW_KEY)

      expect((await item()).account).toBe('ready')
    })

    it('is noticed by a message of a member, who is never asked to sign in',
      async () => {
        await share()
        await connectionsOf(bob)
        acceptedKey = 'withdrawn'

        const { tools, close } = await prepare(bob)

        expect(tools).toEqual({})
        expect((await item()).account).toBe('rejected')
        expect((await connectionsOf(bob))[0])
          .toMatchObject({ authType: 'shared', status: 'ready' })
        await close()

        acceptedKey = KEY

        const again = await prepare(bob)

        expect(await call(again.tools, 'list_pages')).toContain('pages')
        expect((await item()).account).toBe('ready')
        await again.close()
      })

    it('is not blamed for an outage', async () => {
      const id = await share()

      vi.stubGlobal('fetch', async () => new Response('', { status: 500 }))
      await request(alice, 'loadTools', { params: { id }, body: {} })

      expect((await item()).account).toBe('ready')
    })
  })

  describe('the consent', () => {
    it('is asked again from the admins when the text changed', async () => {
      const id = await share()

      await db().update(schema.organizationConnectorAccounts)
        .set({ consentVersion: '2020-01-a' })

      expect((await item()).account).toBe('consent-outdated')
      expect((await connectionsOf(bob))[0]).toMatchObject({
        consentVersion: '2020-01-a',
      })

      const server = serve()
      const { tools, close } = await prepare(bob)

      expect(tools).toEqual({})
      expect(server.requests).toEqual([])
      await close()

      await saveAccount(id)

      const again = await prepare(bob)

      expect(Object.keys(again.tools)).toHaveLength(2)
      await again.close()
    })

    it('must be the current text', async () => {
      const id = await add()

      serve()

      expect((await saveAccount(id, KEY, { version: '2020-01-a' })).status)
        .toBe(409)
      expect(await accounts()).toEqual([])
    })
  })

  describe('the rules', () => {
    it.each([
      'https://gmailmcp.googleapis.com/mcp/v1',
      'https://drive.google.com/mcp',
      'https://mcp.slack.com/mcp',
    ])('never offer one account for %s', async (url) => {
      const id = await add(url)
      const server = serve({ url })

      expect((await item(new URL(url).host)).canShareAccount).toBe(false)
      expect((await saveAccount(id)).status).toBe(409)
      expect(server.requests).toEqual([])
      expect(await accounts()).toEqual([])
    })

    it('make a tool that changes something ask, and keep the rest', async (
    ) => {
      const id = await add()

      serve()
      await saveAccount(id)

      const { payload } = await request(alice, 'loadTools', {
        params: { id }, body: {},
      })
      const [read, write] = payload.tools

      await request(alice, 'deleteAccount', { params: { id } })
      await request(alice, 'saveTools', {
        params: { id },
        body: {
          tools: [read, write].map(({ name, definitionHash }) => {
            return { name, definitionHash, rule: 'allow' }
          }),
        },
      })
      expect((await item()).tools).toEqual({ allow: 2, ask: 0, off: 0 })

      await saveAccount(id)
      expect((await item()).tools).toEqual({ allow: 1, ask: 1, off: 0 })
    })

    it('let only owners and admins with a fresh code change the key',
      async () => {
        const id = await add()

        serve()

        expect((await saveAccount(id, KEY, { person: bob })).status)
          .toBeGreaterThanOrEqual(403)
        expect((await saveAccount(id, KEY, { person: eve })).status).toBe(404)
        expect((await request(bob, 'deleteAccount', { params: { id } }))
          .status).toBeGreaterThanOrEqual(403)

        await db().update(schema.sessions).set({ steppedUpAt: null })

        expect((await saveAccount(id)).status).toBe(403)
        expect(await accounts()).toEqual([])
      })
  })

  describe('the change between both ways', () => {
    it('ends the sign-ins of members, and back', async () => {
      const id = await add()
      const own = await signIn(bob, id)

      serve()
      await saveAccount(id)

      const shared = await connectionsOf(bob)

      expect(shared).toMatchObject([{ authType: 'shared' }])
      expect(shared[0]!.id).not.toBe(own)

      await request(alice, 'deleteAccount', { params: { id } })

      expect(await connectionsOf(bob)).toEqual([])
      expect(await accounts()).toEqual([])
      expect((await item()).account).toBeNull()
      expect((await history())[0]).toBe('account-deleted')

      await expect(signIn(bob, id)).resolves.toBeTruthy()
    })

    it('refuses a sign-in of one\'s own while one account is used', async () => {
      const id = await share()
      const [connection] = await connectionsOf(bob)
      const params = { id: connection!.id }
      const consent = {
        accepted: true, version: CONNECTOR_CONSENT_VERSION, issuerHost: null,
      }

      for (const [route, body] of [
        ['memberCredentials', { auth: { kind: 'bearer', token: NEW_KEY } }],
        ['memberConsent', consent],
        ['withdraw', {}],
        ['disconnect', {}],
      ] as const) {
        expect(await request(bob, route, { params, body, space: acme }))
          .toMatchObject({
            status: 409, payload: { code: 'CONNECTOR_ORGANIZATION_ACCOUNT' },
          })
      }

      expect((await request(bob, 'startSignIn', {
        body: { organizationConnectorId: id, consent }, space: acme,
      })).status).toBeGreaterThanOrEqual(400)
      expect(await connectionsOf(bob)).toMatchObject([{ id: connection!.id }])
      expect(await db().select().from(schema.connectorCredentials)).toEqual([])
    })

    it('lets a member turn it off for themselves, also after a new key',
      async () => {
        const id = await share()
        const [connection] = await connectionsOf(bob)

        await updateConnector(db(), bob.id, connection!.id, { enabled: false })
        await saveAccount(id)

        expect(await connectionsOf(bob)).toMatchObject([{ enabled: false }])
      })

    it('keeps it off for that member after the key was deleted', async () => {
      const id = await share()
      const [connection] = await connectionsOf(bob)

      await connectionsOf(adam)
      await updateConnector(db(), bob.id, connection!.id, { enabled: false })
      await request(alice, 'deleteAccount', { params: { id } })
      await saveAccount(id)

      expect(await optOuts()).toMatchObject([{ userId: bob.id }])
      expect(await connectionsOf(adam)).toMatchObject([{ enabled: true }])

      const [next] = await connectionsOf(bob)

      expect(next).toMatchObject({ enabled: false })

      await updateConnector(db(), bob.id, next!.id, { enabled: true })
      await request(alice, 'deleteAccount', { params: { id } })
      await saveAccount(id)

      expect(await optOuts()).toEqual([])
      expect(await connectionsOf(bob)).toMatchObject([{ enabled: true }])
    })

    it('keeps an own sign-in that was off, off with the one account',
      async () => {
        const id = await add()
        const own = await signIn(bob, id)

        await updateConnector(db(), bob.id, own, { enabled: false })
        serve()
        await saveAccount(id)

        expect(await connectionsOf(bob)).toMatchObject([
          { authType: 'shared', enabled: false },
        ])
      })

    it.each(['delete', 'leave', 'organization'] as const)(
      'forgets who turned it off when it does not matter any more: %s',
      async (way) => {
        const id = await share()
        const [connection] = await connectionsOf(bob)

        await updateConnector(db(), bob.id, connection!.id, { enabled: false })
        await request(alice, 'deleteAccount', { params: { id } })
        expect(await optOuts()).toHaveLength(1)

        if (way === 'delete') {
          await request(alice, 'delete', { params: { id } })
        } else if (way === 'leave') {
          await removePersonFromConnectors(db(), {
            organizationId: acme, userId: bob.id,
          })
        } else {
          await db().batch(deleteConnectorsOfOrganization(db(), acme) as never)
        }

        expect(await optOuts()).toEqual([])
      },
    )
  })
})
