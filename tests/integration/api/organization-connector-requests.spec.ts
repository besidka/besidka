import type {
  MemberConnectorRequest,
  OrganizationConnectorHistoryPayload,
  OrganizationConnectorsPayload,
} from '#shared/types/organization-connectors.d'
import type { OrganizationRole } from '#shared/utils/organizations'
import type {
  MemoryExtractionTestDb,
} from '../../setup/helpers/memory-extraction-db'
import { eq } from 'drizzle-orm'
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import { ADMIN_STEP_UP_REQUIRED } from '#shared/utils/admin-step-up'
import {
  CONNECTOR_REQUEST_RETENTION_DAYS,
  MAX_OPEN_CONNECTOR_REQUESTS,
  MAX_ORGANIZATION_BLOCKED_HOSTS,
} from '#shared/utils/organization-connectors'
import { SPACE_HEADER } from '#shared/utils/spaces'
import * as schema from '~~/server/db/schema'
import { createConnector } from '~~/server/utils/connectors/store'
import {
  deleteConnectorsOfOrganization,
  forgetPersonInConnectors,
} from '~~/server/utils/organizations/connector-store'
import { endOrganizationAccess } from '~~/server/utils/organizations/end-work'
import {
  askForConnector,
  createDirectoryStateReader,
  deleteOldConnectorRequests,
} from '~~/server/utils/organizations/requested-connectors'
import {
  sendConnectorRequestEmails,
} from '~~/server/utils/organizations/requested-connectors-notify'
import {
  fakeDecrypt,
  fakeEncrypt,
} from '../../setup/helpers/connectors-oauth'
import {
  createMemoryExtractionTestDb,
  seedUser,
} from '../../setup/helpers/memory-extraction-db'

const DAY_IN_MS = 24 * 60 * 60 * 1000
const NOTES_URL = 'https://mcp.notes.example.com/teams/acme/mcp'
const LINEAR_URL = 'https://mcp.linear.app/mcp'
const TRACKER_URL = 'https://mcp.tracker.example.com/mcp'
const NOTES_HOST = 'mcp.notes.example.com'

const mocks = vi.hoisted(() => ({
  sendEmail: vi.fn(),
  push: vi.fn(),
}))

const routes = {
  list: () => {
    return import('~~/server/api/v1/organizations/[slug]/connectors/index.get')
  },
  add: () => {
    return import('~~/server/api/v1/organizations/[slug]/connectors/index.post')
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
  history: () => {
    return import(
      '~~/server/api/v1/organizations/[slug]/connectors/history.get'
    )
  },
  setRequests: () => {
    return import(
      '~~/server/api/v1/organizations/[slug]/connectors/requests/index.put'
    )
  },
  approve: () => {
    return import(
      '~~/server/api/v1/organizations/[slug]/connectors/requests/[id]/approve.post'
    )
  },
  decline: () => {
    return import(
      '~~/server/api/v1/organizations/[slug]/connectors/requests/[id]/decline.post'
    )
  },
  ask: () => import('~~/server/api/v1/connectors/requests/index.post'),
  takeBack: () => {
    return import('~~/server/api/v1/connectors/requests/[id]/index.delete')
  },
  mine: () => import('~~/server/api/v1/connectors/index.get'),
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
  resolveRequestOrigin: () => 'https://besidka.com',
}))

vi.mock('~~/server/utils/research/runtime', () => ({
  readResearchRuntime: (event: { waitUntil: unknown }) => {
    return { vapid: { publicKey: 'key' }, waitUntil: event.waitUntil }
  },
}))

vi.mock('~~/server/utils/push', () => ({
  isPushConfigured: () => true,
  sendPushNotificationToUser: mocks.push,
}))

