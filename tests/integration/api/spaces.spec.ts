import type { OrganizationRole } from '#shared/utils/organizations'
import type {
  MemoryExtractionTestDb,
} from '../../setup/helpers/memory-extraction-db'
import { and, eq } from 'drizzle-orm'
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import {
  SPACE_HEADER,
  SPACE_MISMATCH_CODE,
  SPACE_UNAVAILABLE_CODE,
} from '#shared/utils/spaces'
import * as schema from '~~/server/db/schema'
import {
  useArtifactBlobStore,
} from '~~/server/utils/artifacts/blob-store'
import { encodePublicId } from '~~/server/utils/custom-db-types'
import { indexMessagesForSearch } from '~~/server/utils/search/index-writer'
import {
  createMemoryExtractionTestDb,
  seedChat,
  seedMessage,
  seedProject,
  seedUser,
} from '../../setup/helpers/memory-extraction-db'

const DAY_IN_MS = 24 * 60 * 60 * 1000

interface Person {
  id: number
  email: string
}

interface SpaceData {
  chat: { id: string, slug: string }
  projectId: string
  fileId: string
  storageKey: string
  artifactId: string
}

interface RequestOptions {
  params?: Record<string, string>
  space?: number | string
  query?: string
  body?: unknown
  method?: string
}

const routes = {
  history: () => import('~~/server/api/v1/chats/history/index.get'),
  chat: () => import('~~/server/api/v1/chats/[slug]/index.get'),
  renameChat: () => import('~~/server/api/v1/chats/[slug]/rename.patch'),
  deleteChat: () => import('~~/server/api/v1/chats/[slug]/index.delete'),
  moveChat: () => import('~~/server/api/v1/chats/[slug]/project.patch'),
  moveChats: () => {
    return import('~~/server/api/v1/chats/history/project/bulk.post')
  },
  deleteChats: () => {
    return import('~~/server/api/v1/chats/history/delete/bulk.post')
  },
  newChat: () => import('~~/server/api/v1/chats/new/index.put'),
  projects: () => import('~~/server/api/v1/projects/index.get'),
  newProject: () => import('~~/server/api/v1/projects/index.put'),
  project: () => import('~~/server/api/v1/projects/[id]/index.get'),
  projectChats: () => import('~~/server/api/v1/projects/[id]/chats.get'),
  deleteProject: () => import('~~/server/api/v1/projects/[id]/index.delete'),
  artifacts: () => import('~~/server/api/v1/artifacts/index.get'),
  artifact: () => import('~~/server/api/v1/artifacts/[id]/index.get'),
  files: () => import('~~/server/api/v1/files/index.get'),
  deleteFiles: () => import('~~/server/api/v1/files/delete/bulk.post'),
  file: () => import('~~/server/routes/files/[key].get'),
  features: () => import('~~/server/api/v1/features/index.get'),
  space: () => import('~~/server/api/v1/organizations/[slug]/space/index.get'),
  deleteLeft: () => {
    return import(
      '~~/server/api/v1/organizations/[slug]/space/former-members/'
      + '[userId].delete'
    )
  },
}

vi.mock('~~/server/utils/features/guards', async importOriginal => ({
  ...await importOriginal<object>(),
  requireFeature: vi.fn(),
}))

