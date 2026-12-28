import type { OrganizationRole } from '#shared/utils/organizations'
import type {
  MemoryExtractionTestDb,
} from '../../setup/helpers/memory-extraction-db'
import { and, eq } from 'drizzle-orm'
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import { SPACE_HEADER } from '#shared/utils/spaces'
import * as schema from '~~/server/db/schema'
import { purgeUserData } from '~~/server/utils/account/purge-user-data'
import { encodeArtifactId } from '~~/server/utils/artifacts/store'
import {
  deleteChatMessage,
  moveChatsToProject,
} from '~~/server/utils/chats/lifecycle'
import { endOrganizationAccess } from '~~/server/utils/organizations/end-work'
import { setProjectAudience } from '~~/server/utils/projects/sharing'
import {
  deleteOrphanedSpaceShares,
} from '~~/server/utils/space-shares/cleanup'
import {
  readShareableChat,
  replaceSnapshot,
} from '~~/server/utils/space-shares/snapshot'
import {
  createMemoryExtractionTestDb,
  seedChat,
  seedMessage,
  seedProject,
  seedUser,
} from '../../setup/helpers/memory-extraction-db'

const DAY_IN_MS = 24 * 60 * 60 * 1000
const SHOWN = 'The shown answer'
const LATER = 'Written after sharing'
const TOOL_SECRET = 'A row from the connector'

interface Person {
  id: number
  email: string
}

const routes = {
  sharing: () => import('~~/server/api/v1/chats/[slug]/space-share/index.get'),
  share: () => import('~~/server/api/v1/chats/[slug]/space-share/index.put'),
  stop: () => import('~~/server/api/v1/chats/[slug]/space-share/index.delete'),
  update: () => import('~~/server/api/v1/chats/[slug]/space-share/update.post'),
  removePerson: () => {
    return import(
      '~~/server/api/v1/chats/[slug]/space-share/people/[personId].delete'
    )
  },
  list: () => import('~~/server/api/v1/space-shares/index.get'),
  read: () => import('~~/server/api/v1/space-shares/[slug]/index.get'),
  copy: () => import('~~/server/api/v1/space-shares/[slug]/copy.post'),
  artifact: () => {
    return import(
      '~~/server/api/v1/space-shares/[slug]/artifacts/[artifactId]/versions/'
      + '[version].get'
    )
  },
  chat: () => import('~~/server/api/v1/chats/[slug]/index.get'),
  file: () => import('~~/server/routes/files/[key].get'),
}

type RouteName = keyof typeof routes

const artifactFeature = vi.fn()

vi.mock('~~/server/utils/features/guards', async importOriginal => ({
  ...await importOriginal<object>(),
  requireFeature: (...input: unknown[]) => artifactFeature(...input),
}))

vi.mock('~~/server/utils/artifacts/blob-store', () => ({
  useArtifactBlobStore: () => ({
    get: async (key: string) => ({
      text: async () => `<p>${key}</p>`,
      arrayBuffer: async () => new TextEncoder().encode(`<p>${key}</p>`).buffer,
    }),
  }),
}))

