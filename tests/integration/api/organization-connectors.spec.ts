import type {
  OrganizationConnectorHistoryPayload,
  OrganizationConnectorsPayload,
  OrganizationConnectorToolItem,
} from '#shared/types/organization-connectors.d'
import type { OrganizationRole } from '#shared/utils/organizations'
import type {
  MemoryExtractionTestDb,
} from '../../setup/helpers/memory-extraction-db'
import type { MockMcpTool } from '../../setup/helpers/mock-mcp-server'
import { and, eq } from 'drizzle-orm'
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import { ADMIN_STEP_UP_REQUIRED } from '#shared/utils/admin-step-up'
import {
  MAX_ORGANIZATION_BLOCKED_HOSTS,
  MAX_ORGANIZATION_CONNECTORS,
  MAX_ORGANIZATION_CONNECTOR_PEOPLE,
} from '#shared/utils/organization-connectors'
import {
  CONNECTOR_CONSENT_VERSION,
  CONNECTORS_PER_USER,
} from '#shared/utils/connectors-policy'
import { SPACE_HEADER } from '#shared/utils/spaces'
import * as schema from '~~/server/db/schema'
import {
  createConnector,
  saveConnectorCredentials,
  updateConnector,
} from '~~/server/utils/connectors/store'
import { createConnectorGate } from '~~/server/utils/organizations/connector-rules'
import {
  deleteConnectorsOfOrganization,
  deleteOrphanedOrganizationConnectors,
  forgetPersonInConnectors,
} from '~~/server/utils/organizations/connector-store'
import {
  assertOrganizationSignIn,
  endOrganizationConnections,
} from '~~/server/utils/organizations/connections'
import { endOrganizationAccess } from '~~/server/utils/organizations/end-work'
import {
  fakeDecrypt,
  fakeEncrypt,
} from '../../setup/helpers/connectors-oauth'
import {
  createMemoryExtractionTestDb,
  seedChat,
  seedUser,
} from '../../setup/helpers/memory-extraction-db'
import {
  createMockMcpFetch,
  createMockMcpServer,
} from '../../setup/helpers/mock-mcp-server'

