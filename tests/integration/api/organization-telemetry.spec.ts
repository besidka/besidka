import type { OrganizationRole } from '#shared/utils/organizations'
import type {
  MemoryExtractionTestDb,
} from '../../setup/helpers/memory-extraction-db'
import { eq } from 'drizzle-orm'
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import { ADMIN_STEP_UP_REQUIRED } from '#shared/utils/admin-step-up'
import * as schema from '~~/server/db/schema'
import { spaceKeyScope } from '~~/server/utils/keys/resolver'
import { recordKeyError, recordKeyUsage } from '~~/server/utils/keys/usage'
import {
  purgeUserOrganizations,
} from '~~/server/utils/organizations/cleanup'
import {
  recordPluginChange,
} from '~~/server/utils/organizations/telemetry/plugin-changes'
import {
  recordAdminTelemetry,
} from '~~/server/utils/organizations/telemetry/record'
import {
  getTelemetryWaitSeconds,
  sendDueTelemetry,
} from '~~/server/utils/organizations/telemetry/send'
import {
  deleteOldTelemetry,
  saveOrganizationTelemetry,
} from '~~/server/utils/organizations/telemetry/store'
import {
  createMemoryExtractionTestDb,
  seedUser,
} from '../../setup/helpers/memory-extraction-db'
import { readOtlpLogs } from '../../setup/helpers/otlp-logs'

const HOUR_IN_MS = 60 * 60 * 1000
const ACME_URL = 'https://logs.acme.test/v1/logs'
const OTHER_URL = 'https://logs.other.test/v1/logs'
const ACME_KEY = 'Authorization=Bearer acme-secret,X-Axiom-Dataset=chat'

const { organizationTelemetry, organizationTelemetryEvents } = schema

const routes = {
  read: () => {
    return import('~~/server/api/v1/organizations/[slug]/telemetry/index.get')
  },
  save: () => {
    return import('~~/server/api/v1/organizations/[slug]/telemetry/index.put')
  },
  delete: () => {
    return import(
      '~~/server/api/v1/organizations/[slug]/telemetry/index.delete'
    )
  },
  check: () => {
    return import('~~/server/api/v1/organizations/[slug]/telemetry/check.post')
  },
  organization: () => {
    return import('~~/server/api/v1/organizations/[slug]/index.get')
  },
  deleteLeftData: () => {
    return import(
      '~~/server/api/v1/organizations/[slug]/space/former-members/[userId].delete'
    )
  },
}

const METHODS: Readonly<Record<keyof typeof routes, string>> = {
  read: 'GET',
  save: 'PUT',
  delete: 'DELETE',
  check: 'POST',
  organization: 'GET',
  deleteLeftData: 'DELETE',
}

interface Person {
  id: number
}

vi.mock('cloudflare:workers', () => ({ env: {} }))