describe('chats shared inside an organization', () => {
  let testDb: MemoryExtractionTestDb
  let previousCi: string | undefined
  let kvValues: Map<string, string>
  let viewer: Person | null
  let alice: Person
  let bob: Person
  let carol: Person
  let dave: Person
  let eve: Person
  let acme: number
  let other: number
  let projectId: string
  let chat: { id: string, slug: string }
  let clock: number

  function db() {
    return testDb.db
  }

  async function createPerson(name: string): Promise<Person> {
    const id = await seedUser(db())
    const email = `${name}@example.test`

    await db().update(schema.users)
      .set({ name, email, twoFactorEnabled: true })
      .where(eq(schema.users.id, id))
    await db().insert(schema.sessions).values({
      userId: id,
      token: `token-${id}`,
      expiresAt: new Date(Date.now() + DAY_IN_MS),
      steppedUpAt: new Date(),
    })
    await db().insert(schema.featureGrants).values({
      userId: id, flag: 'organizations', effect: 'allow',
    })

    return { id, email }
  }

  async function join(
    person: Person,
    organizationId: number,
    role: OrganizationRole = 'member',
  ) {
    await db().insert(schema.organizationMembers).values({
      organizationId, userId: person.id, role,
    })
  }

  async function createOrganization(
    slug: string,
    members: [Person, OrganizationRole][],
  ): Promise<number> {
    const [organization] = await db().insert(schema.organizations)
      .values({ name: slug, slug })
      .returning()

    for (const [person, role] of members) {
      await join(person, organization!.id, role)
    }

    return organization!.id
  }

  /** What the plugin does when a member leaves or is removed. */
  async function leave(person: Person, organizationId: number) {
    await db().delete(schema.organizationMembers).where(and(
      eq(schema.organizationMembers.organizationId, organizationId),
      eq(schema.organizationMembers.userId, person.id),
    ))
    await endOrganizationAccess(
      db(),
      { userId: person.id, organizationId },
      { set: vi.fn() } as never,
    )
  }

  async function request(
    person: Person | null,
    route: RouteName,
    options: {
      params?: Record<string, string>
      space?: number
      query?: string
      body?: unknown
    } = {},
  ): Promise<{ status: number, payload: any }> {
    viewer = person
    kvValues.clear()

    const url = new URL(`https://besidka.com/${options.query ?? ''}`)
    const headers = new Headers({ 'content-type': 'application/json' })
    const body = options.body === undefined
      ? undefined
      : JSON.stringify(options.body)
    const method = body ? 'POST' : 'GET'

    if (options.space !== undefined) {
      headers.set(SPACE_HEADER, String(options.space))
    }

    const event = {
      method,
      context: {
        params: { slug: chat.slug, ...options.params },
        log: { set: vi.fn() },
      },
      path: `${url.pathname}${url.search}`,
      url,
      headers,
      req: new Request(url, { method, headers, body }),
      res: { headers: new Headers() },
      node: {
        req: { headers: Object.fromEntries(headers), method },
        res: { setHeader: vi.fn() },
      },
      waitUntil: vi.fn(),
    }
    const handler = (await routes[route]()).default as unknown as (
      input: unknown,
    ) => Promise<unknown>

    vi.stubGlobal('useEvent', () => event)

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

  async function say(
    role: 'user' | 'assistant',
    parts: unknown[],
    publicId: string,
    chatId = chat.id,
  ) {
    clock += 1000
    await seedMessage(db(), chatId, role, parts, new Date(clock), { publicId })
  }

  async function share(
    audience: 'people' | 'project' | 'organization',
    rest: Record<string, unknown> = {},
  ): Promise<string> {
    const { status, payload } = await request(alice, 'share', {
      body: { audience, showFiles: false, ...rest },
    })

    expect([status, payload.message]).toEqual([200, undefined])

    return payload.share.slug
  }

  async function read(person: Person | null, slug: string) {
    return await request(person, 'read', { params: { slug } })
  }

  async function openTo(slug: string): Promise<string[]> {
    const open: string[] = []

    for (const [name, person] of Object.entries({
      alice, bob, carol, dave, eve,
    })) {
      const { status, payload } = await read(person, slug)

      if (status === 200) {
        open.push(name)
        continue
      }

      expect(status).toBe(404)
      expect(JSON.stringify(payload)).not.toContain(SHOWN)
    }

    return open
  }

  async function titles(
    person: Person,
    list: 'with-me' | 'by-me' = 'with-me',
    options: { space?: number, projectId?: string } = {},
  ): Promise<string[]> {
    const { status, payload } = await request(person, 'list', {
      space: options.space ?? acme,
      query: `?list=${list}${options.projectId
        ? `&projectId=${options.projectId}`
        : ''}`,
    })

    expect(status).toBe(200)

    return payload.items.map((item: any) => item.title)
  }

  /** D1 counts the rows of a delete in `meta`, better-sqlite3 beside it. */
  function countDeletesLikeD1() {
    const deleteFrom = db().delete.bind(db())

    vi.spyOn(db(), 'delete').mockImplementation(((table: any) => {
      const query = deleteFrom(table) as any
      const then = query.then.bind(query)

      query.then = (resolve: any, reject: any) => then((result: any) => {
        return resolve(Array.isArray(result)
          ? result
          : { ...result, meta: { changes: result.changes } })
      }, reject)

      return query
    }) as never)
  }

  /** Runs `step` after the request has read the chat, before it writes. */
  function beforeNextBatch(step: () => Promise<unknown>) {
    const batch = db().batch.bind(db())

    vi.spyOn(db(), 'batch').mockImplementationOnce((async (queries: any) => {
      await step()

      return await batch(queries)
    }) as never)
  }

  async function count(table: any): Promise<number> {
    return (await db().select().from(table)).length
  }

  async function addFile(
    userId: number,
    values: Partial<typeof schema.files.$inferInsert> = {},
  ) {
    const storageKey = `key-${Math.random().toString(36).slice(2)}.png`
    const [file] = await db().insert(schema.files).values({
      userId,
      organizationId: acme,
      storageKey,
      name: 'Budget.png',
      size: 3,
      type: 'image/png',
      ...values,
    }).returning()

    return file!
  }

  beforeEach(async () => {
    previousCi = process.env.CI
    process.env.CI = ''
    artifactFeature.mockReset()
    clock = new Date('2026-12-01T10:00:00.000Z').getTime()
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
      list: async () => ({ keys: [], list_complete: true }),
    }))
    vi.stubGlobal('useFileStorage', () => ({
      get: async () => ({ body: 'bytes' }),
      list: async () => ({ objects: [], truncated: false }),
      delete: async () => {},
    }))
    vi.stubGlobal('useUserSession', async () => {
      return viewer
        ? {
          user: { id: String(viewer.id), email: viewer.email },
          session: {
            token: `token-${viewer.id}`, activeOrganizationId: null,
          },
        }
        : null
    })
    vi.stubGlobal('useAnalytics', () => undefined)
    vi.stubGlobal('useUnauthorizedError', () => {
      throw Object.assign(new Error('Unauthorized'), { status: 401 })
    })

    alice = await createPerson('alice')
    bob = await createPerson('bob')
    carol = await createPerson('carol')
    dave = await createPerson('dave')
    eve = await createPerson('eve')
    acme = await createOrganization('acme', [
      [carol, 'owner'], [alice, 'member'], [bob, 'member'], [dave, 'admin'],
    ])
    other = await createOrganization('other', [
      [eve, 'owner'], [bob, 'member'],
    ])
    projectId = await seedProject(db(), alice.id, {
      organizationId: acme, name: 'Plan',
    })
    chat = await seedChat(db(), alice.id, {
      organizationId: acme, projectId, title: 'Launch',
    })
    await say('user', [{ type: 'text', text: 'What is the plan?' }], 'm1')
    await say('assistant', [{ type: 'text', text: SHOWN }], 'm2')
  })

  afterEach(() => {
    testDb.close()
    process.env.CI = previousCi
    vi.unstubAllGlobals()
  })

  describe('who can open it', () => {
    it('is private until the author shares it', async () => {
      const { payload } = await request(alice, 'sharing')

      expect(payload).toMatchObject({
        organizationName: 'acme',
        project: { id: projectId, name: 'Plan' },
        share: null,
      })

      for (const person of [bob, carol, dave, eve]) {
        expect(await titles(person, 'with-me', {
          space: person === eve ? other : acme,
        })).toEqual([])
        expect((await request(person, 'chat')).status).toBe(404)
      }
    })

    it('opens for the chosen people only', async () => {
      const slug = await share('people', { email: ' BOB@example.test ' })

      expect(await openTo(slug)).toEqual(['alice', 'bob'])
      expect(await titles(bob)).toEqual(['Launch'])
      expect(await titles(carol)).toEqual([])
      expect(await titles(bob, 'with-me', { space: other })).toEqual([])
      expect((await read(null, slug)).status).toBe(401)
    })

    it('opens for the people of the project only', async () => {
      await setProjectAudience(
        db(), alice.id, projectId, { audience: 'people' }, { set: vi.fn() },
      )
      await db().insert(schema.projectMembers).values({
        projectId, organizationId: acme, userId: bob.id, role: 'use',
      } as never)

      const slug = await share('project')

      expect(await openTo(slug)).toEqual(['alice', 'bob'])
      expect(await titles(bob, 'with-me', { projectId })).toEqual(['Launch'])

      const outsider = await request(carol, 'list', {
        space: acme, query: `?list=with-me&projectId=${projectId}`,
      })

      expect(outsider.status).toBe(404)
    })

    it('opens for the whole organization and nobody else', async () => {
      const slug = await share('organization')

      expect(await openTo(slug)).toEqual(['alice', 'bob', 'carol', 'dave'])
      expect(await titles(alice)).toEqual([])
      expect(await titles(alice, 'by-me')).toEqual(['Launch'])
      expect(await titles(bob, 'by-me')).toEqual([])
    })

    it('never opens the chat itself', async () => {
      await share('organization')

      for (const route of ['chat', 'sharing'] as const) {
        expect((await request(bob, route)).status).toBe(404)
      }

      for (const [route, body] of [
        ['share', { audience: 'organization', showFiles: true }],
        ['update', {}],
        ['stop'],
      ] as [RouteName, unknown?][]) {
        expect((await request(carol, route, { body })).status).toBe(404)
      }

      expect(await count(schema.spaceShares)).toBe(1)
    })

    it('gives the same answer for unknown and closed ones', async () => {
      const slug = await share('people', { email: bob.email })
      const hidden = await read(carol, slug)
      const unknown = await read(carol, 'unknown')

      expect(hidden.payload.message).toBe(unknown.payload.message)
      expect(hidden.payload.why).toBe(unknown.payload.why)
    })

    it('adds members of the organization only', async () => {
      const outside = await request(alice, 'share', {
        body: { audience: 'people', showFiles: false, email: eve.email },
      })
      const own = await request(alice, 'share', {
        body: { audience: 'people', showFiles: false, email: alice.email },
      })

      expect([outside.status, own.status]).toEqual([404, 409])
      expect(await count(schema.spaceShares)).toBe(0)
      expect(await count(schema.spaceSharePeople)).toBe(0)
    })

    it('does not share a personal chat or one outside a project', async () => {
      const personal = await seedChat(db(), alice.id)
      const loose = await seedChat(db(), alice.id, { organizationId: acme })

      expect((await request(alice, 'share', {
        params: { slug: personal.slug },
        body: { audience: 'organization', showFiles: false },
      })).status).toBe(400)
      expect((await request(alice, 'share', {
        params: { slug: loose.slug },
        body: { audience: 'project', showFiles: false },
      })).status).toBe(409)
      expect(await count(schema.spaceShares)).toBe(0)
    })
  })

  describe('what it shows', () => {
    it('sees no change in a copy with parts that are private now', async () => {
      await share('organization')

      const [stored] = await db().select().from(schema.spaceShareMessages)

      await db().update(schema.spaceShareMessages)
        .set({
          parts: [
            { type: 'custom', kind: 'anthropic.message_start' },
            ...stored!.parts,
          ] as unknown as typeof stored.parts,
        })
        .where(eq(schema.spaceShareMessages.id, stored!.id))

      expect((await request(alice, 'sharing')).payload.share)
        .toMatchObject({ newMessagesCount: 0, hasChanges: false })
    })

    it('hides later messages until the author updates', async () => {
      const slug = await share('organization')

      await say('user', [{ type: 'text', text: LATER }], 'm3')

      expect(JSON.stringify((await read(bob, slug)).payload))
        .not.toContain(LATER)
      expect((await request(alice, 'sharing')).payload.share)
        .toMatchObject({ newMessagesCount: 1, hasChanges: true })

      await share('people', { email: bob.email })

      expect(JSON.stringify((await read(bob, slug)).payload))
        .not.toContain(LATER)

      const { payload } = await request(alice, 'update', { body: {} })

      expect(payload.share).toMatchObject({
        slug, newMessagesCount: 0, hasChanges: false,
      })
      expect(JSON.stringify((await read(bob, slug)).payload)).toContain(LATER)
      expect(await count(schema.spaceShareMessages)).toBe(3)
    })

    it('keeps the old title and text until an update', async () => {
      const slug = await share('organization')

      await db().update(schema.chats).set({ title: 'Secret launch' })
      await db().update(schema.messages)
        .set({ parts: [{ type: 'text', text: 'Edited' }] as never })
        .where(eq(schema.messages.publicId, 'm2'))

      const { payload } = await read(bob, slug)

      expect(payload.title).toBe('Launch')
      expect(JSON.stringify(payload)).toContain(SHOWN)
      expect(await titles(bob)).toEqual(['Launch'])
      expect((await request(alice, 'sharing')).payload.share)
        .toMatchObject({ newMessagesCount: 0, hasChanges: true })
    })

    it('hides tool steps and results of connectors', async () => {
      await say('assistant', [
        {
          type: 'dynamic-tool',
          toolName: 'mcp__crm__search',
          toolCallId: 'call-1',
          state: 'output-available',
          input: {},
          output: TOOL_SECRET,
        },
        { type: 'text', text: 'Found it' },
      ], 'm3')

      const slug = await share('organization')
      const { payload } = await read(bob, slug)

      expect(JSON.stringify(payload)).toContain('Found it')
      expect(JSON.stringify(payload)).not.toContain(TOOL_SECRET)
      expect(JSON.stringify(await db().select()
        .from(schema.spaceShareMessages))).not.toContain(TOOL_SECRET)
      expect(Object.keys(payload.messages[0]).sort())
        .toEqual(['id', 'parts', 'reasoning', 'role'])
    })

    it('drops a deleted message at once', async () => {
      const slug = await share('organization')

      countDeletesLikeD1()
      await deleteChatMessage(
        db(), alice.id, chat.id, 'm2', { set: vi.fn() } as never,
      )

      const { payload } = await read(bob, slug)

      expect(JSON.stringify(payload)).not.toContain(SHOWN)
      expect(payload.messages).toHaveLength(1)
    })

    it.each(['m3', null])(
      'never brings back a message deleted during an update (id %s)',
      async (publicId) => {
        const slug = await share('organization')

        await say('user', [{ type: 'text', text: LATER }], publicId as never)

        const message = await db().query.messages.findFirst({
          where: { chatId: chat.id }, orderBy: { createdAt: 'desc' },
        })

        countDeletesLikeD1()
        beforeNextBatch(() => deleteChatMessage(
          db(), alice.id, chat.id, message!.publicId ?? message!.id,
          { set: vi.fn() } as never,
        ))

        expect((await request(alice, 'update', { body: {} })).status).toBe(409)

        const { payload } = await read(bob, slug)

        expect(JSON.stringify(payload)).not.toContain(LATER)
        expect(payload.messages).toHaveLength(2)
        expect(await count(schema.spaceShareMessages)).toBe(2)
        expect((await request(alice, 'update', { body: {} })).status).toBe(200)
      },
    )

    it('never shows a message deleted during the first share', async () => {
      countDeletesLikeD1()

      const batch = db().batch.bind(db())
      let calls = 0

      vi.spyOn(db(), 'batch').mockImplementation((async (queries: any) => {
        calls += 1

        if (calls === 2) {
          await deleteChatMessage(
            db(), alice.id, chat.id, 'm2', { set: vi.fn() } as never,
          )
        }

        return await batch(queries)
      }) as never)

      expect((await request(alice, 'share', {
        body: { audience: 'organization', showFiles: false },
      })).status).toBe(409)
      expect((await request(alice, 'sharing')).payload.share).toBeNull()
      expect(await titles(bob)).toEqual([])
      expect(await count(schema.spaceShareMessages)).toBe(0)
    })

    it('needs a confirmation for Google data', async () => {
      await db().update(schema.chats).set({ googleDataAt: new Date() })

      const body = { audience: 'people', showFiles: false, email: bob.email }

      expect((await request(alice, 'share', { body })).status).toBe(409)
      expect(await count(schema.spaceShares)).toBe(0)

      const slug = await share('people', {
        email: bob.email, includeGoogleContent: true,
      })

      expect((await read(bob, slug)).status).toBe(200)

      for (const wider of [
        { audience: 'organization', showFiles: false },
        { audience: 'people', showFiles: true },
        { audience: 'people', showFiles: false, email: carol.email },
      ]) {
        expect((await request(alice, 'share', { body: wider })).status)
          .toBe(409)
      }

      expect((await request(alice, 'update', { body: {} })).status).toBe(409)
      expect(await openTo(slug)).toEqual(['alice', 'bob'])

      await share('organization', { includeGoogleContent: true })
      await share('people')

      expect(await openTo(slug)).toEqual(['alice', 'bob'])
    })

    it('asks again when Google data came after sharing', async () => {
      const slug = await share('organization')

      await db().update(schema.chats).set({ googleDataAt: new Date() })
      await say('user', [{ type: 'text', text: LATER }], 'm3')

      expect((await request(alice, 'update', { body: {} })).status).toBe(409)
      expect(JSON.stringify((await read(bob, slug)).payload))
        .not.toContain(LATER)
      expect((await request(alice, 'update', {
        body: { includeGoogleContent: true },
      })).status).toBe(200)
    })
  })

  describe('files and artifacts', () => {
    it('opens files only with the choice, and only in the copy', async () => {
      const file = await addFile(alice.id)
      const unshown = await addFile(alice.id)
      const part = {
        type: 'file',
        url: `/files/${file.storageKey}`,
        filename: file.name,
        mediaType: file.type,
      }

      await say('user', [part], 'm3')

      const slug = await share('people', { email: bob.email })
      const open = async (person: Person, key = file.storageKey) => {
        return (await request(person, 'file', { params: { key } })).status
      }

      expect(await open(bob)).toBe(403)
      expect(JSON.stringify((await read(bob, slug)).payload))
        .not.toContain(file.storageKey)

      await share('people', { showFiles: true })

      expect(JSON.stringify((await read(bob, slug)).payload))
        .toContain(`/files/${file.storageKey}`)
      expect(await open(bob)).toBe(200)
      expect(await open(bob, unshown.storageKey)).toBe(403)
      expect(await open(carol)).toBe(403)
      expect(await open(eve)).toBe(403)

      await request(alice, 'stop')

      expect(await open(bob)).toBe(403)
      expect(await open(alice)).toBe(200)
    })

    it('leaves files that stay hidden out of a private copy', async () => {
      const file = await addFile(alice.id)
      const hidden = await addFile(alice.id, {
        name: 'Salaries.png', externalSource: 'google',
      })

      await say('user', [file, hidden].map(row => ({
        type: 'file',
        url: `/files/${row.storageKey}`,
        filename: row.name,
        mediaType: row.type,
      })), 'm3')

      const slug = await share('organization', { showFiles: true })
      const { payload } = await request(bob, 'copy', {
        params: { slug }, body: {},
      })
      const copy = await db().query.chats.findFirst({
        where: { slug: payload.slug }, with: { messages: true },
      })
      const text = JSON.stringify(copy!.messages)

      expect(text).toContain(file.storageKey)
      expect(text).not.toContain(hidden.storageKey)
      expect(text).not.toContain('Salaries')
    })

    it('never shows a file of another person in the chat', async () => {
      const file = await addFile(carol.id)

      await say('user', [{
        type: 'file',
        url: `/files/${file.storageKey}`,
        filename: file.name,
        mediaType: file.type,
      }], 'm3')

      const slug = await share('organization', { showFiles: true })

      expect(JSON.stringify((await read(bob, slug)).payload))
        .not.toContain(file.storageKey)
      expect((await request(bob, 'file', {
        params: { key: file.storageKey },
      })).status).toBe(403)
    })

    it('opens the artifact versions of the copy', async () => {
      const [artifact] = await db().insert(schema.artifacts).values({
        userId: alice.id,
        organizationId: acme,
        originChatId: chat.id,
        kind: 'html',
        title: 'Renamed later',
        currentVersion: 2,
        lastVersion: 2,
        totalBytes: 2,
        createdVia: 'chat',
      }).returning()

      const versions = [1, 2].map((version) => {
        return {
          artifactId: artifact!.id,
          version,
          r2Key: `artifact-${version}`,
          sha256: 'hash',
          sizeBytes: 1,
          createdBy: 'model' as const,
        }
      })

      await db().insert(schema.artifactVersions).values(versions)

      const artifactId = encodeArtifactId(artifact!.id)

      await say('assistant', [{
        type: 'data-artifact',
        data: { artifactId, version: 1, title: 'Chart', kind: 'html' },
      }], 'm3')

      const slug = await share('people', { email: bob.email })
      const open = async (person: Person, version = '1') => {
        return await request(person, 'artifact', {
          params: { slug, artifactId, version },
        })
      }

      expect(await open(bob)).toMatchObject({
        status: 200, payload: { title: 'Chart', version: 1 },
      })
      expect(artifactFeature)
        .toHaveBeenCalledWith(expect.anything(), 'artifacts', acme)
      expect((await open(bob, '2')).status).toBe(404)
      expect((await open(carol)).status).toBe(404)
      expect((await open(eve)).status).toBe(404)

      await db().update(schema.artifacts).set({ takedownAt: new Date() })

      expect((await open(bob)).status).toBe(410)
    })
  })

  describe('a private copy', () => {
    it('belongs to the reader and stays private', async () => {
      const slug = await share('organization')
      const { status, payload } = await request(bob, 'copy', {
        params: { slug }, body: {},
      })
      const copy = await db().query.chats.findFirst({
        where: { slug: payload.slug },
        with: { messages: true },
      })

      expect(status).toBe(200)
      expect(copy).toMatchObject({
        userId: bob.id, organizationId: acme, projectId: null,
      })
      expect(copy!.messages).toHaveLength(2)
      expect((await request(alice, 'chat', {
        params: { slug: payload.slug },
      })).status).toBe(404)

      await request(alice, 'stop')

      expect((await request(bob, 'chat', {
        params: { slug: payload.slug },
      })).status).toBe(200)
    })

    it('stops at the chosen message and keeps the Google mark', async () => {
      await db().update(schema.chats).set({ googleDataAt: new Date() })

      const slug = await share('organization', { includeGoogleContent: true })
      const { payload } = await request(bob, 'copy', {
        params: { slug }, body: { messageId: 'm1' },
      })
      const copy = await db().query.chats.findFirst({
        where: { slug: payload.slug },
        with: { messages: true },
      })

      expect(copy!.messages).toHaveLength(1)
      expect(copy!.googleDataAt).not.toBeNull()
    })

    it('needs an open share', async () => {
      const slug = await share('people', { email: bob.email })

      expect((await request(carol, 'copy', {
        params: { slug }, body: {},
      })).status).toBe(404)
      expect(await count(schema.chats)).toBe(1)
    })
  })

  describe('how it ends', () => {
    it('stops at once and gets a new address the next time', async () => {
      const slug = await share('organization')

      expect((await request(alice, 'stop')).payload.share).toBeNull()
      expect(await openTo(slug)).toEqual([])
      expect(await count(schema.spaceShareMessages)).toBe(0)

      expect(await share('organization')).not.toBe(slug)
      expect(await openTo(slug)).toEqual([])
    })

    it('answers an update that lost the race with a stop', async () => {
      await share('organization')

      const [row] = await db().select().from(schema.spaceShares)
      const shareable = await readShareableChat(db(), alice.id, chat.slug)

      await request(alice, 'stop')

      await expect(replaceSnapshot(db(), alice.id, row!, shareable!))
        .rejects.toMatchObject({ status: 409 })
      expect(await count(schema.spaceShareMessages)).toBe(0)
    })

    it('closes for a removed person', async () => {
      const slug = await share('people', { email: bob.email })

      await share('people', { email: dave.email })

      const { payload } = await request(alice, 'sharing')
      const person = payload.share.people
        .find((row: any) => row.email === bob.email)

      expect((await request(alice, 'removePerson', {
        params: { personId: person.id },
      })).status).toBe(200)
      expect(await openTo(slug)).toEqual(['alice', 'dave'])
      expect((await request(alice, 'removePerson', {
        params: { personId: person.id },
      })).status).toBe(404)
    })

    it('closes when the author leaves', async () => {
      const slug = await share('organization')

      await leave(alice, acme)

      expect(await openTo(slug)).toEqual([])
      expect(await count(schema.spaceShares)).toBe(0)

      await join(alice, acme)

      expect(await openTo(slug)).toEqual([])
    })

    it('closes for a reader who leaves, also after a return', async () => {
      const slug = await share('people', { email: bob.email })

      await leave(bob, acme)
      expect(await openTo(slug)).toEqual(['alice'])

      await join(bob, acme)
      expect(await openTo(slug)).toEqual(['alice'])
    })

    it('closes when the chat leaves the project', async () => {
      await setProjectAudience(
        db(), alice.id, projectId, { audience: 'organization' },
        { set: vi.fn() },
      )

      const slug = await share('project')

      expect(await openTo(slug)).toEqual(['alice', 'bob', 'carol', 'dave'])

      await setProjectAudience(
        db(), alice.id, projectId, { audience: null }, { set: vi.fn() },
      )
      expect(await openTo(slug)).toEqual(['alice'])

      await setProjectAudience(
        db(), alice.id, projectId, { audience: 'organization' },
        { set: vi.fn() },
      )
      await moveChatsToProject(db(), alice.id, [{
        id: chat.id, projectId, organizationId: acme,
      }] as never, null)

      expect(await openTo(slug)).toEqual([])
      expect((await request(alice, 'sharing')).payload.share).toBeNull()
    })

    it('is not shared with a project that the chat just left', async () => {
      await setProjectAudience(
        db(), alice.id, projectId, { audience: 'organization' },
        { set: vi.fn() },
      )

      const move = async (from: string | null, to: any) => {
        await moveChatsToProject(db(), alice.id, [{
          id: chat.id, projectId: from, organizationId: acme,
        }] as never, to)
      }

      beforeNextBatch(() => move(projectId, null))

      expect((await request(alice, 'share', {
        body: { audience: 'project', showFiles: false },
      })).status).toBe(409)

      await move(null, { id: projectId })

      expect(await titles(bob)).toEqual([])
      expect((await request(alice, 'sharing')).payload.share).toBeNull()
    })

    it('closes while the organization has sharing off', async () => {
      const slug = await share('organization')

      await db().update(schema.organizations)
        .set({ featureRules: { 'project-sharing': 'off' } })
        .where(eq(schema.organizations.id, acme))

      expect(await openTo(slug)).toEqual(['alice'])
      expect(await titles(bob)).toEqual([])
      expect((await request(alice, 'sharing')).payload.isOff).toBe(true)
      expect((await request(alice, 'share', {
        body: { audience: 'organization', showFiles: true },
      })).status).toBe(403)
      expect((await request(alice, 'stop')).status).toBe(200)
      expect(await count(schema.spaceShares)).toBe(0)
    })

    it('closes in a suspended organization', async () => {
      const slug = await share('organization')

      await db().update(schema.organizations)
        .set({ suspendedAt: new Date() })
        .where(eq(schema.organizations.id, acme))

      expect(await openTo(slug)).toEqual([])
    })

    it('goes with the chat, the account and the organization', async () => {
      await share('people', { email: bob.email })
      await purgeUserData({ userId: bob.id })
      expect(await count(schema.spaceSharePeople)).toBe(0)

      await db().delete(schema.chats).where(eq(schema.chats.id, chat.id))
      expect(await count(schema.spaceShares)).toBe(0)
      expect(await count(schema.spaceShareMessages)).toBe(0)

      await db().insert(schema.spaceShares).values({
        organizationId: 999, userId: alice.id, kind: 'chat',
        audience: 'organization',
      })
      await deleteOrphanedSpaceShares(db())
      expect(await count(schema.spaceShares)).toBe(0)
    })
  })
})