describe('spaces', () => {
  let testDb: MemoryExtractionTestDb
  let previousCi: string | undefined
  let kvValues: Map<string, string>
  let objects: Map<string, Uint8Array>
  let viewer: Person | null
  let activeSpaceId: string | null
  let alice: Person
  let bob: Person
  let eve: Person
  let acme: number
  let other: number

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

  async function leave(person: Person, organizationId: number) {
    await db().delete(schema.organizationMembers).where(and(
      eq(schema.organizationMembers.organizationId, organizationId),
      eq(schema.organizationMembers.userId, person.id),
    ))
  }

  async function setSuspended(organizationId: number, isSuspended: boolean) {
    await db().update(schema.organizations)
      .set({ suspendedAt: isSuspended ? new Date() : null })
      .where(eq(schema.organizations.id, organizationId))
  }

  async function seedSpace(
    person: Person,
    organizationId: number | null,
    name: string,
  ): Promise<SpaceData> {
    const projectId = await seedProject(db(), person.id, {
      organizationId, name: `Project ${name}`,
    })
    const chat = await seedChat(db(), person.id, {
      organizationId, projectId, title: `Chat ${name}`,
    })
    const storageKey = `${person.id}-${name}.txt`

    await seedMessage(
      db(),
      chat.id,
      'user',
      [{ type: 'text', text: `Secret of ${name}` }],
      new Date(),
    )

    const [file] = await db().insert(schema.files).values({
      userId: person.id,
      organizationId,
      storageKey,
      name: `File ${name}.txt`,
      size: 10,
      type: 'text/plain',
    }).returning({ id: schema.files.id })

    const [artifact] = await db().insert(schema.artifacts).values({
      userId: person.id,
      organizationId,
      originChatId: chat.id,
      kind: 'html',
      title: `Artifact ${name}`,
      currentVersion: 1,
      totalBytes: 10,
      createdVia: 'chat',
    }).returning({ id: schema.artifacts.id })

    objects.set(storageKey, new Uint8Array([1]))

    return {
      chat,
      projectId,
      fileId: file!.id,
      storageKey,
      artifactId: encodePublicId(artifact!.id),
    }
  }

  async function request(
    person: Person,
    route: keyof typeof routes,
    options: RequestOptions = {},
  ): Promise<{ status: number, payload: any }> {
    viewer = person
    kvValues.clear()

    const url = new URL(`https://besidka.com/${options.query ?? ''}`)
    const headers = new Headers({ 'content-type': 'application/json' })

    if (options.space !== undefined) {
      headers.set(SPACE_HEADER, String(options.space))
    }

    const body = options.body === undefined
      ? undefined
      : JSON.stringify(options.body)
    const method = options.method ?? (body ? 'POST' : 'GET')
    const event = {
      method,
      context: { params: options.params ?? {}, log: { set: vi.fn() } },
      path: `${url.pathname}${url.search}`,
      url,
      headers,
      req: new Request(url, { method, headers, body }),
      res: { headers: new Headers() },
      node: { req: { headers: Object.fromEntries(headers), method } },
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

  beforeEach(async () => {
    previousCi = process.env.CI
    process.env.CI = ''
    testDb = createMemoryExtractionTestDb()
    kvValues = new Map()
    objects = new Map()
    activeSpaceId = null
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
      get: async (key: string) => {
        const body = objects.get(key)

        return body ? { body, size: body.byteLength } : null
      },
      list: async () => ({ objects: [], truncated: false }),
      delete: async (keys: string | string[]) => {
        [keys].flat().forEach(key => objects.delete(key))
      },
    }))
    vi.stubGlobal('useUserSession', async () => {
      return viewer
        ? {
          user: { id: String(viewer.id), email: viewer.email },
          session: {
            token: `token-${viewer.id}`,
            activeOrganizationId: activeSpaceId,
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
    eve = await createPerson('eve')
    acme = await createOrganization('acme', [
      [alice, 'owner'], [bob, 'member'],
    ])
    other = await createOrganization('other', [
      [eve, 'owner'], [bob, 'member'],
    ])
  })

  afterEach(() => {
    testDb.close()
    process.env.CI = previousCi
    vi.unstubAllGlobals()
  })

  function titlesOf(payload: any): string[] {
    return [...payload.pinned, ...(payload.chats ?? payload.projects)]
      .map((row: any) => row.title ?? row.name)
  }

  it('lists only the rows of the space that the request names', async () => {
    await seedSpace(bob, null, 'personal')
    await seedSpace(bob, acme, 'acme')
    await seedSpace(bob, other, 'other')

    for (const [space, name] of [
      [undefined, 'personal'], [acme, 'acme'], [other, 'other'],
    ] as const) {
      const history = await request(bob, 'history', { space })
      const projects = await request(bob, 'projects', { space })
      const files = await request(bob, 'files', { space })
      const artifacts = await request(bob, 'artifacts', { space })

      expect(artifacts.payload.items.map((item: any) => item.title))
        .toEqual([`Artifact ${name}`])
      expect(titlesOf(history.payload)).toEqual([`Chat ${name}`])
      expect(titlesOf(projects.payload)).toEqual([`Project ${name}`])
      expect(files.payload.files.map((file: any) => file.name))
        .toEqual([`File ${name}.txt`])
    }
  })

  it('never lists the rows of another member', async () => {
    await seedSpace(bob, acme, 'bob')

    const history = await request(alice, 'history', { space: acme })
    const projects = await request(alice, 'projects', { space: acme })
    const files = await request(alice, 'files', { space: acme })

    expect(titlesOf(history.payload)).toEqual([])
    expect(titlesOf(projects.payload)).toEqual([])
    expect(files.payload.files).toEqual([])
  })

  it('finds nothing of another space in a search', async () => {
    await seedSpace(bob, acme, 'acme')

    const messages = await db().select({
      id: schema.messages.id, parts: schema.messages.parts,
    }).from(schema.messages)

    await indexMessagesForSearch({ db: db(), userId: bob.id, messages })

    const query = '?search=Secret'
    const personal = await request(bob, 'history', { query })
    const inside = await request(bob, 'history', { query, space: acme })

    expect(titlesOf(personal.payload)).toEqual([])
    expect(titlesOf(inside.payload)).toEqual(['Chat acme'])
  })

  it.each([
    ['an organization of others', () => acme],
    ['a number without an organization', () => 9999],
    ['a number in another form', () => '01'],
    ['no number', () => 'acme'],
    ['a list', () => '1,2'],
  ])('refuses %s in the header', async (_name, space) => {
    for (const route of ['history', 'projects', 'files'] as const) {
      const result = await request(eve, route, { space: space() })

      expect(result.status).toBe(404)
      expect(result.payload.code).toBe(SPACE_UNAVAILABLE_CODE)
    }
  })

  it('opens an own row of any space, and none of somebody else', async () => {
    const data = await seedSpace(bob, acme, 'acme')
    const chat = { params: { slug: data.chat.slug } }
    const project = { params: { id: data.projectId } }
    const file = { params: { key: data.storageKey } }
    const artifact = { params: { id: data.artifactId } }

    expect((await request(bob, 'artifact', artifact)).payload)
      .toMatchObject({ title: 'Artifact acme' })
    expect((await request(bob, 'chat', chat)).payload)
      .toMatchObject({ title: 'Chat acme', organizationId: acme })
    expect((await request(bob, 'project', project)).payload)
      .toMatchObject({ name: 'Project acme', organizationId: acme })
    expect((await request(bob, 'file', file)).status).toBe(200)

    for (const person of [alice, eve]) {
      for (const space of [undefined, acme]) {
        expect((await request(person, 'chat', { ...chat, space })).status)
          .toBe(404)
        expect((await request(person, 'project', { ...project, space })).status)
          .toBe(404)
        expect((await request(person, 'file', { ...file, space })).status)
          .toBe(403)
        expect((await request(person, 'artifact', {
          ...artifact, space,
        })).status).toBe(404)
      }
    }
  })

  it.each([
    ['a member who left', () => leave(bob, acme)],
    ['everybody while the organization is suspended', () => {
      return setSuspended(acme, true)
    }],
  ])('closes every row to %s, and changes none', async (_name, close) => {
    const data = await seedSpace(bob, acme, 'acme')
    const personal = await seedSpace(bob, null, 'personal')

    await close()

    const chat = { params: { slug: data.chat.slug } }
    const project = { params: { id: data.projectId } }
    const attempts: [keyof typeof routes, RequestOptions][] = [
      ['chat', chat],
      ['renameChat', { ...chat, body: { title: 'Mine' }, method: 'PATCH' }],
      ['deleteChat', { ...chat, method: 'DELETE' }],
      ['moveChat', { ...chat, body: { projectId: null }, method: 'PATCH' }],
      ['artifact', { params: { id: data.artifactId } }],
      ['project', project],
      ['projectChats', project],
      ['deleteProject', { ...project, method: 'DELETE' }],
      ['deleteFiles', { body: { ids: [data.fileId] } }],
      ['history', { space: acme }],
      ['newProject', {
        space: acme, body: { name: 'New' }, method: 'PUT',
      }],
    ]

    for (const [route, options] of attempts) {
      expect((await request(bob, route, options)).status, route).toBe(404)
    }

    expect((await request(bob, 'file', {
      params: { key: data.storageKey },
    })).status).toBe(403)
    await request(bob, 'deleteChats', { body: { chatIds: [data.chat.id] } })

    const [chats, projects, files] = await Promise.all([
      db().select().from(schema.chats),
      db().select().from(schema.projects),
      db().select().from(schema.files),
    ])

    expect(chats.map(row => row.title).sort())
      .toEqual(['Chat acme', 'Chat personal'])
    expect(chats.find(row => row.id === data.chat.id)?.projectId)
      .toBe(data.projectId)
    expect(projects).toHaveLength(2)
    expect(files).toHaveLength(2)
    expect((await request(bob, 'chat', {
      params: { slug: personal.chat.slug },
    })).status).toBe(200)
  })

  it('never moves a chat to a project of another space', async () => {
    const personal = await seedSpace(bob, null, 'personal')
    const inside = await seedSpace(bob, acme, 'acme')
    const elsewhere = await seedSpace(bob, other, 'other')
    const all = [personal, inside, elsewhere]

    for (const from of all) {
      for (const to of all.filter(data => data !== from)) {
        const single = await request(bob, 'moveChat', {
          params: { slug: from.chat.slug },
          body: { projectId: to.projectId },
          method: 'PATCH',
        })
        const bulk = await request(bob, 'moveChats', {
          body: { chatIds: [from.chat.id], projectId: to.projectId },
        })

        expect(single.status).toBe(409)
        expect(single.payload.code).toBe(SPACE_MISMATCH_CODE)
        expect(bulk.status).toBe(409)
      }
    }

    const mixed = await request(bob, 'moveChats', {
      body: {
        chatIds: [inside.chat.id, personal.chat.id],
        projectId: inside.projectId,
      },
    })

    expect(mixed.status).toBe(409)

    const chats = await db().select().from(schema.chats)

    for (const data of all) {
      expect(chats.find(row => row.id === data.chat.id)?.projectId)
        .toBe(data.projectId)
    }
  })

  it('makes a project in the space of the request', async () => {
    await request(bob, 'newProject', {
      space: acme, body: { name: 'Inside' }, method: 'PUT',
    })
    await request(bob, 'newProject', {
      body: { name: 'Mine' }, method: 'PUT',
    })

    const projects = await db().select({
      name: schema.projects.name,
      organizationId: schema.projects.organizationId,
    }).from(schema.projects)

    expect(projects).toEqual([
      { name: 'Inside', organizationId: acme },
      { name: 'Mine', organizationId: null },
    ])
  })

  it('makes no chat in an organization, which has no keys yet', async () => {
    const result = await request(bob, 'newChat', {
      space: acme,
      body: {
        parts: [{ type: 'text', text: 'Hello' }], tools: [], reasoning: 'off',
      },
      method: 'PUT',
    })

    expect(result.status).toBe(409)
    expect(result.payload.code).toBe('organization-has-no-keys')
    expect(await db().select().from(schema.chats)).toEqual([])
  })

  it('finds no key for an organization, also of the person', async () => {
    const { resolveKey, spaceKeyScope } = await import(
      '~~/server/utils/keys/resolver',
    )

    await db().insert(schema.keys).values({
      userId: bob.id, provider: 'openai', apiKey: 'encrypted',
    })
    vi.stubGlobal('useDecryptText', async () => 'sk-personal')

    for (const organizationId of [acme, other]) {
      expect(await resolveKey({
        scope: spaceKeyScope(bob.id, organizationId),
        provider: 'openai',
      })).toBeNull()
    }

    expect(await resolveKey({
      scope: spaceKeyScope(bob.id, null), provider: 'openai',
    })).not.toBeNull()
  })

  it('tells the page its spaces and only a valid saved one', async () => {
    activeSpaceId = String(acme)

    expect((await request(bob, 'features')).payload).toMatchObject({
      spaces: [{ name: 'acme', role: 'member' }, { name: 'other' }],
      activeSpaceId: String(acme),
    })
    expect((await request(eve, 'features')).payload).toMatchObject({
      spaces: [{ name: 'other', role: 'owner' }],
      activeSpaceId: null,
    })

    await db().delete(schema.featureGrants)
      .where(eq(schema.featureGrants.userId, bob.id))

    expect((await request(bob, 'features')).payload).toMatchObject({
      spaces: [], activeSpaceId: null, hasOrganizations: true,
    })
  })

  it('brings a suspended organization back as it was', async () => {
    const data = await seedSpace(bob, acme, 'acme')
    const chat = { params: { slug: data.chat.slug } }

    activeSpaceId = String(acme)
    await setSuspended(acme, true)

    expect((await request(bob, 'history', { space: acme })).payload)
      .toMatchObject({ code: SPACE_UNAVAILABLE_CODE })
    expect((await request(bob, 'features')).payload).toMatchObject({
      spaces: [{ name: 'other' }], activeSpaceId: null, hasOrganizations: true,
    })

    await setSuspended(acme, false)

    expect((await request(bob, 'chat', chat)).status).toBe(200)
    expect((await request(bob, 'file', {
      params: { key: data.storageKey },
    })).status).toBe(200)
    expect((await request(bob, 'features')).payload).toMatchObject({
      spaces: [{ name: 'acme' }, { name: 'other' }],
      activeSpaceId: String(acme),
    })
  })

  it('stops the public link of a chat while it is suspended', async () => {
    const { resolveActiveShareBySlug } = await import(
      '~~/server/utils/chats/share'
    )
    const data = await seedSpace(bob, acme, 'acme')
    const event = { context: { log: { set: vi.fn() } } } as never

    await db().insert(schema.chatShares).values({
      chatId: data.chat.id, slug: 'shared-slug',
    })

    expect(await resolveActiveShareBySlug('shared-slug', event)).not.toBeNull()

    await setSuspended(acme, true)

    expect(await resolveActiveShareBySlug('shared-slug', event)).toBeNull()
  })

  it('attaches only files of the same space', async () => {
    const { validateMessageFilePolicy } = await import(
      '~~/server/utils/files/file-governance',
    )
    const personal = await seedSpace(bob, null, 'personal')
    const inside = await seedSpace(bob, acme, 'acme')

    async function attach(spaceId: number | null, storageKey: string) {
      return await validateMessageFilePolicy(bob.id, spaceId, [{
        type: 'file', mediaType: 'text/plain', url: `/files/${storageKey}`,
      }])
    }

    await expect(attach(null, personal.storageKey)).resolves.toBeUndefined()
    await expect(attach(acme, inside.storageKey)).resolves.toBeUndefined()

    for (const [spaceId, storageKey] of [
      [acme, personal.storageKey],
      [null, inside.storageKey],
      [other, inside.storageKey],
    ] as const) {
      await expect(attach(spaceId, storageKey))
        .rejects.toMatchObject({ status: 400 })
    }
  })

  it('searches past chats of the current space only', async () => {
    const { searchChats } = await import(
      '~~/server/utils/memory/tools/search-chats',
    )

    await seedSpace(bob, null, 'personal')
    await seedSpace(bob, acme, 'acme')
    await seedSpace(alice, acme, 'alice')

    const messages = await db().select({
      id: schema.messages.id, parts: schema.messages.parts,
    }).from(schema.messages)
    const current = await seedChat(db(), bob.id)

    await indexMessagesForSearch({ db: db(), userId: bob.id, messages })

    async function search(organizationId: number | null) {
      const result = await searchChats({
        db: db(),
        userId: bob.id,
        organizationId,
        query: 'Secret',
        currentChatId: current.id,
      })

      return JSON.stringify(result)
    }

    expect(await search(null)).toContain('Chat personal')
    expect(await search(null)).not.toMatch(/acme|alice/)
    expect(await search(acme)).toContain('Chat acme')
    expect(await search(acme)).not.toMatch(/personal|alice/)
    expect(await search(other)).not.toMatch(/personal|acme|alice/)

    await setSuspended(acme, true)

    expect(await search(acme)).not.toMatch(/personal|acme|alice/)
    expect(await search(null)).toContain('Chat personal')
  })

  it('shows the personal space only to external MCP clients', async () => {
    const { getMcpChat, listMcpChats } = await import(
      '~~/server/utils/mcp/private/chats',
    )
    const { listMcpFiles } = await import(
      '~~/server/utils/mcp/private/files',
    )
    const { listMcpProjects } = await import(
      '~~/server/utils/mcp/private/projects',
    )
    const inside = await seedSpace(bob, acme, 'acme')

    await seedSpace(bob, null, 'personal')

    const text = JSON.stringify([
      await listMcpChats(db(), bob.id, null, {}, { set: vi.fn() }),
      await listMcpFiles(db(), bob.id, null, {}),
      await listMcpProjects(db(), bob.id, null, {}),
    ])

    expect(text).toContain('Chat personal')
    expect(text).toContain('File personal.txt')
    expect(text).toContain('Project personal')
    expect(text).not.toContain('acme')
    await expect(getMcpChat(db(), bob.id, null, { slug: inside.chat.slug }))
      .rejects.toMatchObject({ status: 404 })
  })

  describe('data of a former member', () => {
    const slug = { slug: 'acme' }

    it('shows totals and counts, and nothing that was written', async () => {
      await seedSpace(alice, acme, 'alice')
      await seedSpace(bob, acme, 'bob')
      await seedSpace(bob, null, 'personal')

      expect((await request(bob, 'space', { params: slug })).status).toBe(403)
      expect((await request(eve, 'space', { params: slug })).status).toBe(404)
      expect((await request(alice, 'space', { params: slug })).payload)
        .toEqual({
          totals: { chats: 2, projects: 2, files: 4, filesBytes: 40 },
          formerMembers: [],
        })

      await leave(bob, acme)

      const { payload } = await request(alice, 'space', { params: slug })

      expect(payload.formerMembers).toEqual([{
        userId: String(bob.id),
        name: 'bob',
        email: bob.email,
        chats: 1,
        projects: 1,
        files: 2,
        memoryEntries: 0,
      }])
      expect(JSON.stringify(payload)).not.toMatch(/Secret|Chat |Project |File /)
    })

    it('hides former members from an admin', async () => {
      await seedSpace(bob, acme, 'bob')
      await leave(bob, acme)
      await db().insert(schema.organizationMembers).values({
        organizationId: acme, userId: eve.id, role: 'admin',
      })

      const { payload } = await request(eve, 'space', { params: slug })

      expect(payload.totals.chats).toBe(1)
      expect(payload.formerMembers).toEqual([])
      expect((await request(eve, 'deleteLeft', {
        params: { ...slug, userId: String(bob.id) }, method: 'DELETE',
      })).status).toBe(403)
      expect(await db().select().from(schema.chats)).toHaveLength(1)
    })

    it('deletes only what that person left in that organization', async () => {
      await seedSpace(alice, acme, 'alice')

      const left = await seedSpace(bob, acme, 'bob')

      await seedSpace(bob, null, 'personal')
      await seedSpace(bob, other, 'other')

      const params = { ...slug, userId: String(bob.id) }

      expect((await request(alice, 'deleteLeft', {
        params, method: 'DELETE',
      })).status).toBe(409)

      await leave(bob, acme)

      expect((await request(alice, 'deleteLeft', {
        params, method: 'DELETE',
      })).payload).toEqual({ hasMore: false })

      const chats = await db().select().from(schema.chats)
      const projects = await db().select().from(schema.projects)
      const files = await db().select().from(schema.files)
      const artifacts = await db().select().from(schema.artifacts)
      const names = ['alice', 'other', 'personal']

      expect(chats.map(row => row.title).sort())
        .toEqual(names.map(name => `Chat ${name}`))
      expect(projects.map(row => row.name).sort())
        .toEqual(names.map(name => `Project ${name}`))
      expect(files.map(row => row.name).sort())
        .toEqual(names.map(name => `File ${name}.txt`))
      expect(artifacts.map(row => row.title).sort())
        .toEqual(names.map(name => `Artifact ${name}`))
      expect(objects.has(left.storageKey)).toBe(false)
      expect(objects.size).toBe(3)
      expect((await request(alice, 'space', { params: slug }))
        .payload.formerMembers).toEqual([])
    })

    it('goes on until many chats are deleted', async () => {
      for (let index = 0; index < 25; index++) {
        await seedChat(db(), bob.id, { organizationId: acme })
      }

      await leave(bob, acme)

      const options = {
        params: { ...slug, userId: String(bob.id) }, method: 'DELETE',
      }

      expect((await request(alice, 'deleteLeft', options)).payload)
        .toEqual({ hasMore: true })
      expect((await request(alice, 'deleteLeft', options)).payload)
        .toEqual({ hasMore: false })
      expect(await db().select().from(schema.chats)).toEqual([])
    })

    it('gives the rows back to a person who joins again', async () => {
      const data = await seedSpace(bob, acme, 'bob')
      const chat = { params: { slug: data.chat.slug } }

      await leave(bob, acme)
      expect((await request(bob, 'chat', chat)).status).toBe(404)
      await db().insert(schema.organizationMembers).values({
        organizationId: acme, userId: bob.id, role: 'member',
      })
      expect((await request(bob, 'chat', chat)).status).toBe(200)
    })
  })

  describe('Besidka tools of the same person', () => {
    const logger = { set: vi.fn() } as never

    async function seedConnectorImage(organizationId: number | null) {
      const storageKey = `image-${organizationId ?? 'personal'}.png`

      objects.set(storageKey, new Uint8Array([1]))
      await db().insert(schema.files).values({
        userId: bob.id,
        organizationId,
        storageKey,
        name: storageKey,
        size: 1,
        type: 'image/png',
        source: 'connector',
      })
    }

    it.each([
      ['personal', 'organization', () => null, () => acme],
      ['organization', 'personal', () => acme, () => null],
      ['organization', 'other organization', () => acme, () => other],
    ])('delete_files of the %s space keeps a file of the %s one', async (
      _toolSpace,
      _fileSpace,
      toolSpace,
      fileSpace,
    ) => {
      const { deleteMcpFiles } = await import(
        '~~/server/utils/mcp/private/files'
      )
      const kept = await seedSpace(bob, fileSpace(), 'kept')
      const own = await seedSpace(bob, toolSpace(), 'own')

      const result = await deleteMcpFiles(
        bob.id,
        toolSpace(),
        { fileIds: [kept.fileId, own.fileId] },
        logger,
      )
      const files = await db().select().from(schema.files)

      expect(result).toEqual({
        deleted: [own.fileId],
        skipped: [{ id: kept.fileId, reason: 'not_found' }],
      })
      expect(files.map(row => row.id)).toEqual([kept.fileId])
      expect([...objects.keys()]).toEqual([kept.storageKey])
    })

    it('delete_connector_images deletes in its space, Storage in all',
      async () => {
        const { deleteConnectorImagesBesidkaTool } = await import(
          '~~/server/utils/besidka-tools/tools/delete-connector-images'
        )
        const { deleteAllConnectorImages } = await import(
          '~~/server/utils/files/connector-images'
        )

        await seedConnectorImage(null)
        await seedConnectorImage(acme)
        await deleteConnectorImagesBesidkaTool.handler({ confirm: true }, {
          db: db(), userId: bob.id, spaceId: null, logger, log: vi.fn(),
        } as never)

        const left = await db().select().from(schema.files)

        expect(left.map(row => row.organizationId)).toEqual([acme])

        await deleteAllConnectorImages(db(), bob.id, logger)

        expect(await db().select().from(schema.files)).toEqual([])
      })

    it('set_project_skills refuses a project of another space',
      async () => {
        const { setMcpProjectSkills } = await import(
          '~~/server/utils/mcp/private/project-skills'
        )
        const inside = await seedSpace(bob, acme, 'acme')
        const context = {
          db: db(),
          kv: useKV(),
          bucket: { get: async () => null },
          userId: bob.id,
          logger,
        }
        const input = { projectId: inside.projectId, skills: [] }

        vi.stubGlobal('useEvent', () => {
          return { context: { log: { set: vi.fn() } } }
        })

        for (const spaceId of [null, other]) {
          await expect(
            setMcpProjectSkills({ ...context, spaceId } as never, input),
          ).rejects.toMatchObject({ status: 404 })
        }

        await expect(
          setMcpProjectSkills({ ...context, spaceId: acme } as never, input),
        ).resolves.toMatchObject({ projectId: inside.projectId })
      })
  })

  it('deletes every artifact of a deleted account in all spaces', async () => {
    const { purgeUserArtifacts } = await import(
      '~~/server/utils/artifacts/store',
    )

    await seedSpace(alice, acme, 'alice')
    await seedSpace(bob, acme, 'bob')
    await seedSpace(bob, null, 'personal')
    await leave(bob, acme)
    await purgeUserArtifacts({
      db: db(),
      storage: useArtifactBlobStore(),
      userId: bob.id,
    })

    expect((await db().select().from(schema.artifacts)).map(row => row.title))
      .toEqual(['Artifact alice'])
  })

  it('sweeps the data of a deleted organization and nothing else', async () => {
    vi.stubGlobal('defineNitroPlugin', (plugin: unknown) => plugin)

    const { runOrganizationDataSweep } = await import(
      '~~/server/plugins/organization-data-sweep',
    )
    const shipWideEvent = vi.fn()
    const sweep = () => runOrganizationDataSweep({
      controller: { cron: '0 * * * *', scheduledTime: Date.now() },
      db: db(),
      shipWideEvent: shipWideEvent as never,
    })

    await seedSpace(alice, acme, 'alice')
    await seedSpace(bob, acme, 'bob')
    await seedSpace(bob, null, 'personal')
    await seedSpace(bob, other, 'other')
    await leave(bob, other)
    await sweep()
    expect(await db().select().from(schema.chats)).toHaveLength(4)

    await db().delete(schema.organizations)
      .where(eq(schema.organizations.id, acme))
    await db().delete(schema.organizationMembers)
      .where(eq(schema.organizationMembers.organizationId, acme))
    await sweep()

    const chats = await db().select().from(schema.chats)
    const files = await db().select().from(schema.files)

    expect(chats.map(row => row.title).sort())
      .toEqual(['Chat other', 'Chat personal'])
    expect(files.map(row => row.name).sort())
      .toEqual(['File other.txt', 'File personal.txt'])
    expect(objects.size).toBe(2)
  })
})