const DAY_IN_MS = 24 * 60 * 60 * 1000
const NOTION_URL = 'https://mcp.notes.example.com/mcp'
const TRACKER_URL = 'https://mcp.tracker.example.com/mcp'
const HASH = 'a'.repeat(64)
const OTHER_HASH = 'b'.repeat(64)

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
  rule: () => {
    return import('~~/server/api/v1/organizations/[slug]/connectors/rule.put')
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
  unblock: () => {
    return import(
      '~~/server/api/v1/organizations/[slug]/connectors/blocked-hosts/[id]/index.delete'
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
  people: () => {
    return import(
      '~~/server/api/v1/organizations/[slug]/connectors/[id]/people/index.get'
    )
  },
  addPerson: () => {
    return import(
      '~~/server/api/v1/organizations/[slug]/connectors/[id]/people/index.post'
    )
  },
  removePerson: () => {
    return import(
      '~~/server/api/v1/organizations/[slug]/connectors/[id]/people/[personId]/index.delete'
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
  choice: () => {
    return import('~~/server/api/v1/chats/[slug]/connectors/index.get')
  },
  saveChoice: () => {
    return import('~~/server/api/v1/chats/[slug]/connectors/index.put')
  },
  startSignIn: () => import('~~/server/api/v1/connectors/oauth/start.post'),
  memberConnectors: () => import('~~/server/api/v1/connectors/index.get'),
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

describe('organization connectors', () => {
  let testDb: MemoryExtractionTestDb
  let kvValues: Map<string, string>
  let viewer: Person | null
  let alice: Person
  let adam: Person
  let bob: Person
  let eve: Person
  let acme: number
  let other: number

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
        log: { set: vi.fn() },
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

  async function list() {
    const { payload } = await request<OrganizationConnectorsPayload>(
      alice,
      'list',
    )

    return payload
  }

  /** Adds a connector as the owner and returns its id. */
  async function add(url: string, slug = 'acme'): Promise<string> {
    const owner = slug === 'acme' ? alice : eve

    expect((await request(owner, 'add', {
      params: { slug },
      body: { url, title: new URL(url).host },
    })).status).toBe(200)

    const { payload } = await request<OrganizationConnectorsPayload>(
      owner,
      'list',
      { params: { slug } },
    )

    return payload.connectors.find((connector) => {
      return connector.host === new URL(url).host
    })!.id
  }

  function change(id: string, body: unknown, person = alice) {
    return request(person, 'change', { params: { id }, body })
  }

  function saveTool(
    id: string,
    rule: string,
    { name = 'list_pages', definitionHash = HASH } = {},
  ) {
    return request(alice, 'saveTools', {
      params: { id },
      body: { tools: [{ name, definitionHash, rule }] },
    })
  }

  async function connect(person: Person, url: string): Promise<string> {
    const connector = await createConnector(db(), {
      userId: person.id,
      title: new URL(url).host,
      url,
      slugBase: `c${Math.random().toString(36).slice(2, 8)}`,
      createdVia: 'app',
    })

    return connector.id
  }

  /** Signs a member in to a connector on the list. */
  async function signIn(
    person: Person,
    id: string,
    url = NOTION_URL,
    organizationId = acme,
  ): Promise<string> {
    const connector = await createConnector(db(), {
      userId: person.id,
      organization: { organizationId, organizationConnectorId: Number(id) },
      title: new URL(url).host,
      url,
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

  async function connectReady(person: Person, url: string) {
    const id = await connect(person, url)

    await updateConnector(db(), person.id, id, {
      status: 'ready', enabled: true, toolMode: 'manual',
    })

    return id
  }

  function gateOf(
    person: Person,
    connectorIds: string[],
    organizationId = acme,
  ) {
    return createConnectorGate(db(), {
      organizationId,
      userId: person.id,
      connectorIds,
      logger: { set: vi.fn() },
    })
  }

  async function refusalOf(person: Person, connectorId: string, space = acme) {
    const gate = await gateOf(person, [connectorId], space)

    return gate.refusals.get(connectorId) ?? null
  }

  function callOf(connectorId: string, overrides = {}) {
    return {
      connectorId,
      toolName: 'list_pages',
      definitionHash: HASH,
      isApproved: false,
      ...overrides,
    }
  }

  async function history() {
    const { payload } = await request<OrganizationConnectorHistoryPayload>(
      alice,
      'history',
    )

    return payload.events
  }

  beforeEach(async () => {
    vi.stubEnv('CI', '')
    testDb = createMemoryExtractionTestDb()
    kvValues = new Map()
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
    other = await createOrganization('other', [
      [eve, 'owner'], [bob, 'member'],
    ])
  })

  afterEach(() => {
    testDb.close()
    vi.unstubAllEnvs()
    vi.unstubAllGlobals()
  })

  describe('who can change it', () => {
    it('starts with an empty list and only listed connectors', async () => {
      expect(await list()).toEqual({
        rule: 'listed',
        areConnectorsOff: false,
        connectors: [],
        blockedHosts: [],
        areRequestsOn: true,
        requests: [],
      })
    })

    it('lets an owner and an admin change it, and writes who', async () => {
      const id = await add(NOTION_URL)

      await change(id, { isEnabled: false }, adam)
      await request(adam, 'rule', { body: { rule: 'open' } })

      expect(await list()).toMatchObject({
        rule: 'open',
        connectors: [{
          id,
          host: 'mcp.notes.example.com',
          isEnabled: false,
          access: 'everyone',
          tools: { allow: 0, ask: 0, off: 0 },
        }],
      })
      expect(await history()).toMatchObject([
        { action: 'rule-open', actorName: 'adam', subject: null },
        {
          action: 'connector-off',
          actorName: 'adam',
          subject: 'mcp.notes.example.com',
        },
        { action: 'connector-added', actorName: 'alice' },
      ])
    })

    it.each([
      ['list', undefined],
      ['history', undefined],
      ['add', { url: NOTION_URL }],
      ['rule', { rule: 'open' }],
      ['block', { address: 'example.com' }],
      ['unblock', undefined],
      ['change', { isEnabled: false }],
      ['delete', undefined],
      ['people', undefined],
      ['addPerson', { email: 'bob@example.test' }],
      ['removePerson', undefined],
      ['loadTools', {}],
      ['saveTools', {
        tools: [{ name: 'x', definitionHash: HASH, rule: 'allow' }],
      }],
    ] as const)('refuses %s to a member, a stranger and a visitor', async (
      route,
      body,
    ) => {
      const id = await add(NOTION_URL)
      const params = { id, personId: '1' }

      for (const [person, status] of [
        [bob, 403], [eve, 404], [null, 401],
      ] as const) {
        expect((await request(person, route, { params, body })).status)
          .toBe(status)
      }

      expect(await history()).toHaveLength(1)
    })

    it('asks for a fresh authenticator code for every change', async () => {
      const id = await add(NOTION_URL)
      const olga = await createPerson('olga', false)

      await db().insert(schema.organizationMembers).values({
        organizationId: acme, userId: olga.id, role: 'admin',
      })

      for (const [route, body] of [
        ['add', { url: TRACKER_URL }],
        ['rule', { rule: 'open' }],
        ['block', { address: 'example.com' }],
        ['unblock', undefined],
        ['change', { isEnabled: false }],
        ['delete', undefined],
        ['addPerson', { email: 'bob@example.test' }],
        ['removePerson', undefined],
        ['saveTools', {
          tools: [{ name: 'x', definitionHash: HASH, rule: 'allow' }],
        }],
      ] as const) {
        const { status, payload } = await request(olga, route, {
          params: { id, personId: '1' }, body,
        })

        expect(status).toBe(403)
        expect(JSON.stringify([payload.code, payload.data, payload.why]))
          .toContain(ADMIN_STEP_UP_REQUIRED)
      }

      expect(await history()).toHaveLength(1)
    })

    it('never touches the connector of another organization', async () => {
      const id = await add(NOTION_URL, 'other')

      for (const [route, body] of [
        ['change', { isEnabled: false }],
        ['delete', undefined],
        ['people', undefined],
        ['addPerson', { email: 'bob@example.test' }],
        ['removePerson', undefined],
        ['loadTools', {}],
        ['saveTools', {
          tools: [{ name: 'x', definitionHash: HASH, rule: 'allow' }],
        }],
      ] as const) {
        expect((await request(alice, route, {
          params: { id, personId: '1' }, body,
        })).status).toBe(404)
      }

      expect((await request(eve, 'list', {
        params: { slug: 'other' },
      })).payload.connectors).toMatchObject([{ id, isEnabled: true }])
      expect(await history()).toEqual([])
    })
  })

  describe('the list', () => {
    it('never shows or stores the whole address in plain text', async () => {
      await add('https://mcp.notes.example.com/mcp?token=private-part')

      const [row] = await db().select().from(schema.organizationConnectors)

      expect(JSON.stringify(await list())).not.toContain('private-part')
      expect(JSON.stringify(await history())).not.toContain('private-part')
      expect(JSON.stringify({ ...row, urlEncrypted: '' }))
        .not.toContain('private-part')
    })

    it('refuses the same address twice, also written differently', async () => {
      await add(NOTION_URL)

      expect((await request(alice, 'add', {
        body: { url: 'https://MCP.notes.example.com:443/mcp' },
      })).status).toBe(409)
      expect((await list()).connectors).toHaveLength(1)
      expect(await history()).toHaveLength(1)
    })

    it('has a limit', async () => {
      await db().batch(Array.from(
        { length: MAX_ORGANIZATION_CONNECTORS },
        (_value, index) => db().insert(schema.organizationConnectors).values({
          organizationId: acme,
          title: `Connector ${index}`,
          host: `c${index}.example.com`,
          urlEncrypted: 'x',
          addressHash: `hash-${index}`,
          enabled: true,
          access: 'everyone',
        }),
      ) as any)

      expect((await request(alice, 'add', { body: { url: NOTION_URL } }))
        .status).toBe(409)
      expect(await history()).toEqual([])
    })

    it.each([
      { url: 'http://mcp.example.com/mcp' },
      { url: 'https://localhost/mcp' },
      { url: 'https://10.0.0.1/mcp' },
      { presetId: 'nope' },
      {},
    ])('refuses the address %j', async (body) => {
      const { status } = await request(alice, 'add', { body })

      expect(status).toBeGreaterThanOrEqual(400)
      expect(status).toBeLessThan(500)
      expect((await list()).connectors).toEqual([])
    })

    it('writes no record for a change to the same state', async () => {
      const id = await add(NOTION_URL)

      await change(id, { isEnabled: true })
      await change(id, { access: 'everyone' })
      await request(alice, 'rule', { body: { rule: 'listed' } })

      expect(await history()).toHaveLength(1)
    })

    it('deletes a connector with its rules and people', async () => {
      const id = await add(NOTION_URL)

      await saveTool(id, 'allow')
      await request(alice, 'addPerson', {
        params: { id }, body: { email: 'bob@example.test' },
      })
      await request(alice, 'delete', { params: { id } })

      expect((await list()).connectors).toEqual([])
      expect(await db().select().from(schema.organizationConnectorTools))
        .toEqual([])
      expect(await db().select().from(schema.organizationConnectorPeople))
        .toEqual([])
      expect((await history())[0]).toMatchObject({
        action: 'connector-deleted', subject: 'mcp.notes.example.com',
      })
    })
  })

  describe('which connectors work', () => {
    it('refuses a personal connection, also to a listed address', async () => {
      const connector = await connect(bob, NOTION_URL)

      expect(await refusalOf(bob, connector)).toBe('not-listed')

      await add(NOTION_URL)

      expect(await refusalOf(bob, connector)).toBe('own-sign-in')

      await request(alice, 'rule', { body: { rule: 'open' } })

      expect(await refusalOf(bob, connector)).toBe('own-sign-in')
    })

    it('allows the sign-in for this organization, only here', async () => {
      const id = await add(NOTION_URL)
      const ofOther = await add(NOTION_URL, 'other')
      const connector = await signIn(bob, id)

      expect(await refusalOf(bob, connector)).toBeNull()
      expect(await refusalOf(bob, connector, other)).toBe('not-listed')

      const elsewhere = await signIn(bob, ofOther, NOTION_URL, other)

      expect(await refusalOf(bob, elsewhere, other)).toBeNull()
      expect(await refusalOf(bob, elsewhere)).toBe('not-listed')
    })

    it('refuses a sign-in whose entry on the list is another one', async () => {
      const id = await add(NOTION_URL)
      const connector = await signIn(bob, id, TRACKER_URL)

      await request(alice, 'rule', { body: { rule: 'open' } })

      expect(await refusalOf(bob, connector)).toBe('not-listed')
    })

    it('matches the exact address, never only the host', async () => {
      const connector = await connect(
        bob,
        'https://mcp.notes.example.com/other',
      )

      expect(await refusalOf(bob, connector)).toBe('not-listed')

      await add(NOTION_URL)

      expect(await refusalOf(bob, connector)).toBe('other-address')

      await request(alice, 'rule', { body: { rule: 'open' } })

      expect(await refusalOf(bob, connector)).toBe('other-address')
    })

    it('allows the rest in an open organization, except blocked hosts', async (
    ) => {
      const notes = await connect(bob, NOTION_URL)
      const tracker = await connect(bob, TRACKER_URL)

      await request(alice, 'rule', { body: { rule: 'open' } })
      await request(alice, 'block', { body: { address: NOTION_URL } })

      expect(await refusalOf(bob, notes)).toBe('blocked')
      expect(await refusalOf(bob, tracker)).toBeNull()
    })

    it('blocks everything under a host, also on the list', async () => {
      const id = await add(NOTION_URL)
      const connector = await signIn(bob, id)
      const sibling = await connect(bob, 'https://notes-example.com/mcp')

      await request(alice, 'rule', { body: { rule: 'open' } })
      await request(alice, 'block', { body: { address: 'example.com' } })

      expect((await request(bob, 'memberConnectors', { space: acme }))
        .payload.organization.listed).toEqual([])
      expect(await refusalOf(bob, connector)).toBe('not-listed')
      expect(await refusalOf(bob, sibling)).toBeNull()
      expect((await list()).connectors).toMatchObject([{ isBlocked: true }])

      const [blocked] = (await list()).blockedHosts

      await request(alice, 'unblock', { params: { id: blocked!.id } })

      expect(await refusalOf(bob, await signIn(bob, id))).toBeNull()
    })

    it('refuses to list a blocked address', async () => {
      await request(alice, 'block', { body: { address: 'example.com' } })

      expect((await request(alice, 'add', { body: { url: NOTION_URL } }))
        .status).toBe(409)
    })

    it('has a limit of blocked hosts and refuses nonsense', async () => {
      expect((await request(alice, 'block', { body: { address: 'nope' } }))
        .status).toBe(400)

      await db().batch(Array.from(
        { length: MAX_ORGANIZATION_BLOCKED_HOSTS },
        (_value, index) => {
          return db().insert(schema.organizationBlockedHosts)
            .values({ organizationId: acme, host: `b${index}.example.com` })
        },
      ) as any)

      expect((await request(alice, 'block', {
        body: { address: 'one-more.example.com' },
      })).status).toBe(409)
    })

    it('refuses a connector that is off, for everyone', async () => {
      const id = await add(NOTION_URL)
      const ofBob = await signIn(bob, id)
      const ofAlice = await signIn(alice, id)

      await change(id, { isEnabled: false })

      expect(await refusalOf(bob, ofBob)).toBe('off')
      expect(await refusalOf(alice, ofAlice)).toBe('off')

      await request(alice, 'rule', { body: { rule: 'open' } })

      expect(await refusalOf(bob, ofBob)).toBe('off')
    })

    it('closes when the organization is suspended, turned connectors off or '
      + 'the person left', async () => {
      const connector = await signIn(bob, await add(NOTION_URL))
      const ofEve = await connect(eve, NOTION_URL)

      expect(await refusalOf(eve, ofEve)).toBe('closed')
      expect(await list()).toMatchObject({ areConnectorsOff: false })

      await db().update(schema.organizations)
        .set({ featureRules: { connectors: 'off' } })
        .where(eq(schema.organizations.id, acme))
      expect(await refusalOf(bob, connector)).toBe('closed')
      expect(await list()).toMatchObject({ areConnectorsOff: true })

      await db().update(schema.organizations)
        .set({ featureRules: null, suspendedAt: new Date() })
        .where(eq(schema.organizations.id, acme))
      expect(await refusalOf(bob, connector)).toBe('not-listed')

      await db().update(schema.organizations)
        .set({ suspendedAt: null })
        .where(eq(schema.organizations.id, acme))
      expect(await refusalOf(bob, connector)).toBeNull()

      await db().delete(schema.organizationMembers)
        .where(eq(schema.organizationMembers.userId, bob.id))
      expect(await refusalOf(bob, connector)).toBe('not-listed')
    })

    it('never judges a connector of somebody else as allowed', async () => {
      const ofAlice = await signIn(alice, await add(NOTION_URL))

      expect(await refusalOf(bob, ofAlice)).toBe('not-listed')

      const gate = await gateOf(bob, [])

      expect(await gate.checkCall(callOf(ofAlice))).toBe('refuse')
    })
  })

  describe('who can use a connector', () => {
    it('is only the chosen people, also for an owner', async () => {
      const id = await add(NOTION_URL)
      const ofBob = await signIn(bob, id)
      const ofAlice = await signIn(alice, id)

      await change(id, { access: 'chosen' })

      expect(await refusalOf(bob, ofBob)).toBe('person')
      expect(await refusalOf(alice, ofAlice)).toBe('person')

      expect((await request(alice, 'addPerson', {
        params: { id }, body: { email: ' BOB@example.test ' },
      })).status).toBe(200)

      expect(await refusalOf(bob, ofBob)).toBeNull()
      expect(await refusalOf(alice, ofAlice)).toBe('person')

      const { people } = (await request(alice, 'people', { params: { id } }))
        .payload

      expect(people).toMatchObject([
        { name: 'bob', email: 'bob@example.test' },
      ])
      expect((await list()).connectors).toMatchObject([{ people: 1 }])

      await request(alice, 'removePerson', {
        params: { id, personId: people[0].id },
      })

      expect(await refusalOf(bob, ofBob)).toBe('person')
      expect((await history()).slice(0, 2)).toMatchObject([
        { action: 'person-removed', memberName: 'bob' },
        { action: 'person-added', memberName: 'bob' },
      ])
    })

    it('takes only members, once, up to a limit', async () => {
      const id = await add(NOTION_URL)
      const addPerson = (email: string) => {
        return request(alice, 'addPerson', { params: { id }, body: { email } })
      }

      expect((await addPerson('eve@example.test')).status).toBe(404)
      expect((await addPerson('bob@example.test')).status).toBe(200)
      expect((await addPerson('bob@example.test')).status).toBe(409)

      await db().batch(Array.from(
        { length: MAX_ORGANIZATION_CONNECTOR_PEOPLE - 1 },
        (_value, index) => {
          return db().insert(schema.organizationConnectorPeople).values({
            organizationId: acme,
            connectorId: Number(id),
            userId: 10_000 + index,
          })
        },
      ) as any)

      expect((await addPerson('adam@example.test')).status).toBe(409)
    })

    it('forgets the choice when the person leaves', async () => {
      const id = await add(NOTION_URL)

      await request(alice, 'addPerson', {
        params: { id }, body: { email: 'bob@example.test' },
      })
      await db().delete(schema.organizationMembers).where(and(
        eq(schema.organizationMembers.organizationId, acme),
        eq(schema.organizationMembers.userId, bob.id),
      ))
      await endOrganizationAccess(
        db(),
        { organizationId: acme, userId: bob.id },
        { set: vi.fn() },
      )

      expect(await db().select().from(schema.organizationConnectorPeople))
        .toEqual([])
    })
  })

  describe('the rules of the tools', () => {
    let id: string
    let connector: string

    beforeEach(async () => {
      id = await add(NOTION_URL)
      connector = await signIn(bob, id)
    })

    it('keeps every tool of a new connector off', async () => {
      const gate = await gateOf(bob, [connector])
      const tool = { name: 'list_pages', definitionHash: HASH }

      expect(gate.judgeTool(connector, tool)).toBe('unreviewed')
      expect(await gate.checkCall(callOf(connector, { isApproved: true })))
        .toBe('refuse')
    })

    it.each([
      ['allow', 'allow', 'allow'],
      ['ask', 'ask', 'allow'],
      ['off', 'refuse', 'refuse'],
    ])('follows "%s"', async (rule, unapproved, approved) => {
      await saveTool(id, rule)

      const gate = await gateOf(bob, [connector])

      expect(gate.judgeTool(connector, {
        name: 'list_pages', definitionHash: HASH,
      })).toBe(rule)
      expect(await gate.checkCall(callOf(connector))).toBe(unapproved)
      expect(await gate.checkCall(callOf(connector, { isApproved: true })))
        .toBe(approved)
    })

    it('turns a changed tool off until the next review', async () => {
      await saveTool(id, 'allow')

      const gate = await gateOf(bob, [connector])
      const changed = callOf(connector, {
        definitionHash: OTHER_HASH, isApproved: true,
      })

      expect(await gate.checkCall(changed)).toBe('refuse')

      await saveTool(id, 'allow', { definitionHash: OTHER_HASH })

      expect(await gate.checkCall(changed)).toBe('allow')
      expect(await gate.checkCall(callOf(connector))).toBe('refuse')
    })

    it('follows every change at the next call of the same message', async (
    ) => {
      await saveTool(id, 'allow')

      const gate = await gateOf(bob, [connector])
      const check = () => gate.checkCall(callOf(connector))

      expect(await check()).toBe('allow')

      await saveTool(id, 'ask')
      expect(await check()).toBe('ask')

      await saveTool(id, 'allow')
      await change(id, { isEnabled: false })
      expect(await check()).toBe('refuse')

      await change(id, { isEnabled: true })
      expect(await check()).toBe('allow')

      await change(id, { access: 'chosen' })
      expect(await check()).toBe('refuse')

      await change(id, { access: 'everyone' })
      expect(await check()).toBe('allow')

      await request(alice, 'block', { body: { address: 'example.com' } })
      expect(await check()).toBe('refuse')
    })

    it('refuses the next call after the connector left the list', async () => {
      await saveTool(id, 'allow')

      const gate = await gateOf(bob, [connector])

      expect(await gate.checkCall(callOf(connector))).toBe('allow')

      await request(alice, 'delete', { params: { id } })

      expect(await gate.checkCall(callOf(connector))).toBe('refuse')
    })

    it('refuses the call when the rules cannot be read', async () => {
      await saveTool(id, 'allow')

      const gate = await gateOf(bob, [connector])

      vi.spyOn(testDb.db, 'batch').mockRejectedValueOnce(new Error('D1 down'))

      expect(await gate.checkCall(callOf(connector))).toBe('refuse')
      expect(await gate.checkCall(callOf(connector))).toBe('allow')
    })

    it('sets no rule for a tool of an open organization', async () => {
      const tracker = await connect(bob, TRACKER_URL)

      await request(alice, 'rule', { body: { rule: 'open' } })

      const gate = await gateOf(bob, [tracker])

      expect(await gate.checkCall(callOf(tracker))).toBe('allow')
    })

    it('tells the admins about a tool that waits for a review', async () => {
      const gate = await gateOf(bob, [connector])

      expect((await list()).connectors).toMatchObject([{ hasNewTools: false }])

      await gate.reportUnreviewed(connector)

      expect((await list()).connectors).toMatchObject([{ hasNewTools: true }])
    })

    it.each([
      { tools: [] },
      { tools: [{ name: 'x', definitionHash: 'short', rule: 'allow' }] },
      { tools: [{ name: 'x', definitionHash: HASH, rule: 'always' }] },
      { tools: [
        { name: 'x', definitionHash: HASH, rule: 'allow' },
        { name: 'x', definitionHash: HASH, rule: 'off' },
      ] },
    ])('refuses the tools %j', async (body) => {
      expect((await request(alice, 'saveTools', { params: { id }, body }))
        .status).toBe(400)
    })
  })

  describe('the review of the tools', () => {
    it('lists the tools of a server without a sign-in, suggests a rule and '
      + 'notices a change', async () => {
      const id = await add(NOTION_URL)
      const tools = [READ_TOOL, WRITE_TOOL]
      const server = createMockMcpServer({ url: NOTION_URL, tools })

      vi.stubGlobal('fetch', createMockMcpFetch([server]))

      const load = async (): Promise<OrganizationConnectorToolItem[]> => {
        const { status, payload } = await request(alice, 'loadTools', {
          params: { id }, body: {},
        })

        expect(status).toBe(200)

        return payload.tools
      }
      const [read, write] = await load()

      expect(read).toMatchObject({
        name: 'list_pages',
        change: 'new',
        rule: 'off',
        suggestedRule: 'allow',
        isReadOnly: true,
      })
      expect(write).toMatchObject({
        name: 'create_page', change: 'new', suggestedRule: 'ask',
      })

      await saveTool(id, 'ask', read)
      await saveTool(id, 'off', write)

      expect(await load()).toMatchObject([
        { change: 'none', rule: 'ask' },
        { change: 'none', rule: 'off' },
      ])

      const changedServer = createMockMcpServer({
        url: NOTION_URL,
        tools: [{ ...READ_TOOL, description: 'List and share.' }, WRITE_TOOL],
      })

      vi.stubGlobal('fetch', createMockMcpFetch([changedServer]))

      expect(await load()).toMatchObject([
        { change: 'changed', rule: 'off', suggestedRule: 'ask' },
        { change: 'none', rule: 'off' },
      ])
    })

    it('takes the badge away with the save that leaves nothing to review',
      async () => {
        const id = await add(NOTION_URL)
        const connector = await signIn(bob, id)
        const badge = async () => (await list()).connectors[0]!.hasNewTools

        vi.stubGlobal('fetch', createMockMcpFetch([createMockMcpServer({
          url: NOTION_URL, tools: [READ_TOOL, WRITE_TOOL],
        })]))
        await (await gateOf(bob, [connector])).reportUnreviewed(connector)

        const { payload } = await request(alice, 'loadTools', {
          params: { id }, body: {},
        })
        const [read, write] = payload.tools

        expect(await badge()).toBe(true)

        await saveTool(id, 'allow', read)
        expect(await badge()).toBe(true)

        await saveTool(id, 'off', write)
        expect(await badge()).toBe(false)
      })

    it('saves the rules and keeps the badge when the server does not answer',
      async () => {
        const id = await add(NOTION_URL)
        const connector = await signIn(bob, id)

        vi.stubGlobal('fetch', async () => new Response('', { status: 500 }))
        await (await gateOf(bob, [connector])).reportUnreviewed(connector)

        expect((await saveTool(id, 'ask')).status).toBe(200)
        expect((await list()).connectors).toMatchObject([
          { hasNewTools: true, tools: { ask: 1 } },
        ])
      })

    it('says that a server which needs a sign-in must be connected', async (
    ) => {
      const id = await add(NOTION_URL)

      vi.stubGlobal('fetch', async () => new Response('', { status: 401 }))

      expect(await request(alice, 'loadTools', { params: { id }, body: {} }))
        .toMatchObject({
          status: 409,
          payload: { code: 'ORGANIZATION_CONNECTOR_NOT_CONNECTED' },
        })
    })
  })

  describe('the choice of a chat', () => {
    it('keeps a refused connector and does not count it for the limit',
      async () => {
        const urls = Array.from({ length: 6 }, (_, index) => {
          return `https://mcp.tool${index}.example.com/mcp`
        })
        const refused = await connectReady(bob, NOTION_URL)
        const allowed: string[] = []

        for (const url of urls) {
          allowed.push(await signIn(bob, await add(url), url))
        }

        const chat = await seedChat(db(), bob.id)

        await db().update(schema.chats)
          .set({ organizationId: acme })
          .where(eq(schema.chats.id, chat.id))

        const params = { slug: chat.slug }
        const connectorIds = [refused, ...allowed.slice(0, 5)]
        const saved = await request(bob, 'saveChoice', {
          params, body: { connectorIds, offConnectorIds: [] },
        })

        expect(saved).toMatchObject({ status: 200 })
        expect(saved.payload.connectorIds.toSorted())
          .toEqual(connectorIds.toSorted())
        expect((await request(bob, 'choice', { params })).payload)
          .toEqual(saved.payload)
        expect((await request(bob, 'saveChoice', {
          params, body: { connectorIds: allowed },
        })).status).toBe(409)
      })
  })

  describe('what a member sees', () => {
    it('gets the rule, the list and the reasons in the organization only',
      async () => {
        const tracker = await connect(bob, TRACKER_URL)
        const id = await add(NOTION_URL)
        const notes = await signIn(bob, id)

        expect((await request(bob, 'memberConnectors')).payload.organization)
          .toBeNull()
        expect((await request(bob, 'memberConnectors')).payload.connectors)
          .toMatchObject([{ id: tracker, organizationConnectorId: null }])

        const { payload } = await request(bob, 'memberConnectors', {
          space: acme,
        })

        expect(payload.organization).toEqual({
          organizationName: 'Acme',
          rule: 'listed',
          listed: [{
            id,
            title: 'mcp.notes.example.com',
            host: 'mcp.notes.example.com',
            presetId: null,
            connectionId: notes,
            isShared: false,
          }],
          refusals: { [tracker]: 'not-listed' },
          canAsk: true,
          requests: [],
        })
        expect(payload.connectors.map((item: { id: string }) => item.id))
          .toEqual(expect.arrayContaining([notes, tracker]))

        await change(id, { access: 'chosen' })

        expect((await request(bob, 'memberConnectors', { space: acme }))
          .payload.organization).toMatchObject({
          listed: [], refusals: { [notes]: 'person' },
        })
      })

    it('gets nothing about an organization of others', async () => {
      expect((await request(eve, 'memberConnectors', { space: acme })).status)
        .toBe(404)
    })
  })

  describe('the sign-in of a member', () => {
    let id: string

    beforeEach(async () => {
      id = await add(NOTION_URL)
    })

    function draft(person: Person, body: unknown, space?: number) {
      return request(person, 'startSignIn', {
        body: {
          ...body as object,
          consent: {
            accepted: true,
            version: CONNECTOR_CONSENT_VERSION,
            issuerHost: null,
          },
        },
        space,
      })
    }

    it('needs no address and never answers with it', async () => {
      const secretUrl = `${TRACKER_URL}?token=private-part`
      const secret = await add(secretUrl)
      const fetch = vi.fn(async () => new Response('', { status: 401 }))

      vi.stubGlobal('fetch', fetch)

      const { payload } = await draft(
        bob,
        { organizationConnectorId: secret },
        acme,
      )

      expect(String((fetch.mock.calls as unknown[][])[0]?.[0]))
        .toContain('mcp.tracker.example.com')
      expect(JSON.stringify([payload, payload.data, payload.why]))
        .not.toContain('private-part')
      expect(JSON.stringify((await request(bob, 'memberConnectors', {
        space: acme,
      })).payload)).not.toContain('private-part')
    })

    it('is refused outside the organization, to a stranger, for an unknown '
      + 'connector and twice', async () => {
      const fetch = vi.fn(async () => new Response('', { status: 401 }))
      const ofOther = await add(TRACKER_URL, 'other')

      vi.stubGlobal('fetch', fetch)
      await signIn(bob, id)

      for (const [person, organizationConnectorId, space] of [
        [bob, id, undefined],
        [bob, id, other],
        [bob, ofOther, acme],
        [bob, '999', acme],
        [bob, id, acme],
        [eve, id, acme],
        [eve, id, other],
      ] as const) {
        const { status } = await draft(
          person,
          { organizationConnectorId },
          space,
        )

        expect(status).toBeGreaterThanOrEqual(400)
        expect(status).toBeLessThan(500)
      }

      expect(fetch).not.toHaveBeenCalled()
      expect(await db().select().from(schema.connectors)).toHaveLength(1)
    })

    it('is refused to a member while the connector is off or for others, and '
      + 'an admin may still sign in to review the tools', async () => {
      const ownerOf = (person: Person) => assertOrganizationSignIn(
        db(),
        person.id,
        { organizationId: acme, organizationConnectorId: Number(id) },
      )

      await expect(ownerOf(bob)).resolves.toEqual({ hasApp: false })

      for (const body of [{ isEnabled: false }, { access: 'chosen' }]) {
        await change(id, { isEnabled: true })
        await change(id, body)
        await expect(ownerOf(bob)).rejects.toThrow()
        await expect(ownerOf(adam)).resolves.toEqual({ hasApp: false })
      }

      await request(alice, 'block', { body: { address: 'example.com' } })
      await expect(ownerOf(adam)).rejects.toThrow()
    })

    it('leaves no row when the person left while the service answered',
      async () => {
        await db().delete(schema.organizationMembers).where(and(
          eq(schema.organizationMembers.organizationId, acme),
          eq(schema.organizationMembers.userId, bob.id),
        ))

        await expect(signIn(bob, id)).rejects.toThrow()
        expect(await db().select().from(schema.connectors)).toEqual([])
      })

    it('is one for a person and never one of the 20 personal ones',
      async () => {
        for (let index = 0; index < CONNECTORS_PER_USER; index++) {
          await connect(bob, `https://mcp.own${index}.example.com/mcp`)
        }

        await signIn(bob, id)
        await expect(signIn(bob, id)).rejects.toThrow()
        await signIn(alice, id)

        expect((await list()).connectors).toMatchObject([
          { connectedMembers: 2, recentCalls: 0 },
        ])
      })

    it('counts the calls of 30 days for the admins, never who or what',
      async () => {
        const connector = await signIn(bob, id)
        const row = {
          userId: bob.id,
          connectorId: connector,
          connectorHost: 'mcp.notes.example.com',
          organizationConnectorId: Number(id),
          toolName: 'list_pages',
          argsHmac: 'secret-arguments',
          resultBytes: 1,
          outcome: 'ok' as const,
          approval: 'not-applicable' as const,
          path: 'worker' as const,
          durationMs: 1,
        }

        for (const values of [
          row,
          { ...row, outcome: 'error' as const },
          { ...row, outcome: 'denied' as const },
          { ...row, organizationConnectorId: null },
          { ...row, createdAt: new Date(Date.now() - 31 * DAY_IN_MS) },
        ]) {
          await db().insert(schema.connectorToolCalls).values(values as any)
        }

        const payload = await list()

        expect(payload.connectors).toMatchObject([
          { connectedMembers: 1, recentCalls: 2 },
        ])
        expect(JSON.stringify(payload)).not.toContain('secret-arguments')
        expect(JSON.stringify(payload)).not.toContain('bob')
      })
  })

  describe('the end of a sign-in', () => {
    const REVOKE_URL = 'https://auth.notes.example.com/revoke'
    let id: string
    let ofBob: string
    let ofAlice: string
    let revoked: string[]

    async function signInWithToken(person: Person, token: string) {
      const connector = await signIn(person, id)

      await saveConnectorCredentials(db(), {
        userId: person.id,
        connectorId: connector,
        issuer: 'https://auth.notes.example.com',
        clientRegistration: {
          clientId: 'client',
          registrationKind: 'cimd',
          tokenEndpoint: 'https://auth.notes.example.com/token',
          revocationEndpoint: REVOKE_URL,
        },
        accessToken: token,
      })

      return connector
    }

    async function connections() {
      const rows = await db().select().from(schema.connectors)

      return rows.map(({ userId }) => userId).toSorted()
    }

    beforeEach(async () => {
      revoked = []
      vi.stubGlobal('fetch', async (input: unknown, init?: RequestInit) => {
        const sent = input instanceof Request ? input : null
        const url = sent?.url ?? String(input)

        if (url === REVOKE_URL) {
          revoked.push(sent ? await sent.text() : String(init?.body))
        }

        return new Response('', { status: 200 })
      })
      id = await add(NOTION_URL)
      await saveTool(id, 'allow')
      ofBob = await signInWithToken(bob, 'token-of-bob')
      ofAlice = await signInWithToken(alice, 'token-of-alice')
      await connect(bob, TRACKER_URL)
    })

    it('comes with a removed member, also in work that runs', async () => {
      const gate = await gateOf(bob, [ofBob])

      expect(await gate.checkCall(callOf(ofBob))).toBe('allow')

      await db().delete(schema.organizationMembers).where(and(
        eq(schema.organizationMembers.organizationId, acme),
        eq(schema.organizationMembers.userId, bob.id),
      ))

      expect(await gate.checkCall(callOf(ofBob, { isApproved: true })))
        .toBe('refuse')

      await endOrganizationAccess(
        db(),
        { organizationId: acme, userId: bob.id },
        { set: vi.fn() },
      )

      expect(revoked.join()).toContain('token-of-bob')
      expect(revoked.join()).not.toContain('token-of-alice')
      expect(await connections()).toEqual([alice.id, bob.id])
      expect(await db().select().from(schema.connectorCredentials))
        .toHaveLength(1)
      expect(await refusalOf(alice, ofAlice)).toBeNull()
    })

    it.each([
      ['is deleted from the list', () => {
        return request(alice, 'delete', { params: { id } })
      }],
      ['is blocked', () => {
        return request(alice, 'block', { body: { address: 'example.com' } })
      }],
    ])('comes for everybody when the connector %s', async (_name, end) => {
      const gate = await gateOf(alice, [ofAlice])

      await end()

      expect(await gate.checkCall(callOf(ofAlice))).toBe('refuse')
      expect(revoked.join()).toContain('token-of-bob')
      expect(revoked.join()).toContain('token-of-alice')
      expect(await connections()).toEqual([bob.id])
      expect(await db().select().from(schema.connectorCredentials))
        .toEqual([])
    })

    it('does not come with a suspension, which only stops the calls',
      async () => {
        const gate = await gateOf(bob, [ofBob])

        await db().update(schema.organizations)
          .set({ suspendedAt: new Date() })
          .where(eq(schema.organizations.id, acme))

        expect(await gate.checkCall(callOf(ofBob))).toBe('refuse')

        await endOrganizationConnections(
          db(),
          { isStrandedOnly: true },
          { set: vi.fn() },
        )

        expect(revoked).toEqual([])
        expect(await connections()).toEqual([alice.id, bob.id, bob.id])

        await db().update(schema.organizations)
          .set({ suspendedAt: null })
          .where(eq(schema.organizations.id, acme))

        expect(await gate.checkCall(callOf(ofBob))).toBe('allow')
      })

    it('is finished by the sweep when the organization is gone', async () => {
      await db().delete(schema.organizations)
        .where(eq(schema.organizations.id, acme))
      await deleteOrphanedOrganizationConnectors(db())
      await endOrganizationConnections(
        db(),
        { isStrandedOnly: true },
        { set: vi.fn() },
      )

      expect(revoked).toHaveLength(2)
      expect(await connections()).toEqual([bob.id])
    })

    it('deletes the tokens when the service does not answer', async () => {
      vi.stubGlobal('fetch', async () => {
        throw new Error('unreachable')
      })
      await request(alice, 'delete', { params: { id } })

      expect(await connections()).toEqual([bob.id])
      expect(await db().select().from(schema.connectorCredentials))
        .toEqual([])
    })
  })

  describe('deletion', () => {
    async function countRows() {
      const tables = [
        schema.organizationConnectors,
        schema.organizationConnectorTools,
        schema.organizationConnectorPeople,
        schema.organizationBlockedHosts,
        schema.organizationConnectorEvents,
      ]
      const rows = await Promise.all(tables.map((table) => {
        return db().select().from(table)
          .where(eq(table.organizationId, acme))
      }))

      return rows.map(({ length }) => length)
    }

    beforeEach(async () => {
      const id = await add(NOTION_URL)

      await saveTool(id, 'allow')
      await request(alice, 'addPerson', {
        params: { id }, body: { email: 'bob@example.test' },
      })
      await request(alice, 'block', { body: { address: 'blocked.example' } })
      await add(TRACKER_URL, 'other')
    })

    it('leaves nothing of a deleted organization', async () => {
      expect(await countRows()).toEqual([1, 1, 1, 1, 4])

      await db().batch(deleteConnectorsOfOrganization(db(), acme) as any)

      expect(await countRows()).toEqual([0, 0, 0, 0, 0])
      expect(await db().select().from(schema.organizationConnectors))
        .toHaveLength(1)
    })

    it('sweeps the rows of an organization that is gone', async () => {
      await deleteOrphanedOrganizationConnectors(db())
      expect(await countRows()).toEqual([1, 1, 1, 1, 4])

      await db().delete(schema.organizations)
        .where(eq(schema.organizations.id, acme))
      await deleteOrphanedOrganizationConnectors(db())

      expect(await countRows()).toEqual([0, 0, 0, 0, 0])
      expect(await db().select().from(schema.organizationConnectors))
        .toHaveLength(1)
    })

    it('keeps the history without the name of a deleted account', async () => {
      await forgetPersonInConnectors(db(), bob.id)
      await forgetPersonInConnectors(db(), adam.id)

      expect((await history()).find(({ action }) => action === 'person-added'))
        .toMatchObject({ memberName: null, actorName: 'alice' })
      expect(await db().select().from(schema.organizationConnectorPeople))
        .toEqual([])
    })
  })
})