describe('requests for organization connectors', () => {
  let testDb: MemoryExtractionTestDb
  let kvValues: Map<string, string>
  let viewer: Person | null
  let pushes: Promise<unknown>[]
  let alice: Person
  let adam: Person
  let bob: Person
  let carol: Person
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
      waitUntil: (work: Promise<unknown>) => pushes.push(work),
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

  function ask(
    person: Person,
    url = NOTES_URL,
    reason = 'I plan my work there',
    space = acme,
  ) {
    return request(person, 'ask', {
      space,
      body: { url, title: new URL(url).host, reason },
    })
  }

  async function mine(
    person: Person,
    space = acme,
  ): Promise<{ canAsk: boolean, requests: MemberConnectorRequest[] }> {
    const { payload } = await request(person, 'mine', { space })

    return payload.organization
  }

  async function page(person = alice) {
    return (await request<OrganizationConnectorsPayload>(person, 'list'))
      .payload
  }

  /** Bob asks, and the id is the one that an admin answers. */
  async function askAsBob(url = NOTES_URL): Promise<string> {
    expect((await ask(bob, url)).status).toBe(200)

    return (await page()).requests
      .find(({ host }) => host === new URL(url).host)!.id
  }

  function answer(
    person: Person | null,
    route: 'approve' | 'decline',
    id: string,
    body: unknown = {},
    slug = 'acme',
  ) {
    return request(person, route, { params: { slug, id }, body })
  }

  function rows() {
    return db().select().from(schema.organizationConnectorRequests)
  }

  async function pushedTo() {
    await Promise.all(pushes)

    return mocks.push.mock.calls.map(([, userId]) => userId)
  }

  beforeEach(async () => {
    vi.stubEnv('CI', '')
    mocks.push.mockReset().mockResolvedValue(undefined)
    mocks.sendEmail.mockReset().mockResolvedValue(undefined)
    pushes = []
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
    vi.stubGlobal('sendTemplateEmail', mocks.sendEmail)

    alice = await createPerson('alice')
    adam = await createPerson('adam')
    bob = await createPerson('bob')
    carol = await createPerson('carol')
    eve = await createPerson('eve')
    acme = await createOrganization('acme', [
      [alice, 'owner'], [adam, 'admin'], [bob, 'member'], [carol, 'member'],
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

  describe('the whole path', () => {
    it('goes from two members through one admin to the list', async () => {
      await ask(bob, NOTES_URL, 'I plan my work there')
      await ask(carol, NOTES_URL, 'My team keeps its notes there')

      const { requests } = await page(adam)

      expect(requests).toEqual([{
        id: expect.any(String),
        title: NOTES_HOST,
        host: NOTES_HOST,
        address: NOTES_URL,
        presetId: null,
        isFromDirectory: false,
        people: [
          {
            id: String(bob.id),
            name: 'bob',
            email: 'bob@example.test',
            reason: 'I plan my work there',
            requestedAt: expect.any(String),
          },
          {
            id: String(carol.id),
            name: 'carol',
            email: 'carol@example.test',
            reason: 'My team keeps its notes there',
            requestedAt: expect.any(String),
          },
        ],
      }])

      expect((await answer(adam, 'approve', requests[0]!.id, {
        title: 'Notes of Acme',
      })).status).toBe(200)

      const after = await page(adam)

      expect(after.requests).toEqual([])
      expect(after.connectors).toMatchObject([
        { title: 'Notes of Acme', host: NOTES_HOST },
      ])

      for (const person of [bob, carol]) {
        const { payload } = await request(person, 'mine', { space: acme })

        expect(payload.organization.requests)
          .toMatchObject([{ status: 'approved', answerNote: null }])
        expect(payload.organization.listed)
          .toMatchObject([{ title: 'Notes of Acme' }])
      }
    })

    it('shows the address to owners and admins only', async () => {
      const id = await askAsBob()
      const texts = [
        JSON.stringify(await mine(bob)),
        JSON.stringify(await answer(alice, 'approve', id)),
        JSON.stringify(await page()),
        JSON.stringify(await mine(bob)),
      ]

      expect(texts.join()).not.toContain('teams/acme')
      expect(fakeDecrypt((await rows())[0]!.urlEncrypted)).toBe(NOTES_URL)
    })

    it('hides an approved request once the person has signed in', async () => {
      await answer(alice, 'approve', await askAsBob())

      const [connector] = (await page()).connectors

      await createConnector(db(), {
        userId: bob.id,
        organization: {
          organizationId: acme,
          organizationConnectorId: Number(connector!.id),
        },
        title: 'Notes',
        url: NOTES_URL,
        slugBase: 'notes',
        createdVia: 'app',
      })

      expect((await mine(bob)).requests).toEqual([])
    })

    it('closes the request when the same address is added by hand',
      async () => {
        await ask(bob)
        await ask(carol)

        expect((await request(alice, 'add', {
          body: { url: NOTES_URL, title: 'Notes' },
        })).status).toBe(200)

        expect((await page()).requests).toEqual([])
        expect((await mine(carol)).requests)
          .toMatchObject([{ status: 'approved' }])
      })
  })

  describe('what a member can reach', () => {
    it('shows a member only their own requests', async () => {
      await ask(bob, NOTES_URL, 'Reason of Bob')

      const ofCarol = await request(carol, 'mine', { space: acme })

      expect(ofCarol.payload.organization)
        .toMatchObject({ canAsk: true, requests: [] })
      expect(JSON.stringify(ofCarol.payload)).not.toContain('Reason of Bob')
      expect((await mine(bob, other)).requests).toEqual([])
      expect((await mine(bob)).requests).toHaveLength(1)
    })

    it('keeps the list and every answer away from members and outsiders',
      async () => {
        const id = await askAsBob()

        for (const person of [bob, carol, eve]) {
          expect((await request(person, 'list')).status).not.toBe(200)
          expect((await answer(person, 'approve', id)).status).not.toBe(200)
          expect((await answer(person, 'decline', id)).status).not.toBe(200)
          expect((await request(person, 'setRequests', {
            body: { areRequestsOn: false },
          })).status).not.toBe(200)
        }

        expect((await answer(null, 'approve', id)).status).toBe(401)
        expect(await rows()).toMatchObject([{ status: 'pending' }])
        expect((await page()).areRequestsOn).toBe(true)
      })

    it('does not let another organization answer', async () => {
      const id = await askAsBob()

      expect((await answer(eve, 'approve', id, {}, 'other')).status).toBe(404)
      expect((await answer(eve, 'decline', id, {}, 'other')).status).toBe(404)
      expect(await rows()).toMatchObject([{ status: 'pending' }])
    })

    it('takes back only an open request of one\'s own', async () => {
      const id = await askAsBob()
      const takeBack = (person: Person, space = acme) => {
        return request(person, 'takeBack', { params: { id }, space })
      }

      expect((await takeBack(carol)).status).toBe(404)
      expect((await takeBack(alice)).status).toBe(404)
      expect((await takeBack(bob, other)).status).toBe(404)
      expect(await rows()).toHaveLength(1)
      expect((await takeBack(bob)).status).toBe(200)
      expect(await rows()).toHaveLength(0)
      expect((await takeBack(bob)).status).toBe(404)
    })

    it('keeps an answered request that a member tries to take back',
      async () => {
        const id = await askAsBob()

        await answer(alice, 'decline', id)

        expect((await request(bob, 'takeBack', {
          params: { id }, space: acme,
        })).status).toBe(404)
        expect(await rows()).toHaveLength(1)
      })

    it('asks an admin for a fresh code before an answer', async () => {
      const id = await askAsBob()

      await db().update(schema.sessions)
        .set({ steppedUpAt: null })
        .where(eq(schema.sessions.userId, adam.id))

      const { status, payload } = await answer(adam, 'approve', id)

      expect(status).toBe(403)
      expect(JSON.stringify(payload.data ?? payload))
        .toContain(ADMIN_STEP_UP_REQUIRED)
      expect(await rows()).toMatchObject([{ status: 'pending' }])
    })
  })

  describe('who can ask and for what', () => {
    it('refuses the personal space, a manager and an outsider', async () => {
      expect((await request(bob, 'ask', {
        body: { url: NOTES_URL, reason: 'Why' },
      })).status).toBe(400)
      expect((await ask(alice)).status).toBe(409)
      expect((await ask(adam)).status).toBe(409)
      expect((await ask(eve)).status).not.toBe(200)
      expect(await rows()).toHaveLength(0)
    })

    it('needs a reason with text', async () => {
      expect((await ask(bob, NOTES_URL, '   ')).status).toBe(400)
      expect((await ask(bob, NOTES_URL, '\u200B\u200E')).status).toBe(400)
      expect(await rows()).toHaveLength(0)
    })

    it('refuses what is on the list and what is blocked', async () => {
      await request(alice, 'add', {
        body: { url: NOTES_URL, title: 'Notes' },
      })
      await request(alice, 'block', {
        body: { address: 'tracker.example.com' },
      })

      expect((await ask(bob, NOTES_URL)).status).toBe(409)
      expect((await ask(bob, TRACKER_URL)).status).toBe(409)
      expect(await rows()).toHaveLength(0)
    })

    async function askForOwn(person: Person, url: string) {
      const connector = await createConnector(db(), {
        userId: bob.id,
        title: 'My notes',
        url,
        slugBase: 'notes',
        createdVia: 'app',
      })
      const { status, payload } = await request(person, 'ask', {
        space: acme,
        body: { connectorId: connector.id, reason: 'I use it at home' },
      })

      return { id: connector.id, status, code: payload.code }
    }

    it('takes a personal connection to a directory entry by its id',
      async () => {
        expect((await askForOwn(carol, LINEAR_URL)).status).toBe(404)

        const { id, status } = await askForOwn(bob, LINEAR_URL)

        expect(status).toBe(200)
        expect((await mine(bob)).requests)
          .toMatchObject([{ title: 'Linear', connectorId: id }])
        expect((await page()).requests).toMatchObject([
          { title: 'Linear', address: LINEAR_URL, isFromDirectory: true },
        ])
      })

    it.each([
      NOTES_URL,
      'https://mcp.notes.example.com/mcp?key=address-secret',
      `${LINEAR_URL}?key=address-secret`,
    ])('never takes the saved address of another connection: %s',
      async (url) => {
        expect(await askForOwn(bob, url)).toMatchObject({
          status: 409, code: 'CONNECTOR_REQUEST_ADDRESS_NEEDED',
        })
        expect(await rows()).toHaveLength(0)
      })

    it('refuses a typed address with a query', async () => {
      const { status, payload } = await ask(bob, `${LINEAR_URL}?tenant=bob`)

      expect(status).toBe(400)
      expect(payload.code).toBe('CONNECTOR_REQUEST_ADDRESS_QUERY')
      expect(await rows()).toHaveLength(0)
    })

    it('tells a typed address from the one of the directory', async () => {
      const askAs = (person: Person, url: string) => request(person, 'ask', {
        space: acme, body: { url, title: 'Linear', reason: 'Why' },
      })

      await askAs(bob, 'https://mcp.linear.app/bob/mcp')
      await askAs(carol, `${LINEAR_URL}/`)

      expect((await page()).requests).toMatchObject([
        {
          title: 'Linear',
          address: 'https://mcp.linear.app/bob/mcp',
          presetId: null,
          isFromDirectory: false,
        },
        {
          title: 'Linear',
          address: LINEAR_URL,
          presetId: 'linear',
          isFromDirectory: true,
        },
      ])
    })

    it('uses the name of the directory, not the one of the member',
      async () => {
        const url = 'https://mcp.tasks.example.com/mcp?source=registry'

        await db().insert(schema.mcpRegistryServers).values({
          id: 'com.example/tasks@1.0.0',
          name: 'com.example/tasks',
          title: 'Tasks',
          description: 'Tasks of a team',
          remoteUrl: url,
          remoteType: 'streamable-http',
          headerNames: [],
          status: 'active',
          registryUpdatedAt: new Date(0),
          syncedAt: new Date(0),
        })
        await request(bob, 'ask', {
          space: acme, body: { url, title: 'Linear', reason: 'Why' },
        })
        await request(carol, 'ask', {
          space: acme, body: { presetId: 'linear', title: 'X', reason: 'Why' },
        })

        expect((await page()).requests).toMatchObject([
          { title: 'Tasks', address: url, isFromDirectory: true },
          { title: 'Linear', address: LINEAR_URL, isFromDirectory: true },
        ])
      })

    it('counts an address as the directory\'s once one request found it there',
      async () => {
        const address = { url: NOTES_URL, presetId: null }

        for (const [person, title, isFromDirectory] of [
          [bob, 'Typed', false], [carol, 'Notes', true],
        ] as const) {
          await askForConnector(
            db(),
            { organizationId: acme, userId: person.id },
            { ...address, title, isFromDirectory },
            'Why',
          )
        }

        expect((await page()).requests).toMatchObject([
          { title: 'Notes', isFromDirectory: true, people: [{}, {}] },
        ])
      })

    it('counts ten open requests and no more', async () => {
      for (let index = 0; index < MAX_OPEN_CONNECTOR_REQUESTS; index++) {
        expect((await ask(bob, `https://mcp${index}.example.com/mcp`)).status)
          .toBe(200)
      }

      expect((await ask(bob)).status).toBe(409)
      expect((await ask(carol)).status).toBe(200)

      const [first] = (await mine(bob)).requests

      await request(bob, 'takeBack', {
        params: { id: first!.id }, space: acme,
      })

      expect((await ask(bob)).status).toBe(200)
    })

    it('holds the limit when requests come at the same moment', async () => {
      const results = await Promise.all(
        Array.from({ length: MAX_OPEN_CONNECTOR_REQUESTS + 5 }, (_, index) => {
          return askForConnector(
            db(),
            { organizationId: acme, userId: bob.id },
            {
              url: `https://mcp${index}.example.com/mcp`,
              title: `Server ${index}`,
              presetId: null,
              isFromDirectory: false,
            },
            'Why',
          )
        }),
      )

      expect(results.filter(result => result === 'asked'))
        .toHaveLength(MAX_OPEN_CONNECTOR_REQUESTS)
      expect(await rows()).toHaveLength(MAX_OPEN_CONNECTOR_REQUESTS)
    })

    it('has one request for an address and opens a declined one again',
      async () => {
        const id = await askAsBob()

        expect((await ask(bob)).status).toBe(409)

        await answer(alice, 'decline', id, { note: 'Not this year' })

        expect((await ask(bob, NOTES_URL, 'It is a new year')).status)
          .toBe(200)
        expect(await rows()).toMatchObject([{
          status: 'pending',
          reason: 'It is a new year',
          answerNote: null,
          answeredAt: null,
        }])
      })
  })

  describe('answers', () => {
    it('declines everybody who asked, with the note', async () => {
      const id = await askAsBob()

      await ask(carol)

      expect((await answer(adam, 'decline', id, { note: 'Use Tracker' }))
        .status).toBe(200)
      expect((await page()).requests).toEqual([])

      for (const person of [bob, carol]) {
        expect((await mine(person)).requests).toMatchObject([{
          status: 'declined', answerNote: 'Use Tracker', isBlocked: false,
        }])
      }

      expect((await answer(alice, 'approve', id)).status).toBe(404)
      expect((await page()).connectors).toEqual([])
    })

    it('blocks the host, so nobody can ask for it again', async () => {
      const id = await askAsBob()

      await ask(bob, TRACKER_URL)

      expect((await answer(alice, 'decline', id, { isBlocking: true }))
        .status).toBe(200)
      expect((await page()).blockedHosts).toMatchObject([
        { host: NOTES_HOST },
      ])
      expect((await mine(bob)).requests).toMatchObject([
        { title: 'mcp.tracker.example.com', isBlocked: false },
        { title: NOTES_HOST, status: 'declined', isBlocked: true },
      ])
      expect((await ask(bob)).status).toBe(409)
      expect((await ask(carol)).status).toBe(409)
    })

    it('changes nothing when the list of blocked addresses is full',
      async () => {
        const id = await askAsBob()

        for (
          let index = 0; index < MAX_ORGANIZATION_BLOCKED_HOSTS; index++
        ) {
          await db().insert(schema.organizationBlockedHosts).values({
            organizationId: acme, host: `blocked${index}.example.org`,
          })
        }

        expect((await answer(alice, 'decline', id, { isBlocking: true }))
          .status).toBe(409)
        expect(await rows()).toMatchObject([{ status: 'pending' }])
      })

    it('declines the open requests under a host that is blocked by hand',
      async () => {
        await ask(bob)
        await ask(carol, TRACKER_URL)
        await request(alice, 'block', {
          body: { address: 'notes.example.com' },
        })

        expect((await page()).requests).toMatchObject([
          { host: 'mcp.tracker.example.com' },
        ])
        expect((await mine(bob)).requests).toMatchObject([
          { status: 'declined', isBlocked: true },
        ])
      })

    it('forgets an approval when the connector is deleted', async () => {
      await answer(alice, 'approve', await askAsBob())

      const [connector] = (await page()).connectors

      await request(alice, 'delete', { params: { id: connector!.id } })

      expect((await mine(bob)).requests).toEqual([])
      expect((await ask(bob)).status).toBe(200)
    })

    it('writes answers to the history without the note', async () => {
      await answer(alice, 'decline', await askAsBob(), {
        note: 'Private words',
      })
      await request(alice, 'setRequests', { body: { areRequestsOn: false } })

      const { payload } = await request<OrganizationConnectorHistoryPayload>(
        alice,
        'history',
      )

      expect(payload.events.map(({ action }) => action).toSorted())
        .toEqual(['request-declined', 'requests-off'])
      expect(JSON.stringify(payload)).not.toContain('Private words')
    })
  })

  it('takes no new request while requests are off', async () => {
    const id = await askAsBob()

    await request(alice, 'setRequests', { body: { areRequestsOn: false } })

    expect((await ask(carol)).status).toBe(409)
    expect(await mine(carol)).toMatchObject({ canAsk: false })
    expect(await page()).toMatchObject({
      areRequestsOn: false, requests: [{ id }],
    })
    expect((await answer(alice, 'approve', id)).status).toBe(200)
  })

  describe('how long a request stays', () => {
    it('is deleted 90 days after its answer, an open one is not', async () => {
      await answer(alice, 'decline', await askAsBob())
      await ask(carol)

      const inDays = (days: number) => {
        return new Date(Date.now() + days * DAY_IN_MS)
      }

      await deleteOldConnectorRequests(
        db(),
        inDays(CONNECTOR_REQUEST_RETENTION_DAYS - 1),
      )
      expect(await rows()).toHaveLength(2)

      await deleteOldConnectorRequests(
        db(),
        inDays(CONNECTOR_REQUEST_RETENTION_DAYS + 1),
      )
      expect(await rows()).toMatchObject([{ userId: carol.id }])
    })

    it('goes with the account, the membership and the organization',
      async () => {
        await ask(bob)
        await ask(bob, NOTES_URL, 'Why', other)
        await ask(carol)

        await endOrganizationAccess(
          db(),
          { organizationId: acme, userId: bob.id },
          { set: vi.fn() },
        )
        expect((await rows()).map(row => [row.organizationId, row.userId]))
          .toEqual([[other, bob.id], [acme, carol.id]])

        await forgetPersonInConnectors(db(), carol.id)
        expect(await rows()).toMatchObject([{ organizationId: other }])

        await db().batch(deleteConnectorsOfOrganization(db(), other) as any)
        expect(await rows()).toHaveLength(0)
      })
  })

  describe('who is told', () => {
    it('pushes to managers, then to the people who asked', async () => {
      const id = await askAsBob()

      expect(await pushedTo()).toEqual([alice.id, adam.id])

      const [, , payload] = mocks.push.mock.calls[0]!

      expect(JSON.stringify(payload)).not.toMatch(/bob|notes|plan my work/i)
      expect(payload.url).toBe('/organizations/acme/connectors')

      await ask(carol)
      await pushedTo()
      mocks.push.mockClear()
      await answer(alice, 'decline', id, { note: 'Private words' })

      expect((await pushedTo()).toSorted()).toEqual([bob.id, carol.id])
      expect(JSON.stringify(mocks.push.mock.calls[0]![2]))
        .not.toMatch(/private|notes/i)
    })

    it('emails owners and admins at most once a day', async () => {
      await ask(bob)

      const sent = () => mocks.sendEmail.mock.calls.map(([email]) => email)

      expect(sent().map(({ to }) => to).toSorted())
        .toEqual(['adam@example.test', 'alice@example.test'])
      expect(JSON.stringify(sent())).not.toMatch(/bob|notes|plan my work/i)

      mocks.sendEmail.mockClear()

      const later = (hours: number) => sendConnectorRequestEmails(db(), {
        origin: 'https://besidka.com',
        now: new Date(Date.now() + hours * 60 * 60 * 1000),
      })

      await later(25)
      expect(mocks.sendEmail).not.toHaveBeenCalled()

      await ask(carol, TRACKER_URL)
      await db().update(schema.organizationConnectorRequests)
        .set({ createdAt: new Date(Date.now() + 2 * 60 * 1000) })
        .where(eq(schema.organizationConnectorRequests.userId, carol.id))
      expect(mocks.sendEmail).not.toHaveBeenCalled()

      await later(23)
      expect(mocks.sendEmail).not.toHaveBeenCalled()

      await Promise.all([later(25), later(25)])
      expect(mocks.sendEmail).toHaveBeenCalledTimes(2)
    })

    it('saves the request when the email fails', async () => {
      mocks.sendEmail.mockRejectedValue(new Error('quota'))

      expect((await ask(bob)).status).toBe(200)
      expect(await rows()).toHaveLength(1)
    })
  })

  it('tells the directory what each address needs', async () => {
    const read = async (person: Person, url: string) => {
      const reader = await createDirectoryStateReader(db(), {
        organizationId: acme, userId: person.id,
      })

      return await reader(url)
    }

    await ask(bob)

    expect(await read(bob, NOTES_URL)).toEqual({
      refusal: 'not-listed', organizationConnectorId: null, isRequested: true,
    })
    expect(await read(carol, NOTES_URL)).toMatchObject({ isRequested: false })

    await answer(alice, 'approve', (await page()).requests[0]!.id)

    expect(await read(bob, NOTES_URL)).toEqual({
      refusal: 'own-sign-in',
      organizationConnectorId: (await page()).connectors[0]!.id,
      isRequested: false,
    })

    await request(alice, 'block', { body: { address: 'tracker.example.com' } })

    expect(await read(bob, TRACKER_URL)).toMatchObject({ refusal: 'blocked' })
  })
})
