import type { UIMessage } from 'ai'
import type {
  GoogleConnectionStatusResponse,
} from '#shared/utils/google-connections'
import type {
  OrganizationGooglePayload,
} from '#shared/types/organization-google.d'
import type { OrganizationRole } from '#shared/utils/organizations'
import type { FakeConnectorKv } from '../../setup/helpers/connectors-oauth'
import type {
  MemoryExtractionTestDb,
} from '../../setup/helpers/memory-extraction-db'
import { and, eq } from 'drizzle-orm'
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import { GOOGLE_SCOPES } from '#shared/utils/google-scopes'
import {
  ORGANIZATION_GOOGLE_TOOLS,
  toOrganizationGoogleMode,
} from '#shared/utils/organization-google'
import { SPACE_HEADER } from '#shared/utils/spaces'
import * as schema from '~~/server/db/schema'
import {
  createFakeConnectorKv,
  fakeDecrypt,
  fakeEncrypt,
} from '../../setup/helpers/connectors-oauth'
import {
  makeIdToken,
  seedGoogleByoAccess,
  useGoogleRuntimeConfig,
} from '../../setup/helpers/google-connections'
import {
  createMemoryExtractionTestDb,
  seedUser,
} from '../../setup/helpers/memory-extraction-db'

const DAY_IN_MS = 24 * 60 * 60 * 1000
const CLIENT_ID = 'acme-client-abcd.apps.googleusercontent.com'
const SECRET = 'acme-client-secret-value-0123456789'
const NEW_CLIENT_ID = 'acme-second-client.apps.googleusercontent.com'
const NEW_SECRET = 'acme-second-secret-value-0123456789'
const OWN_CLIENT_ID = 'bobs-own-client.apps.googleusercontent.com'
const OWN_SECRET = 'bobs-own-secret-value-0123456789'
const CALLBACK = 'https://besidka.com/api/v1/google/organization/callback'
const SEARCH = 'google__gmail_search'
const READ_THREAD = 'google__gmail_read_thread'
const CREATE_DRAFT = 'google__gmail_create_draft'
const BASE = '~~/server/api/v1/organizations/[slug]/google'

const routes = {
  card: () => import(`${BASE}/index.get.ts`),
  save: () => import(`${BASE}/client/index.put.ts`),
  delete: () => import(`${BASE}/client/index.delete.ts`),
  service: () => import(`${BASE}/services/[service]/index.put.ts`),
  tools: () => import(`${BASE}/services/[service]/tools.put.ts`),
  connect: () => import(`${BASE}/connection/index.post.ts`),
  disconnect: () => import(`${BASE}/connection/index.delete.ts`),
  callback: () => import('~~/server/api/v1/google/organization/callback.get'),
  ownCallback: () => import('~~/server/api/v1/google/byo/callback.get'),
  status: () => import('~~/server/api/v1/google/connections/index.get'),
  chatServices: () => {
    return import('~~/server/api/v1/chats/[slug]/google-tools/index.get')
  },
  setChatService: () => {
    return import('~~/server/api/v1/chats/[slug]/google-tools/index.put')
  },
  history: () => {
    return import(
      '~~/server/api/v1/organizations/[slug]/connectors/history.get'
    )
  },
}

interface Person {
  id: number
  name: string
}

interface RequestOptions {
  params?: Record<string, string>
  query?: Record<string, string>
  body?: unknown
  space?: number
  method?: string
}

vi.mock('cloudflare:workers', () => ({ env: {} }))

vi.mock('~~/server/utils/request-public-origin', () => ({
  resolveRequestPublicOrigin: () => 'https://besidka.com',
}))

vi.mock('~~/server/utils/legal/consent', async importOriginal => ({
  ...await importOriginal<typeof import('~~/server/utils/legal/consent')>(),
  requireLegalConsent: async () => undefined,
}))