describe('telemetry of an organization', () => {
  let testDb: MemoryExtractionTestDb
  let kvValues: Map<string, string>
  let viewer: Person | null
  let alice: Person
  let adam: Person
  let bob: Person
  let eve: Person
  let acme: number
  let other: number
  let logged: unknown[]
  const fetchMock = vi.fn<
    (url: string, init: RequestInit) => Promise<Response>
  >()

  function db() {
    return testDb.db
  }

  async function createPerson(name: string, isSteppedUp = true) {
    const id = await seedUser(db())

    await db().update(schema.users)
      .set({ name, email: `${name}@example.test`, twoFactorEnabled: true })
      .where(eq(schema.users.id, id))
    await db().insert(schema.sessions).values({
      userId: id,
      token: `token-${id}`,
      expiresAt: new Date(Date.now() + 24 * HOUR_IN_MS),
      steppedUpAt: isSteppedUp ? new Date() : null,
    })
    await db().insert(schema.featureGrants).values({
      userId: id, flag: 'organizations', effect: 'allow',
    })

    return { id }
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

  async function request(
    person: Person | null,
    route: keyof typeof routes,
    body?: unknown,
    params: Record<string, string> = {},
  ) {
    viewer = person
    kvValues.clear()

    const url = new URL('https://besidka.com/')
    const text = body === undefined ? undefined : JSON.stringify(body)
    const method = METHODS[route]
    const headers = new Headers({
      'content-type': 'application/json',
      'origin': url.origin,
      'sec-fetch-site': 'same-origin',
      ...text ? { 'content-length': String(text.length) } : {},
    })
    const waiting: Promise<unknown>[] = []
    const event = {
      method,
      context: {
        params: { slug: 'acme', ...params },
        log: { set: (fields: unknown) => logged.push(fields) },
        cloudflare: {
          context: {
            waitUntil: (promise: Promise<unknown>) => waiting.push(promise),
          },
        },
      },
      path: '/',
      url,
      headers,
      req: new Request(url, { method, headers, body: text }),
      res: { headers: new Headers() },
      node: {
        req: { headers: Object.fromEntries(headers), method, url: '/' },
        res: {},
      },
      waitUntil: vi.fn(),
    } as any

    vi.stubGlobal('useEvent', () => event)

    const handler = (await routes[route]()).default as unknown as (
      input: unknown,
    ) => Promise<unknown>

    try {
      const payload = await handler(event) as any

      await Promise.all(waiting)

      return { status: 200, payload }
    } catch (exception) {
      const failure = exception as { status?: number }

      if (!failure.status) {
        throw exception
      }

      return { status: failure.status, payload: failure as any }
    }
  }

  function saveTarget(
    organizationId: number,
    endpoint: string,
    headers = 'x-key=secret',
  ) {
    return saveOrganizationTelemetry(
      db(),
      { organizationId, actorUserId: alice.id },
      { endpoint, headersEncrypted: `sealed-${Math.random()}-${headers}` },
    )
  }

  function spend(person: Person, organizationId = acme, model = 'gpt-test') {
    return recordKeyUsage({
      scope: spaceKeyScope(person.id, organizationId, 'chat'),
      provider: 'openai',
      model,
      inputTokens: 100,
      outputTokens: 10,
      cost: 0.0125,
      ownerType: 'organization',
    }, db())
  }

  function fail(exception: unknown, organizationId = acme) {
    return recordKeyError({
      scope: spaceKeyScope(bob.id, organizationId, 'chat'),
      provider: 'openai',
      model: 'gpt-test',
      ownerType: 'organization',
    }, exception, db())
  }

  function queue() {
    return db().select().from(organizationTelemetryEvents)
  }

  async function target(organizationId = acme) {
    const [row] = await db().select().from(organizationTelemetry)
      .where(eq(organizationTelemetry.organizationId, organizationId))

    return row
  }

  function answer(status: number, headers: Record<string, string> = {}) {
    fetchMock.mockImplementation(async () => {
      return new Response(status === 204 ? null : 'words of the service', {
        status, headers,
      })
    })
  }

  function sent(url?: string) {
    return fetchMock.mock.calls
      .filter(([input]) => !url || String(input) === url)
      .map(([input, init]) => {
        return {
          url: String(input),
          headers: new Headers(init.headers),
          ...readOtlpLogs(init.body as Uint8Array),
        }
      })
  }

  beforeEach(async () => {
    vi.stubEnv('CI', '')
    testDb = createMemoryExtractionTestDb()
    kvValues = new Map()
    logged = []
    fetchMock.mockReset()
    answer(200)
    vi.stubGlobal('fetch', fetchMock)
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
    vi.stubGlobal('useAnalytics', () => undefined)
    vi.stubGlobal('useFileStorage', () => ({
      list: async () => ({ objects: [], truncated: false }),
      delete: async () => undefined,
    }))
    vi.stubGlobal('useEncryptText', async (text: string) => {
      return `sealed-${Math.random()}-${text}`
    })
    vi.stubGlobal('useDecryptText', async (text: string) => {
      return text.replace(/^sealed-[\d.e-]+?-(?=[a-z])/i, '')
    })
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
    vi.useRealTimers()
    testDb.close()
    vi.unstubAllEnvs()
    vi.unstubAllGlobals()
  })

  describe('the address', () => {
    const body = { endpoint: 'https://logs.acme.test', headers: ACME_KEY }

    it('is saved by an admin after a test record arrived', async () => {
      const { payload, status } = await request(adam, 'save', body)

      expect(status).toBe(200)
      expect(payload.telemetry).toMatchObject({
        endpoint: ACME_URL, lastError: null, nextAttemptAt: null,
      })

      const [check] = sent()

      expect(check).toMatchObject({
        url: ACME_URL,
        resource: {
          'service.name': 'besidka', 'besidka.organization.slug': 'acme',
        },
        records: [{ name: 'besidka.check' }],
      })
      expect(check!.headers.get('authorization')).toBe('Bearer acme-secret')
      expect(check!.headers.get('x-axiom-dataset')).toBe('chat')
      expect(check!.headers.get('content-type'))
        .toBe('application/x-protobuf')
    })

    it('never shows the key, not in an answer, a log or the queue', async () => {
      await request(alice, 'save', body)

      const answers = [
        await request(alice, 'read'),
        await request(alice, 'save', body),
        await request(alice, 'check'),
        await request(alice, 'organization'),
        await request(bob, 'organization'),
      ]

      for (const { status } of answers) {
        expect(status).toBe(200)
      }

      const everything = JSON.stringify([
        answers, logged, await queue(),
        await db().select().from(schema.organizationPolicyEvents),
      ])

      expect(everything).not.toContain('acme-secret')
      expect(everything).not.toContain('sealed')
    })

    it.each([
      ['http', { ...body, endpoint: 'http://logs.acme.test' }],
      ['traces', { ...body, endpoint: 'https://a.test/v1/traces' }],
      ['no key', { ...body, headers: '' }],
      ['a key without a name', { ...body, headers: 'secret' }],
      ['an own header', { ...body, headers: 'Host=a.test' }],
      ['another field', { ...body, organizationId: 7 }],
    ])('is refused with %s, without a request', async (_name, wrong) => {
      expect((await request(alice, 'save', wrong)).status).toBe(400)
      expect(fetchMock).not.toHaveBeenCalled()
      expect(await target()).toBeUndefined()
    })

    it.each([
      'https://127.0.0.1',
      'https://169.254.169.254/latest',
      'https://localhost',
      'https://[::1]',
    ])('is refused inside a private network: %s', async (endpoint) => {
      const { payload, status } = await request(
        alice, 'save', { ...body, endpoint },
      )

      expect(status).toBe(422)
      expect(payload.code).toBe('telemetry-address-refused')
      expect(fetchMock).not.toHaveBeenCalled()
    })

    it('stays as it was when the check fails', async () => {
      await request(alice, 'save', body)
      answer(401)

      const { payload, status } = await request(alice, 'save', {
        ...body, endpoint: 'https://logs.new.test',
      })

      expect(status).toBe(422)
      expect(payload.code).toBe('telemetry-key-rejected')
      expect(JSON.stringify(payload)).not.toContain('words of the service')
      expect((await target())!.endpoint).toBe(ACME_URL)
    })

    it('does not follow a redirect with the key', async () => {
      answer(307, { location: 'https://evil.test/v1/logs' })

      const { payload } = await request(alice, 'save', body)

      expect(payload.code).toBe('telemetry-redirected')
      expect(fetchMock).toHaveBeenCalledTimes(1)
    })

    it('is for owners and admins only', async () => {
      await request(alice, 'save', body)

      const saved = await target()

      for (const route of ['read', 'save', 'delete', 'check'] as const) {
        const input = route === 'save' ? body : undefined

        expect((await request(null, route, input)).status).toBe(401)
        expect((await request(bob, route, input)).status).toBe(403)
        expect((await request(eve, route, input)).status).toBe(404)
      }

      expect(await target()).toEqual(saved)
    })

    it('needs a fresh code to change', async () => {
      const carol = await createPerson('carol', false)

      await db().insert(schema.organizationMembers).values({
        organizationId: acme, userId: carol.id, role: 'admin',
      })

      for (const route of ['save', 'delete'] as const) {
        const { payload, status } = await request(carol, route, body)

        expect(status).toBe(403)
        expect(payload.code).toBe(ADMIN_STEP_UP_REQUIRED)
      }

      expect(fetchMock).not.toHaveBeenCalled()
    })

    it('tells every member where their data goes', async () => {
      expect((await request(bob, 'organization')).payload.telemetryHost)
        .toBeNull()

      await request(alice, 'save', body)

      expect((await request(bob, 'organization')).payload.telemetryHost)
        .toBe('logs.acme.test')
    })

    it('keeps a list of who changed it', async () => {
      await request(alice, 'save', body)
      await request(adam, 'save', body)
      await request(alice, 'delete')
      await request(alice, 'delete')

      const { payload } = await request(alice, 'read')

      expect(payload.telemetry).toBeNull()
      expect(payload.events).toMatchObject([
        { action: 'telemetry-deleted', actorName: 'alice' },
        { action: 'telemetry-replaced', actorName: 'adam' },
        { action: 'telemetry-saved', actorName: 'alice' },
      ])
    })

    it('takes what waits with it when it is deleted', async () => {
      await request(alice, 'save', body)
      await saveTarget(other, OTHER_URL)
      await spend(bob)
      await spend(bob, other)
      await request(alice, 'delete')
      fetchMock.mockClear()
      await sendDueTelemetry(db())

      expect(sent().map(({ url }) => url)).toEqual([OTHER_URL])
      expect(await target()).toBeUndefined()
      expect(await queue()).toHaveLength(0)
    })

    it('answers the check with the reason', async () => {
      expect((await request(alice, 'check')).status).toBe(404)

      await request(alice, 'save', body)
      answer(404)

      expect((await request(adam, 'check')).payload)
        .toEqual({ error: 'not-found' })
      expect((await request(adam, 'read')).payload.telemetry.lastError)
        .toBe('not-found')

      answer(200)

      expect((await request(adam, 'check')).payload).toEqual({ error: null })
      expect((await request(adam, 'read')).payload.telemetry.lastError)
        .toBeNull()
    })
  })

  describe('what is recorded', () => {
    it('adds nothing for an organization without an address', async () => {
      await saveTarget(other, OTHER_URL)
      await spend(bob)
      await fail(new Error('broken'))
      await recordAdminTelemetry(
        db(), { organizationId: acme, actorUserId: alice.id }, 'logo-set',
      )

      expect(await queue()).toHaveLength(0)
      expect(await db().select().from(schema.keyUsageDaily)).toHaveLength(1)
    })

    it('leaves out what a person does on their own key', async () => {
      await saveTarget(acme, ACME_URL)
      await recordKeyUsage({
        scope: spaceKeyScope(bob.id, acme, 'chat'),
        provider: 'openai', model: 'gpt-test', cost: 1, ownerType: 'user',
      }, db())
      await recordKeyError({
        scope: spaceKeyScope(bob.id, acme, 'chat'),
        provider: 'openai', model: 'gpt-test', ownerType: 'user',
      }, new Error('broken'), db())

      expect(await queue()).toHaveLength(0)
    })

    it('sends exactly these fields of a request', async () => {
      await saveTarget(acme, ACME_URL)
      await spend(bob)
      await sendDueTelemetry(db())

      expect(sent()[0]).toMatchObject({
        url: ACME_URL,
        resource: {
          'service.name': 'besidka',
          'besidka.organization.name': 'acme',
          'besidka.organization.slug': 'acme',
        },
      })
      expect(sent()[0]!.records).toEqual([{
        name: 'besidka.usage',
        body: 'Request to a model or service',
        severity: 'INFO',
        attributes: {
          'besidka.event.id': expect.stringMatching(/^[\da-f-]{36}$/),
          'user.id': String(bob.id),
          'user.email': 'bob@example.test',
          'besidka.feature': 'chat',
          'gen_ai.provider.name': 'openai',
          'gen_ai.request.model': 'gpt-test',
          'gen_ai.usage.input_tokens': 100,
          'gen_ai.usage.output_tokens': 10,
          'besidka.requests': 1,
          'besidka.cost.usd': 0.0125,
          'besidka.cost.estimated': false,
        },
      }])
    })

    it('sends the kind of an error and never its words', async () => {
      const exception = Object.assign(
        new Error('Invalid prompt: my secret plan'),
        {
          name: 'AI_APICallError',
          statusCode: 401,
          url: 'https://api.openai.com/?key=sk-secret',
          responseBody: 'my secret plan',
        },
      )

      await saveTarget(acme, ACME_URL)
      await fail(exception)
      await fail(Object.assign(new Error('Retries'), { lastError: exception }))
      await fail(Object.assign(new Error('Stop'), { name: 'AbortError' }))
      await fail('my secret plan')

      expect(JSON.stringify(await queue())).not.toContain('secret')

      await sendDueTelemetry(db())

      const { records } = sent()[0]!

      expect(records).toHaveLength(3)
      expect(records[0]).toEqual({
        name: 'besidka.error',
        body: 'Request to a model or service failed',
        severity: 'ERROR',
        attributes: {
          'besidka.event.id': expect.any(String),
          'user.id': String(bob.id),
          'user.email': 'bob@example.test',
          'besidka.feature': 'chat',
          'gen_ai.provider.name': 'openai',
          'gen_ai.request.model': 'gpt-test',
          'error.type': 'key-rejected',
          'http.response.status_code': 401,
        },
      })
      expect(records[1]!.attributes['error.type']).toBe('key-rejected')
      expect(records[2]!.attributes['error.type']).toBe('unknown')
    })

    it('sends only the known details of a change', async () => {
      await saveTarget(acme, ACME_URL)
      await recordAdminTelemetry(
        db(),
        { organizationId: acme, actorUserId: alice.id },
        'member-role',
        {
          role: 'admin',
          memberUserId: bob.id,
          title: 'Private name',
          url: 'https://mcp.test/?token=secret',
        } as object,
      )
      await sendDueTelemetry(db())

      expect(sent()[0]!.records[0]).toEqual({
        name: 'besidka.admin',
        body: 'Change in the organization',
        severity: 'INFO',
        attributes: {
          'besidka.event.id': expect.any(String),
          'user.id': String(alice.id),
          'user.email': 'alice@example.test',
          'besidka.action': 'member-role',
          'besidka.change.role': 'admin',
          'besidka.change.member.id': String(bob.id),
          'besidka.change.member.email': 'bob@example.test',
        },
      })
    })

    it('names a former member only when data of theirs was deleted', async () => {
      const stranger = await createPerson('stranger')
      const leaver = await createPerson('leaver')

      function deleteLeftData(person: Person) {
        return request(alice, 'deleteLeftData', undefined, {
          userId: String(person.id),
        })
      }

      await saveTarget(acme, ACME_URL)
      await db().insert(schema.projects).values([
        { userId: leaver.id, organizationId: acme, name: 'Left here' },
        { userId: stranger.id, organizationId: other, name: 'Elsewhere' },
        { userId: stranger.id, name: 'Personal' },
      ])

      for (const person of [stranger, { id: 999_999 }]) {
        expect(await deleteLeftData(person))
          .toEqual({ status: 200, payload: { hasMore: false } })
      }

      expect(await queue()).toHaveLength(0)

      await deleteLeftData(leaver)
      await deleteLeftData(leaver)
      await sendDueTelemetry(db())

      const records = sent().flatMap(delivery => delivery.records)

      expect(records.map(({ attributes }) => attributes)).toEqual([
        expect.objectContaining({
          'besidka.action': 'former-member-data-delete',
          'besidka.change.member.email': 'leaver@example.test',
        }),
      ])
    })

    it('reads the changes that go through the plugin', async () => {
      await saveTarget(acme, ACME_URL)

      const member = { organizationId: acme, userId: bob.id, role: 'member' }
      const inputs = [
        ['update', { organizationId: String(acme) }, { id: acme }],
        [
          'invite-member',
          { organizationId: acme, email: 'new@example.test', role: 'admin' },
          { organizationId: acme, email: 'new@example.test' },
        ],
        ['cancel-invitation', { invitationId: 1 }, {
          organizationId: acme, email: 'new@example.test', role: 'admin',
        }],
        ['accept-invitation', { invitationId: 1 }, { member }],
        ['remove-member', { organizationId: acme }, { member }],
        ['update-member-role', { organizationId: acme, role: 'admin' }, member],
        ['leave', { organizationId: acme }, member],
        ['set-active', { organizationId: acme }, {}],
        ['delete', { organizationId: acme }, {}],
      ] as const

      for (const [path, body, returned] of inputs) {
        await recordPluginChange(db(), {
          path: `/organization/${path}`, userId: alice.id, body, returned,
        })
      }

      const rows = await queue()

      expect(rows.map(({ data }) => (data as { action: string }).action))
        .toEqual([
          'organization-update', 'invitation-send', 'invitation-cancel',
          'member-join', 'member-remove', 'member-role', 'member-leave',
        ])
      expect(rows[4]!.memberUserId).toBe(bob.id)
      expect(rows[5]!.memberUserId).toBe(bob.id)
      expect(JSON.stringify(rows)).not.toContain('new@example.test')
    })
  })

  describe('the delivery', () => {
    beforeEach(async () => {
      await saveTarget(acme, ACME_URL, 'x-key=acme')
      await saveTarget(other, OTHER_URL, 'x-key=other')
    })

    it('never mixes two organizations', async () => {
      await spend(bob, acme, 'acme-model')
      await spend(bob, other, 'other-model')
      await spend(eve, other, 'other-model')
      await sendDueTelemetry(db())

      const [toAcme, ...restAcme] = sent(ACME_URL)
      const [toOther, ...restOther] = sent(OTHER_URL)

      expect([...restAcme, ...restOther]).toHaveLength(0)
      expect(toAcme!.headers.get('x-key')).toBe('acme')
      expect(toOther!.headers.get('x-key')).toBe('other')
      expect(toAcme!.resource['besidka.organization.slug']).toBe('acme')
      expect(toOther!.resource['besidka.organization.slug']).toBe('other')
      expect(toAcme!.records.map(({ attributes }) => {
        return attributes['gen_ai.request.model']
      })).toEqual(['acme-model'])
      expect(toOther!.records.map(({ attributes }) => {
        return attributes['gen_ai.request.model']
      })).toEqual(['other-model', 'other-model'])
      expect(await queue()).toHaveLength(0)
    })

    it('contacts nobody while a request is counted', async () => {
      await spend(bob)
      await fail(new Error('broken'))

      expect(fetchMock).not.toHaveBeenCalled()
    })

    it('sends nothing twice and asks nobody when nothing waits', async () => {
      await spend(bob)
      await sendDueTelemetry(db())
      await sendDueTelemetry(db())

      expect(fetchMock).toHaveBeenCalledTimes(1)
    })

    it('keeps the others going when one service is dead', async () => {
      fetchMock.mockImplementation(async (url) => {
        if (String(url) === ACME_URL) {
          throw new TypeError('connection lost')
        }

        return new Response(null, { status: 200 })
      })
      await spend(bob)
      await spend(bob, other)

      const { deliveries, failures } = await sendDueTelemetry(db())

      expect(failures).toHaveLength(0)
      expect(deliveries).toEqual(expect.arrayContaining([
        { organizationId: acme, events: 0, error: 'unreachable' },
        { organizationId: other, events: 1, error: null },
      ]))
      expect(await queue()).toMatchObject([{ organizationId: acme }])
      expect(await target()).toMatchObject({
        failures: 1, lastError: 'unreachable', leaseUntil: null,
      })
    })

    it('keeps the others going when a key does not decrypt', async () => {
      const decrypt = globalThis.useDecryptText

      vi.stubGlobal('useDecryptText', async (text: string) => {
        if (text.includes('acme')) {
          throw new Error('broken')
        }

        return await decrypt(text)
      })
      await spend(bob)
      await spend(bob, other)

      const { failures } = await sendDueTelemetry(db())

      expect(failures).toHaveLength(1)
      expect(sent().map(({ url }) => url)).toEqual([OTHER_URL])
    })

    it('waits longer after each failure and then delivers', async () => {
      answer(503)
      await spend(bob)
      await sendDueTelemetry(db())
      await sendDueTelemetry(db())

      expect(fetchMock).toHaveBeenCalledTimes(1)

      const first = await target()

      expect(first!.lastError).toBe('service-error')
      expect(first!.nextAttemptAt.getTime() - Date.now())
        .toBeGreaterThan(50 * 1000)

      vi.useFakeTimers({ now: Date.now() + 61 * 1000, toFake: ['Date'] })
      await sendDueTelemetry(db())

      expect((await target())!.failures).toBe(2)

      answer(200)
      vi.setSystemTime(Date.now() + 121 * 1000)
      await sendDueTelemetry(db())

      expect(await target()).toMatchObject({ failures: 0, lastError: null })
      expect(await queue()).toHaveLength(0)
      expect(new Set(sent().map(({ records }) => {
        return records[0]!.attributes['besidka.event.id']
      })).size).toBe(1)
    })

    it('waits as long as the service asks, up to an hour', async () => {
      answer(429, { 'retry-after': '1800' })
      await spend(bob)
      await sendDueTelemetry(db())

      const { nextAttemptAt } = (await target())!

      expect(nextAttemptAt.getTime() - Date.now())
        .toBeGreaterThan(29 * 60 * 1000)
      expect(getTelemetryWaitSeconds(1, 0)).toBe(60)
      expect(getTelemetryWaitSeconds(3, 0)).toBe(240)
      expect(getTelemetryWaitSeconds(500, 0)).toBe(3600)
      expect(getTelemetryWaitSeconds(1, 999_999)).toBe(3600)
    })

    it('does not send again what the service refused in part', async () => {
      fetchMock.mockImplementation(async () => {
        return new Response(
          '{"partialSuccess":{"rejectedLogRecords":1}}',
          { headers: { 'content-type': 'application/json' } },
        )
      })
      await spend(bob)
      await sendDueTelemetry(db())

      expect(await queue()).toHaveLength(0)
      expect((await target())!.lastError).toBe('records-refused')
    })

    it.each([
      ['is too long', false],
      ['breaks off', true],
    ])('takes a success as delivered when the body %s', async (
      _name, isBroken,
    ) => {
      fetchMock.mockImplementation(async () => {
        return new Response(new ReadableStream({
          pull(controller) {
            if (isBroken) {
              controller.error(new Error('Connection lost'))
            } else {
              controller.enqueue(new Uint8Array(512 * 1024))
            }
          },
        }))
      })
      await spend(bob)
      await sendDueTelemetry(db())

      expect(await queue()).toHaveLength(0)
      expect((await target())!.lastError).toBeNull()
    })

    it('never has two runs for one organization', async () => {
      await spend(bob)
      await Promise.all([
        sendDueTelemetry(db()), sendDueTelemetry(db()),
      ])

      expect(sent(ACME_URL)).toHaveLength(1)
    })

    it('stops with the old key once there is a new one', async () => {
      for (let count = 0; count < 201; count += 1) {
        await spend(bob)
      }

      const newUrl = 'https://logs.new.test/v1/logs'

      fetchMock.mockImplementationOnce(async () => {
        await saveTarget(acme, newUrl, 'x-key=new')

        return new Response(null, { status: 500 })
      })
      await sendDueTelemetry(db())

      expect(sent(ACME_URL)).toHaveLength(1)
      expect(await target()).toMatchObject({
        endpoint: newUrl, failures: 0, lastError: null,
      })

      await sendDueTelemetry(db())

      const toNew = sent(newUrl)

      expect(toNew.map(({ records }) => records.length)).toEqual([200, 1])
      expect(toNew[0]!.headers.get('x-key')).toBe('new')
    })

    it('sends nothing for a suspended organization', async () => {
      await spend(bob)
      await db().update(schema.organizations)
        .set({ suspendedAt: new Date() })
        .where(eq(schema.organizations.id, acme))
      await sendDueTelemetry(db())

      expect(fetchMock).not.toHaveBeenCalled()
    })

    it('drops what is older than a day and keeps the last status', async () => {
      answer(503)
      await spend(bob)
      await sendDueTelemetry(db())
      vi.useFakeTimers({
        now: Date.now() + 25 * HOUR_IN_MS, toFake: ['Date'],
      })
      await sendDueTelemetry(db())

      expect(fetchMock).toHaveBeenCalledTimes(1)
      expect(await target()).toMatchObject({
        lastError: 'service-error', leaseUntil: null,
      })

      await spend(bob, other)
      await deleteOldTelemetry(db())

      expect(await queue()).toMatchObject([{ organizationId: other }])
    })
  })

  describe('what is deleted', () => {
    beforeEach(async () => {
      await saveTarget(acme, ACME_URL)
      await saveTarget(other, OTHER_URL)
      await spend(bob)
      await spend(eve, other)
    })

    it('forgets a person who deletes their account', async () => {
      await recordAdminTelemetry(
        db(),
        { organizationId: acme, actorUserId: alice.id },
        'member-role',
        { memberUserId: bob.id },
      )
      await purgeUserOrganizations(db(), bob.id)

      expect(await queue()).toMatchObject([
        { organizationId: acme, userId: null },
        { organizationId: other, userId: eve.id },
        { organizationId: acme, userId: alice.id, memberUserId: null },
      ])
    })

    it('goes with an organization that nobody has left', async () => {
      await db().delete(schema.organizationMembers)
        .where(eq(schema.organizationMembers.userId, bob.id))
      await purgeUserOrganizations(db(), eve.id)

      expect(await target(other)).toBeUndefined()
      expect(await queue()).toMatchObject([{ organizationId: acme }])
    })

    it('is swept when its organization is gone', async () => {
      await db().delete(schema.organizations)
        .where(eq(schema.organizations.id, other))
      await deleteOldTelemetry(db())
      await deleteOldTelemetry(db())

      expect(await target(other)).toBeUndefined()
      expect(await queue()).toMatchObject([{ organizationId: acme }])
    })
  })
})