describe('Google of an organization', () => {
  let testDb: MemoryExtractionTestDb
  let kv: FakeConnectorKv
  let viewer: Person | null
  let alice: Person
  let bob: Person
  let carol: Person
  let eve: Person
  let acme: number
  let other: number
  let logs: unknown[]
  let answers: unknown[]
  let restoreConfig: () => void
  let google: {
    /** Every request with the token or the client that it used. */
    calls: Array<{ path: string, form: URLSearchParams, token: string }>
    grantedScopes: string[] | null
    tokenError: string | null
    /** Something that happens while Google answers the sign-in. */
    onExchange: (() => Promise<unknown>) | null
    onRevoke: (() => Promise<unknown>) | null
  }

  function db() {
    return testDb.db
  }

  async function createPerson(name: string, signedInMinutesAgo = 0) {
    const userId = await seedUser(db())

    await db().update(schema.users)
      .set({ name, email: `${name}@example.test`, twoFactorEnabled: true })
      .where(eq(schema.users.id, userId))
    await db().insert(schema.sessions).values({
      userId,
      token: `token-${userId}`,
      createdAt: new Date(Date.now() - signedInMinutesAgo * 60_000),
      expiresAt: new Date(Date.now() + DAY_IN_MS),
      steppedUpAt: new Date(),
    })
    await db().insert(schema.featureGrants).values({
      userId, flag: 'organizations', effect: 'allow',
    })

    return { id: userId, name }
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
    const method = options.method ?? (body ? 'POST' : 'GET')
    const headers = new Headers({
      'content-type': 'application/json',
      'origin': url.origin,
      'sec-fetch-site': 'same-origin',
      ...options.space === undefined
        ? {}
        : { [SPACE_HEADER]: String(options.space || '') },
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
        res: { setHeader: vi.fn(), getHeader: vi.fn(), end: vi.fn() },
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
      if (!key.startsWith('google:oauth:')) {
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

  function json(body: unknown, status = 200) {
    return new Response(JSON.stringify(body), {
      status, headers: { 'content-type': 'application/json' },
    })
  }

  /**
   * Google with one mailbox for each account. The code is the name of the
   * person who signs in, and a token opens only the mailbox it was made for.
   */
  function useGoogle() {
    google = {
      calls: [], grantedScopes: null, tokenError: null, onExchange: null,
      onRevoke: null,
    }

    vi.stubGlobal('fetch', async (
      input: string | URL,
      init: RequestInit = {},
    ) => {
      const url = new URL(String(input))
      const form = new URLSearchParams(String(init.body ?? ''))
      const token = new Headers(init.headers).get('authorization')
        ?.replace('Bearer ', '') ?? ''

      google.calls.push({ path: url.pathname, form, token })

      if (url.pathname === '/token') {
        const clientId = form.get('client_id')!

        if (google.tokenError) {
          return json({ error: google.tokenError }, 400)
        }

        if (form.get('grant_type') === 'refresh_token') {
          return json({
            access_token: form.get('refresh_token')!
              .replace('refresh', 'access'),
            expires_in: 3599,
            token_type: 'Bearer',
            scope: '',
          })
        }

        const name = form.get('code')!

        await google.onExchange?.()

        return json({
          access_token: `access|${name}|${clientId}`,
          refresh_token: `refresh|${name}|${clientId}`,
          expires_in: 3599,
          token_type: 'Bearer',
          scope: (google.grantedScopes ?? Object.values(GOOGLE_SCOPES))
            .join(' '),
          id_token: makeIdToken({
            aud: clientId, sub: `subject-${name}`, email: `${name}@acme.test`,
          }),
        })
      }

      if (url.pathname === '/revoke') {
        await google.onRevoke?.()

        return json({})
      }

      const [, name] = token.split('|')

      if (!name) {
        return json({ error: { code: 401 } }, 401)
      }

      if (url.pathname.endsWith('/threads')) {
        return json({ threads: [{ id: `t${name}` }] })
      }

      return json({
        id: `t${name}`,
        messages: [{
          id: `m${name}`,
          threadId: `t${name}`,
          internalDate: '1798000000000',
          snippet: '',
          payload: {
            mimeType: 'text/plain',
            headers: [
              { name: 'Subject', value: `Mail of ${name}` },
              { name: 'From', value: 'someone@example.test' },
            ],
            body: { data: '' },
          },
        }],
      })
    })
  }

  function saveClient(
    body = { clientId: CLIENT_ID, clientSecret: SECRET },
    person: Person | null = alice,
  ) {
    return request(person, 'save', { body })
  }

  async function setService(service: string, isOn = true) {
    const { status } = await request(alice, 'service', {
      params: { service }, body: { isOn },
    })

    expect(status).toBe(200)
  }

  async function setRule(name: string, rule: string, service = 'gmail') {
    return await request(alice, 'tools', {
      params: { service }, body: { tools: [{ name, rule }] },
    })
  }

  async function startSignIn(person: Person, slug = 'acme') {
    const { status, payload } = await request(person, 'connect', {
      params: { slug }, body: { returnTo: '/chats/connectors' },
    })

    expect(status, JSON.stringify(payload)).toBe(200)

    return new URL(payload.authorizationUrl)
  }

  async function finishSignIn(
    person: Person,
    url: URL,
    route: 'callback' | 'ownCallback' = 'callback',
  ): Promise<string> {
    const { event } = await request(person, route, {
      query: { code: person.name, state: url.searchParams.get('state')! },
    })

    return String(event.res.headers.get('location')
      ?? event.node.res.setHeader.mock.calls.find(([name]: [string]) => {
        return name.toLowerCase() === 'location'
      })?.[1])
  }

  async function connect(person: Person, slug = 'acme') {
    const location = await finishSignIn(
      person,
      await startSignIn(person, slug),
    )

    expect(location).toBe('/chats/connectors?google-organization=connected')
  }

  async function openGmail() {
    await saveClient()
    await setService('gmail')
  }

  async function connectionsOf(person: Person) {
    const rows = await db().select().from(schema.googleConnections)
      .where(eq(schema.googleConnections.userId, person.id))

    return rows.map(row => row.clientMode).sort()
  }

  /** The tools of one message in the space, as the chat route builds them. */
  async function send(person: Person, organizationId: number | null) {
    const { buildGoogleSendToolCandidates } = await import(
      '~~/server/utils/tool-approval/google-send-candidates'
    )

    const [chat] = await db().insert(schema.chats)
      .values({
        userId: person.id, organizationId, slug: crypto.randomUUID(),
      })
      .returning({ id: schema.chats.id })

    return await buildGoogleSendToolCandidates({
      userId: person.id,
      organizationId,
      chatPublicId: String(chat!.id),
      driveActive: true,
      byoActive: true,
      gmailActive: true,
      calendarActive: true,
      priorParts: [] as UIMessage['parts'],
      logger: { set: (values: unknown) => logs.push(values) },
    })
  }

  async function run(
    built: Awaited<ReturnType<typeof send>>,
    toolName: string,
    input: unknown,
  ): Promise<string> {
    const tool = built.tools[toolName] as unknown as {
      execute: (
        input: unknown,
        options: { toolCallId: string },
      ) => Promise<unknown>
    }

    try {
      return JSON.stringify(
        await tool.execute(input, { toolCallId: 'call-1' }),
      )
    } catch (exception) {
      return (exception as Error).message
    }
  }

  async function searchMail(person: Person, organizationId: number | null) {
    return await run(
      await send(person, organizationId),
      SEARCH,
      { query: 'in:inbox' },
    )
  }

  async function givePersonalGoogle(person: Person) {
    const { saveGoogleConnection } = await import(
      '~~/server/utils/google/tokens'
    )

    await seedGoogleByoAccess(db(), person.id, {
      admin: false, grant: true, calendar: true,
    })
    await db().insert(schema.keys).values({
      userId: person.id,
      provider: 'google-oauth-client',
      apiKey: fakeEncrypt(JSON.stringify({
        clientId: OWN_CLIENT_ID, clientSecret: OWN_SECRET,
      })),
    })

    for (const clientMode of ['besidka', 'byo'] as const) {
      await saveGoogleConnection(db(), {
        userId: person.id,
        clientMode,
        subject: `subject-private-${person.name}`,
        email: `private-${person.name}@example.test`,
        scopes: Object.values(GOOGLE_SCOPES),
        accessToken: `access|private-${person.name}|${clientMode}`,
        accessTokenExpiresAt: new Date(Date.now() + 3_600_000),
        refreshToken: `refresh|private-${person.name}|${clientMode}`,
      })
    }
  }

  function revoked() {
    return google.calls.filter(({ path }) => path === '/revoke')
      .map(({ form }) => form.get('token'))
  }

  function usedTokens() {
    return google.calls.map(({ token }) => token).filter(Boolean)
  }

  beforeEach(async () => {
    testDb = createMemoryExtractionTestDb()
    kv = createFakeConnectorKv()
    logs = []
    answers = []
    restoreConfig = await useGoogleRuntimeConfig()
    vi.stubGlobal('useDb', () => testDb.db)
    vi.stubGlobal('useKV', () => kv)
    vi.stubGlobal('useFileStorage', () => ({ delete: async () => undefined }))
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
    bob = await createPerson('bob')
    carol = await createPerson('carol')
    eve = await createPerson('eve')
    acme = await createOrganization('acme', [
      [alice, 'owner'], [bob, 'member'], [carol, 'member'],
    ])
    other = await createOrganization('other', [
      [eve, 'owner'], [bob, 'member'],
    ])
    useGoogle()
  })

  afterEach(() => {
    restoreConfig()
    testDb.close()
    vi.unstubAllGlobals()
  })

  describe('the client', () => {
    it('is saved by an owner or admin, with everything off', async () => {
      expect((await saveClient(undefined, null)).status).toBe(401)
      expect((await saveClient(undefined, bob)).status).toBe(403)
      expect((await saveClient(undefined, eve)).status).toBe(404)
      expect((await saveClient()).status).toBe(200)

      const { payload } = await request<OrganizationGooglePayload>(
        alice,
        'card',
      )

      expect(payload).toEqual({
        client: {
          clientId: CLIENT_ID,
          services: { drive: false, gmail: false, calendar: false },
          toolRules: {},
          isRejected: false,
          connectedMembers: 0,
        },
        redirectUri: CALLBACK,
        available: { drive: true, gmail: true, calendar: true },
        isGoogleOff: false,
      })
      expect((await request(bob, 'connect', { body: {} })).status).toBe(403)
      expect((await request(bob, 'card')).status).toBe(403)
    })

    it('must be a web client of Google, and not Besidka\'s own', async () => {
      const { useRuntimeConfig } = await import('#app/nuxt')
      const besidka = useRuntimeConfig() as unknown as Record<string, string>

      for (const body of [
        { clientId: 'acme', clientSecret: SECRET },
        { clientId: CLIENT_ID, clientSecret: 'short' },
        { clientId: besidka.googleClientId!, clientSecret: SECRET },
      ]) {
        const { status, payload } = await saveClient(body)

        expect(status).toBe(400)
        expect(JSON.stringify(payload)).not.toContain(SECRET)
      }
    })

    it('keeps the secret in one encrypted place', async () => {
      await openGmail()

      const url = await startSignIn(bob)
      const pending = [...kv.values.values()]
        .map(value => fakeDecrypt(value)).join()

      expect(url.toString()).not.toContain(SECRET)
      expect(pending).toContain('organization:')
      expect(pending).not.toContain(SECRET)
      await finishSignIn(bob, url)
      await request(alice, 'card')
      await request(alice, 'history')
      await request(bob, 'status', { space: acme })

      const [stored] = await db().select()
        .from(schema.organizationGoogleClients)

      expect(stored!.clientSecretEncrypted).not.toContain(SECRET)
      expect(JSON.stringify([answers, logs])).not.toContain(SECRET)
      expect(google.calls.filter(({ form }) => {
        return form.toString().includes(SECRET)
      }).map(({ path }) => path)).toEqual(['/token'])
    })

    it('writes each change to the history', async () => {
      await openGmail()
      await setRule(SEARCH, 'off')
      await saveClient()
      await request(alice, 'delete', { method: 'DELETE' })

      const { payload } = await request(alice, 'history')

      expect(payload.events.map((event: any) => {
        return [event.action, event.subject, event.toolName].filter(Boolean)
      })).toEqual([
        ['app-deleted', 'Google'],
        ['app-replaced', 'Google'],
        ['tools-off', 'Gmail', SEARCH],
        ['connector-on', 'Gmail'],
        ['app-saved', 'Google'],
      ])
    })

    it('needs a saved client before a service can be on', async () => {
      expect((await request(alice, 'service', {
        params: { service: 'gmail' }, body: { isOn: true },
      })).status).toBe(409)
      expect((await setRule(SEARCH, 'off')).status).toBe(409)
      await saveClient()
      expect((await request(alice, 'service', {
        params: { service: 'photos' }, body: { isOn: true },
      })).status).toBe(404)
      expect((await setRule('google__drive_search', 'off')).status).toBe(400)
      expect((await setRule('google__drive_save_file', 'allow', 'drive'))
        .status).toBe(400)
    })
  })

  describe('a member', () => {
    it('connects with one click and sees only their own mail', async () => {
      await openGmail()

      const url = await startSignIn(bob)

      expect(url.searchParams.get('client_id')).toBe(CLIENT_ID)
      expect(url.searchParams.get('redirect_uri')).toBe(CALLBACK)
      expect(url.searchParams.get('code_challenge_method')).toBe('S256')
      expect(url.searchParams.get('scope')!.split(' ')).toEqual(
        expect.arrayContaining([
          GOOGLE_SCOPES.gmailReadonly, GOOGLE_SCOPES.gmailCompose,
        ]),
      )
      expect(url.searchParams.get('scope')).not.toContain('drive')
      expect(url.searchParams.get('scope')).not.toContain('calendar')
      expect(await finishSignIn(bob, url)).toContain('=connected')
      await connect(carol)

      const mailOfBob = await searchMail(bob, acme)
      const mailOfCarol = await searchMail(carol, acme)

      expect(mailOfBob).toContain('Mail of bob')
      expect(mailOfBob).not.toContain('Mail of carol')
      expect(mailOfCarol).toContain('Mail of carol')
      expect(mailOfCarol).not.toContain('Mail of bob')
      expect((await send(alice, acme)).tools).toEqual({})

      const { payload } = await request<OrganizationGooglePayload>(
        alice,
        'card',
      )

      expect(payload.client!.connectedMembers).toBe(2)
      expect(JSON.stringify(payload)).not.toContain('bob')
    })

    it('sees the connection only in that space', async () => {
      await openGmail()
      await connect(bob)
      await givePersonalGoogle(bob)

      const inAcme = await request<GoogleConnectionStatusResponse>(
        bob, 'status', { space: acme },
      )
      const inPersonal = await request<GoogleConnectionStatusResponse>(
        bob, 'status', { space: 0 },
      )
      const inOther = await request<GoogleConnectionStatusResponse>(
        bob, 'status', { space: other },
      )

      expect(inAcme.payload).toMatchObject({
        connection: null,
        byo: null,
        organization: {
          organizationName: 'acme',
          canUse: true,
          connection: { email: 'bob@acme.test', status: 'active' },
        },
      })
      expect(JSON.stringify(inAcme.payload)).not.toContain('private-bob')
      expect(inPersonal.payload.organization).toBeNull()
      expect(inPersonal.payload.connection?.email)
        .toBe('private-bob@example.test')
      expect(JSON.stringify(inPersonal.payload)).not.toContain('acme')
      expect(inOther.payload).toMatchObject({
        connection: null, byo: null, organization: null,
      })
    })

    it('signs in again first when the last sign-in is old', async () => {
      await openGmail()
      await db().update(schema.sessions)
        .set({ createdAt: new Date(Date.now() - 11 * 60_000) })
        .where(eq(schema.sessions.userId, bob.id))

      expect((await request(bob, 'connect', { body: {} })).status).toBe(403)
    })

    it('cannot use the client of an organization they are not in', async () => {
      await openGmail()

      expect((await request(eve, 'connect', { body: {} })).status).toBe(404)

      const { resolveGoogleClient } = await import(
        '~~/server/utils/google/client'
      )

      await expect(resolveGoogleClient(toOrganizationGoogleMode(acme), {
        db: db() as never, userId: eve.id,
      })).rejects.toMatchObject({ status: 403 })
    })

    it('ends the connection alone, and Google hears it', async () => {
      await openGmail()
      await connect(bob)
      await connect(carol)

      expect((await request(bob, 'disconnect', { method: 'DELETE' })).payload)
        .toEqual({ disconnected: true, revoked: true })
      expect(revoked()).toEqual([`refresh|bob|${CLIENT_ID}`])
      expect(await connectionsOf(bob)).toEqual([])
      expect(await connectionsOf(carol)).toHaveLength(1)
      expect((await request(bob, 'disconnect', { method: 'DELETE' })).status)
        .toBe(404)
    })

    it('keeps what Google gave when it is not everything', async () => {
      await openGmail()
      google.grantedScopes = [GOOGLE_SCOPES.gmailReadonly]

      expect(await finishSignIn(bob, await startSignIn(bob)))
        .toContain('google-organization=partial')

      const { tools } = await send(bob, acme)

      expect(Object.keys(tools)).toContain(SEARCH)
      expect(Object.keys(tools)).not.toContain(CREATE_DRAFT)
    })
  })

  describe('the border between the spaces', () => {
    beforeEach(async () => {
      await openGmail()
      await setService('drive')
      await setService('calendar')
      await connect(bob)
    })

    it('never uses the client of the organization in the personal space',
      async () => {
        google.calls = []

        expect((await send(bob, null)).tools).toEqual({})

        await givePersonalGoogle(bob)

        const personal = await send(bob, null)

        expect(await run(personal, SEARCH, { query: 'in:inbox' }))
          .toContain('Mail of private-bob')
        expect(usedTokens().length).toBeGreaterThan(0)
        expect(usedTokens().join()).not.toContain(CLIENT_ID)
      })

    it('never uses personal Google in the space of the organization',
      async () => {
        await givePersonalGoogle(bob)
        await givePersonalGoogle(carol)
        google.calls = []

        const inAcme = await send(bob, acme)

        expect(await run(inAcme, SEARCH, { query: 'in:inbox' }))
          .toContain('Mail of bob')
        expect(usedTokens().join()).not.toContain('private')
        expect(Object.keys(inAcme.tools).sort()).toEqual(
          ORGANIZATION_GOOGLE_TOOLS.map(({ name }) => name).sort(),
        )
        expect((await send(carol, acme)).tools).toEqual({})
        expect((await send(bob, other)).tools).toEqual({})
      })

    it('gives a token for a mode only to that mode', async () => {
      const { getGoogleAccessToken } = await import(
        '~~/server/utils/google/tokens'
      )
      const dependencies = {
        db: db() as never, kv: kv as never, logger: { set() {} },
      }
      const token = (clientMode: any, toolName?: string) => {
        return getGoogleAccessToken(
          { userId: bob.id, clientMode, toolName },
          dependencies,
        )
      }

      expect(await token('besidka')).toEqual({ status: 'not_connected' })
      await expect(token('byo')).rejects.toMatchObject({ status: 404 })
      await expect(token(toOrganizationGoogleMode(other), SEARCH))
        .rejects.toMatchObject({ status: 403 })
      await expect(token(toOrganizationGoogleMode(acme)))
        .rejects.toMatchObject({ status: 403 })
      expect(await token(toOrganizationGoogleMode(acme), SEARCH))
        .toMatchObject({ status: 'ok' })
    })

    it('refuses a sign-in that comes back on the other address', async () => {
      await givePersonalGoogle(carol)

      const url = await startSignIn(carol)

      expect(await finishSignIn(carol, url, 'ownCallback'))
        .toContain('google-byo=error')
      expect(await connectionsOf(carol)).toEqual(['besidka', 'byo'])
      expect(await finishSignIn(carol, url)).toContain('=expired')
    })

    it('refuses a sign-in that another member started', async () => {
      const url = await startSignIn(carol)

      expect(await finishSignIn(bob, url)).toContain('=error')
      expect(await connectionsOf(carol)).toEqual([])
    })

    it('has a connection of its own for each organization', async () => {
      await request(eve, 'save', {
        params: { slug: 'other' },
        body: { clientId: NEW_CLIENT_ID, clientSecret: NEW_SECRET },
      })
      await request(eve, 'service', {
        params: { slug: 'other', service: 'gmail' }, body: { isOn: true },
      })
      await connect(bob, 'other')
      google.calls = []
      await searchMail(bob, other)

      expect(await connectionsOf(bob)).toEqual([
        `organization:${acme}`, `organization:${other}`,
      ].sort())
      expect(new Set(usedTokens()))
        .toEqual(new Set([`access|bob|${NEW_CLIENT_ID}`]))
    })
  })

  describe('the rules of the admin', () => {
    beforeEach(async () => {
      await openGmail()
      await connect(bob)
    })

    it('take a tool away at once, also in a message that runs', async () => {
      const running = await send(bob, acme)

      expect((await setRule(SEARCH, 'off')).status).toBe(200)
      google.calls = []

      expect(await run(running, SEARCH, { query: 'in:inbox' }))
        .toContain('turned off this tool')
      expect(google.calls).toEqual([])

      const next = await send(bob, acme)

      expect(Object.keys(next.tools)).not.toContain(SEARCH)
      expect(Object.keys(next.tools)).toContain(READ_THREAD)
    })

    it('make a tool ask every time', async () => {
      await setRule(SEARCH, 'ask')

      const { entries } = await send(bob, acme)

      expect(entries.get(SEARCH)!.descriptor.asksEveryTime).toBe(true)
      expect(entries.get(READ_THREAD)!.descriptor.asksEveryTime)
        .not.toBe(true)
    })

    it('leave a personal Block, and no personal Always allow', async () => {
      await db().insert(schema.besidkaToolPermissions).values([
        { userId: bob.id, toolName: SEARCH, mode: 'allow' },
        { userId: bob.id, toolName: READ_THREAD, mode: 'blocked' },
      ])

      const { tools, entries } = await send(bob, acme)

      expect(entries.get(SEARCH)!.permissionMode).not.toBe('allow')
      expect(Object.keys(tools)).not.toContain(READ_THREAD)
    })

    it('turn a service off for everybody', async () => {
      const running = await send(bob, acme)

      await setService('gmail', false)

      expect((await send(bob, acme)).tools).toEqual({})
      expect(await run(running, SEARCH, { query: 'in:inbox' }))
        .toContain('turned off this tool')
    })

    it('stop with Google off on the Features page, or a suspension',
      async () => {
        for (const change of [
          { featureRules: { google: 'off' } },
          { featureRules: null, siteFeatureRules: { google: 'off' } },
          { siteFeatureRules: null, suspendedAt: new Date() },
        ] as const) {
          await db().update(schema.organizations).set(change as never)
            .where(eq(schema.organizations.id, acme))
          expect((await send(bob, acme)).tools).toEqual({})
        }

        expect((await request(bob, 'disconnect', { method: 'DELETE' }))
          .status).toBe(200)
      })
  })

  it('has the switches of a chat only for the services of its space', async (
  ) => {
    await openGmail()
    await connect(bob)

    const slug = '01ARZ3NDEKTSV4RRFFQ69G5FAV'

    await db().insert(schema.chats)
      .values({ userId: bob.id, organizationId: acme, slug })

    const set = (person: Person) => {
      return request(person, 'setChatService', {
        params: { slug },
        body: { service: 'gmail', enabled: false },
        method: 'PUT',
      })
    }

    expect((await request(bob, 'chatServices', { params: { slug } })).status)
      .toBe(200)
    expect((await set(carol)).status).toBe(404)
    expect((await set(bob)).status).toBe(200)
    await db().update(schema.organizations)
      .set({ featureRules: { google: 'off' } } as never)
      .where(eq(schema.organizations.id, acme))
    expect((await set(bob)).status).toBe(403)
  })

  describe('the end of access', () => {
    beforeEach(async () => {
      await openGmail()
      await connect(bob)
      await connect(carol)
    })

    it('comes at once for a member who left', async () => {
      const running = await send(bob, acme)

      await db().delete(schema.organizationMembers).where(and(
        eq(schema.organizationMembers.userId, bob.id),
        eq(schema.organizationMembers.organizationId, acme),
      ))
      google.calls = []

      expect(await run(running, SEARCH, { query: 'in:inbox' }))
        .toContain('not a member')
      expect((await send(bob, acme)).tools).toEqual({})
      expect(google.calls).toEqual([])

      const { endOrganizationAccess } = await import(
        '~~/server/utils/organizations/end-work'
      )

      await endOrganizationAccess(
        db() as never,
        { userId: bob.id, organizationId: acme },
        { set: () => {} },
      )
      expect(await connectionsOf(bob)).toEqual([])
      expect(await connectionsOf(carol)).toHaveLength(1)
      expect(revoked()).toEqual([`refresh|bob|${CLIENT_ID}`])
    })

    it.each([
      ['replaced', () => saveClient({
        clientId: NEW_CLIENT_ID, clientSecret: NEW_SECRET,
      })],
      ['saved again', () => saveClient()],
      ['deleted', () => request(alice, 'delete', { method: 'DELETE' })],
    ])('comes for everybody when the client is %s', async (_label, act) => {
      await givePersonalGoogle(bob)

      const running = await send(bob, acme)

      google.calls = []
      expect((await act()).status).toBe(200)
      expect(revoked().sort()).toEqual([
        `refresh|bob|${CLIENT_ID}`, `refresh|carol|${CLIENT_ID}`,
      ])
      expect(await connectionsOf(bob)).toEqual(['besidka', 'byo'])
      expect(await connectionsOf(carol)).toEqual([])
      google.calls = []
      expect(await run(running, SEARCH, { query: 'in:inbox' }))
        .not.toContain('Mail of')
      expect(google.calls).toEqual([])
    })

    it('does not wait for the rows of the old client to go', async () => {
      await db().update(schema.organizationGoogleClients)
        .set({ revision: 'another' })
      google.calls = []

      const { tools, expiredClients } = await send(bob, acme)

      expect(tools).toEqual({})
      expect(expiredClients).toEqual(['organization'])

      const { payload } = await request<GoogleConnectionStatusResponse>(
        bob, 'status', { space: acme },
      )

      expect(payload.organization!.connection!.status).toBe('needs_reauth')
    })

    it('refuses a sign-in that began with the old client', async () => {
      const url = await startSignIn(alice)

      await saveClient({ clientId: NEW_CLIENT_ID, clientSecret: NEW_SECRET })
      await finishSignIn(alice, url)

      const rows = await db().select().from(schema.googleConnections)
        .where(eq(schema.googleConnections.userId, alice.id))
      const [client] = await db().select()
        .from(schema.organizationGoogleClients)

      for (const row of rows) {
        expect(row.organizationClientRevision).toBe(client!.revision)
      }
    })

    it.each([
      ['another client', () => db().update(schema.organizationGoogleClients)
        .set({ revision: 'another' })],
      ['no client', () => db().delete(schema.organizationGoogleClients)],
      ['the end of the membership', () => {
        return db().delete(schema.organizationMembers)
          .where(eq(schema.organizationMembers.role, 'admin'))
      }],
    ])('refuses a sign-in that meets %s halfway', async (_label, act) => {
      const adam = await createPerson('adam')

      await db().insert(schema.organizationMembers).values({
        organizationId: acme, userId: adam.id, role: 'admin',
      })
      google.onExchange = async () => await act()

      expect(await finishSignIn(adam, await startSignIn(adam)))
        .toContain('google-organization=error')
      expect(await connectionsOf(adam)).toEqual([])
      expect(revoked()).toContain(`refresh|adam|${CLIENT_ID}`)
    })

    it('is finished by the hourly sweep, which leaves the rest', async () => {
      await givePersonalGoogle(bob)
      await db().delete(schema.organizationMembers).where(and(
        eq(schema.organizationMembers.userId, bob.id),
        eq(schema.organizationMembers.organizationId, acme),
      ))

      const { endOrganizationGoogleConnections } = await import(
        '~~/server/utils/google/organization-connections'
      )

      google.calls = []
      await endOrganizationGoogleConnections(
        db() as never,
        { isStrandedOnly: true },
        { set: () => {} },
      )

      expect(await connectionsOf(bob)).toEqual(['besidka', 'byo'])
      expect(await connectionsOf(carol)).toEqual([`organization:${acme}`])
      expect(revoked()).toEqual([`refresh|bob|${CLIENT_ID}`])
    })

    it('keeps what a member connected while the old ones end', async () => {
      await saveClient({ clientId: NEW_CLIENT_ID, clientSecret: NEW_SECRET })
      await connect(bob)
      await connect(carol)

      const [client] = await db().select()
        .from(schema.organizationGoogleClients)

      await db().update(schema.googleConnections)
        .set({ organizationClientRevision: 'the old client' })
      await db().update(schema.googleConnections)
        .set({ updatedAt: new Date(0) })
        .where(eq(schema.googleConnections.userId, bob.id))

      const { endOrganizationGoogleConnections } = await import(
        '~~/server/utils/google/organization-connections'
      )

      google.calls = []
      google.onRevoke = async () => {
        await db().update(schema.googleConnections)
          .set({ organizationClientRevision: client!.revision })
          .where(eq(schema.googleConnections.userId, carol.id))
      }
      await endOrganizationGoogleConnections(
        db() as never,
        { organizationId: acme },
        { set: () => {} },
      )

      expect(await connectionsOf(bob)).toEqual([])
      expect(await connectionsOf(carol)).toEqual([`organization:${acme}`])
      expect(revoked()).toEqual([`refresh|bob|${NEW_CLIENT_ID}`])
    })
  })

  async function isRejected(): Promise<boolean> {
    const { payload } = await request<OrganizationGooglePayload>(
      alice,
      'card',
    )

    return payload.client!.isRejected
  }

  it('tells the admins when Google refuses the client', async () => {
    await openGmail()
    await connect(bob)
    await db().update(schema.googleConnections)
      .set({ accessTokenExpiresAt: new Date(0) })
    google.tokenError = 'invalid_client'

    const answer = await searchMail(bob, acme)

    expect(answer).toContain('Ask an owner or admin of the organization')
    expect(answer).not.toContain('Try again')
    expect(await isRejected()).toBe(true)
    google.tokenError = null
    expect(await searchMail(bob, acme)).toContain('Mail of bob')
    expect(await isRejected()).toBe(false)
  })

  it('tells them at the first sign-in when the secret is wrong', async () => {
    await openGmail()
    google.tokenError = 'invalid_client'

    expect(await finishSignIn(bob, await startSignIn(bob, 'acme')))
      .toBe('/chats/connectors?google-organization=error')
    expect(await connectionsOf(bob)).toEqual([])
    expect(await isRejected()).toBe(true)

    google.tokenError = 'invalid_grant'
    await finishSignIn(bob, await startSignIn(bob, 'acme'))
    expect(await isRejected()).toBe(true)

    google.tokenError = null
    await connect(bob)
    expect(await isRejected()).toBe(false)

    google.tokenError = 'invalid_grant'
    await finishSignIn(carol, await startSignIn(carol, 'acme'))
    expect(await isRejected()).toBe(false)
  })
})
