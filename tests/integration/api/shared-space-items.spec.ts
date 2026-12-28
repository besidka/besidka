import type { OrganizationRole } from '#shared/utils/organizations'
import type {
  ProjectAudience,
  ProjectShareRole,
} from '#shared/utils/project-sharing'
import type { SpaceItemKind } from '#shared/utils/space-sharing'
import type {
  MemoryExtractionTestDb,
} from '../../setup/helpers/memory-extraction-db'
import { and, eq } from 'drizzle-orm'
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import { SPACE_HEADER } from '#shared/utils/spaces'
import * as schema from '~~/server/db/schema'
import { purgeUserData } from '~~/server/utils/account/purge-user-data'
import {
  resolveArtifactViewerAccess,
} from '~~/server/utils/artifacts/access'
import { useArtifactBlobStore } from '~~/server/utils/artifacts/blob-store'
import {
  appendArtifactVersion,
  createArtifact,
  deleteArtifacts,
} from '~~/server/utils/artifacts/store'
import {
  sweepViewerArtifactStorage,
} from '~~/server/utils/artifacts/viewer-storage-retention'
import { endOrganizationAccess } from '~~/server/utils/organizations/end-work'
import {
  deleteOrphanedSpaceShares,
} from '~~/server/utils/space-shares/cleanup'
import {
  createMemoryExtractionTestDb,
  seedChat,
  seedProject,
  seedUser,
} from '../../setup/helpers/memory-extraction-db'

const DAY_IN_MS = 24 * 60 * 60 * 1000
const FIRST = 'The first version'
const SECOND = 'The second version'
const KINDS = ['artifact', 'document'] as const

interface Person {
  id: number
  email: string
}

const routes = {
  sharing: () => {
    return import('~~/server/api/v1/space-items/[kind]/[id]/share/index.get')
  },
  share: () => {
    return import('~~/server/api/v1/space-items/[kind]/[id]/share/index.put')
  },
  stop: () => {
    return import('~~/server/api/v1/space-items/[kind]/[id]/share/index.delete')
  },
  update: () => {
    return import('~~/server/api/v1/space-items/[kind]/[id]/share/update.post')
  },
  removePerson: () => {
    return import(
      '~~/server/api/v1/space-items/[kind]/[id]/share/people/'
      + '[personId].delete'
    )
  },
  list: () => import('~~/server/api/v1/space-shares/index.get'),
  read: () => import('~~/server/api/v1/space-shares/[slug]/index.get'),
  copy: () => import('~~/server/api/v1/space-shares/[slug]/copy.post'),
  sharedSource: () => {
    return import(
      '~~/server/api/v1/space-shares/[slug]/artifacts/[artifactId]/versions/'
      + '[version].get'
    )
  },
  items: () => import('~~/server/api/v1/projects/[id]/items/index.get'),
  add: () => import('~~/server/api/v1/projects/[id]/items/index.post'),
  item: () => import('~~/server/api/v1/project-items/[itemId]/index.get'),
  itemSource: () => {
    return import('~~/server/api/v1/project-items/[itemId]/content.get')
  },
  copyItem: () => import('~~/server/api/v1/project-items/[itemId]/copy.post'),
  deleteItem: () => {
    return import('~~/server/api/v1/project-items/[itemId]/index.delete')
  },
  artifact: () => import('~~/server/api/v1/artifacts/[id]/index.get'),
  version: () => {
    return import('~~/server/api/v1/artifacts/[id]/versions/[version].get')
  },
  publicLinks: () => {
    return import('~~/server/api/v1/artifacts/[id]/shares/index.get')
  },
  progress: () => import('~~/server/api/v1/artifacts/[id]/storage/index.get'),
  save: () => import('~~/server/api/v1/artifacts/[id]/storage/[key].put'),
  document: () => import('~~/server/api/v1/documents/[id]/index.get'),
  documentSpec: () => import('~~/server/api/v1/documents/[id]/spec.get'),
  documentVersions: () => {
    return import('~~/server/api/v1/documents/[id]/versions.get')
  },
  chat: () => import('~~/server/api/v1/chats/[slug]/index.get'),
  file: () => import('~~/server/routes/files/[key].get'),
  deleteProject: () => import('~~/server/api/v1/projects/[id]/index.delete'),
}

type RouteName = keyof typeof routes

const feature = vi.fn()

vi.mock('~~/server/utils/features/guards', async importOriginal => ({
  ...await importOriginal<object>(),
  requireFeature: (...input: unknown[]) => feature(...input),
}))

describe('artifacts and documents inside an organization', () => {
  let testDb: MemoryExtractionTestDb
  let previousCi: string | undefined
  let kvValues: Map<string, string>
  let bucket: Map<string, Uint8Array>
  let viewer: Person | null
  let alice: Person
  let bob: Person
  let carol: Person
  let dave: Person
  let eve: Person
  let acme: number
  let projectId: string
  let chat: { id: string, slug: string }

  const logger = { set: vi.fn() } as never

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

  /** What the plugin does when a member leaves or is removed. */
  async function leave(person: Person) {
    await db().delete(schema.organizationMembers).where(and(
      eq(schema.organizationMembers.organizationId, acme),
      eq(schema.organizationMembers.userId, person.id),
    ))
    await endOrganizationAccess(
      db(), { userId: person.id, organizationId: acme }, logger,
    )
  }

  async function request(
    person: Person | null,
    route: RouteName,
    options: {
      params?: Record<string, string>
      query?: string
      body?: unknown
    } = {},
  ): Promise<{ status: number, payload: any, headers?: Headers }> {
    viewer = person
    kvValues.clear()

    const url = new URL(`https://besidka.com/${options.query ?? ''}`)
    const body = options.body === undefined
      ? undefined
      : JSON.stringify(options.body)
    const headers = new Headers({
      'content-type': 'application/json',
      [SPACE_HEADER]: String(acme),
      ...(body ? { 'content-length': String(body.length) } : {}),
    })
    const method = body ? 'POST' : 'GET'
    const event = {
      method,
      context: { params: options.params ?? {}, log: { set: vi.fn() } },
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
      return {
        status: 200,
        payload: await handler(event),
        headers: event.res.headers,
      }
    } catch (exception) {
      const failure = exception as { status?: number }

      if (!failure.status) {
        throw exception
      }

      return { status: failure.status, payload: failure }
    }
  }

  async function addArtifact(
    person: Person,
    values: { googleDerived?: boolean, organizationId?: number | null } = {},
  ): Promise<string> {
    const { artifactId } = await createArtifact({
      db: db(),
      storage: useArtifactBlobStore(),
      userId: person.id,
      organizationId: acme,
      kind: 'html',
      title: 'Calculator',
      content: FIRST,
      originChatId: chat.id,
      googleDerived: false,
      createdVia: 'chat',
      createdBy: 'model',
      logger,
      ...values,
    })

    return artifactId
  }

  async function addDocument(
    person: Person,
    values: Partial<typeof schema.documents.$inferInsert> = {},
    text = FIRST,
  ): Promise<string> {
    const storageKey = `${crypto.randomUUID()}.docx`
    const organizationId = values.organizationId === undefined
      ? acme
      : values.organizationId

    bucket.set(storageKey, new TextEncoder().encode(text))

    const [file] = await db().insert(schema.files).values({
      userId: person.id,
      organizationId,
      storageKey,
      name: 'Report.docx',
      size: text.length,
      type: 'application/vnd.openxmlformats-officedocument'
        + '.wordprocessingml.document',
      source: 'assistant',
    }).returning()
    const specR2Key = `spec-${storageKey}`

    bucket.set(specR2Key, new TextEncoder().encode(`{"body":"${text}"}`))

    const [document] = await db().insert(schema.documents).values({
      userId: person.id,
      organizationId,
      originChatId: chat.id,
      fileId: file!.id,
      format: 'docx',
      status: 'ready',
      title: 'Report',
      createdVia: 'chat',
      specR2Key,
      ...values,
    }).returning()

    return document!.id
  }

  async function add(kind: SpaceItemKind, person = alice): Promise<string> {
    return kind === 'artifact'
      ? await addArtifact(person)
      : await addDocument(person)
  }

  async function addNewVersion(kind: SpaceItemKind, id: string) {
    if (kind === 'document') {
      await addDocument(alice, { rootDocumentId: id, revision: 2 }, SECOND)

      return
    }

    await appendArtifactVersion({
      db: db(),
      storage: useArtifactBlobStore(),
      userId: alice.id,
      artifactId: id,
      content: SECOND,
      createdBy: 'model',
      logger,
    })
  }

  async function markGoogle(kind: SpaceItemKind) {
    await db()
      .update(kind === 'artifact' ? schema.artifacts : schema.documents)
      .set({ googleDerivedAt: new Date() })
  }

  async function setSharing(
    kind: SpaceItemKind,
    id: string,
    body: Record<string, unknown>,
    person = alice,
  ) {
    return await request(person, 'share', { params: { kind, id }, body })
  }

  async function share(
    kind: SpaceItemKind,
    id: string,
    body: Record<string, unknown>,
  ): Promise<string> {
    const { status, payload } = await setSharing(kind, id, body)

    expect([status, payload.message]).toEqual([200, undefined])

    return payload.share.slug
  }

  async function read(person: Person | null, slug: string) {
    return await request(person, 'read', { params: { slug } })
  }

  /** The bytes that a reader of the share gets, or the status of a refusal. */
  async function readBytes(person: Person, slug: string) {
    const { status, payload } = await read(person, slug)

    if (status !== 200) {
      return status
    }

    const { content } = payload

    if (content.kind === 'document') {
      const file = await request(person, 'file', {
        params: { key: content.file.storageKey },
      })

      return file.status === 200
        ? await new Response(file.payload).text()
        : file.status
    }

    const source = await request(person, 'sharedSource', {
      params: {
        slug,
        artifactId: content.artifactId,
        version: String(content.version),
      },
    })

    return source.status === 200 ? source.payload.content : source.status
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
      expect(JSON.stringify(payload)).not.toMatch(/Calculator|Report/)
    }

    return open
  }

  async function shareProject(
    audience: ProjectAudience = 'people',
    people: [Person, ProjectShareRole][] = [[bob, 'edit'], [dave, 'use']],
  ) {
    await db().update(schema.projects)
      .set({ audience, filesGivenAt: new Date() })
      .where(eq(schema.projects.id, projectId))

    for (const [person, role] of people) {
      await db().insert(schema.projectMembers).values({
        projectId, organizationId: acme, userId: person.id, role,
      } as never)
    }
  }

  async function addToProject(
    kind: SpaceItemKind,
    id: string,
    options: { person?: Person, replaces?: string } = {},
  ) {
    return await request(options.person ?? alice, 'add', {
      params: { id: projectId },
      body: {
        kind,
        id,
        ...(options.replaces ? { replaces: options.replaces } : {}),
      },
    })
  }

  async function addItem(kind: SpaceItemKind, id: string): Promise<string> {
    const { status, payload } = await addToProject(kind, id)

    expect([status, payload.message]).toEqual([200, undefined])

    return payload.items[0].id
  }

  async function itemsFor(person: Person) {
    return await request(person, 'items', { params: { id: projectId } })
  }

  async function readItem(person: Person, itemId: string) {
    return await request(person, 'item', { params: { itemId } })
  }

  async function heldFiles() {
    return (await db().select().from(schema.files)).filter((file) => {
      return file.heldByProjectId !== null
    })
  }

  async function savedBy(person: Person) {
    return (await db().select().from(schema.artifactStorage))
      .filter(row => row.viewerUserId === person.id)
  }

  async function save(person: Person, id: string, query = '') {
    return await request(person, 'save', {
      params: { id, key: 'score' }, query, body: { value: person.email },
    })
  }

  beforeEach(async () => {
    previousCi = process.env.CI
    process.env.CI = ''
    feature.mockReset()
    testDb = createMemoryExtractionTestDb()
    kvValues = new Map()
    bucket = new Map()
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
      put: async (key: string, data: BodyInit) => {
        bucket.set(key, new Uint8Array(await new Response(data).arrayBuffer()))

        return { key }
      },
      get: async (key: string) => {
        const data = bucket.get(key)

        return data
          ? {
            key,
            size: data.byteLength,
            body: new Response(data.slice()).body,
            text: async () => new TextDecoder().decode(data),
            arrayBuffer: async () => data.slice().buffer,
          }
          : null
      },
      list: async () => ({ objects: [], truncated: false }),
      delete: async (keys: string | string[]) => {
        for (const key of [keys].flat()) {
          bucket.delete(key)
        }
      },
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
    await createOrganization('other', [[eve, 'owner'], [bob, 'member']])
    projectId = await seedProject(db(), alice.id, {
      organizationId: acme, name: 'Plan',
    })
    await seedChat(db(), carol.id, { organizationId: acme })
    chat = await seedChat(db(), alice.id, {
      organizationId: acme, projectId, title: 'Launch',
    })
  })

  afterEach(() => {
    testDb.close()
    process.env.CI = previousCi
    vi.unstubAllGlobals()
  })

  describe.each(KINDS)('showing an %s', (kind) => {
    /** Every address of the original, without a share. */
    async function openOriginal(person: Person, id: string): Promise<number[]> {
      const names: RouteName[] = kind === 'artifact'
        ? ['artifact', 'version', 'publicLinks', 'progress']
        : ['document', 'documentSpec', 'documentVersions']
      const statuses: number[] = []

      for (const name of names) {
        statuses.push((await request(person, name, {
          params: { id, version: '1' },
        })).status)
      }

      return statuses
    }

    it('is private at first, also for the owner of the organization', async () => {
      const id = await add(kind)

      expect((await request(alice, 'sharing', {
        params: { kind, id },
      })).payload).toMatchObject({
        kind,
        organizationName: 'acme',
        version: 1,
        suggestedProjectId: projectId,
        share: null,
      })

      for (const person of [bob, carol, dave, eve]) {
        expect(new Set(await openOriginal(person, id))).toEqual(new Set([404]))
        expect((await request(person, 'sharing', {
          params: { kind, id },
        })).status).toBe(404)
        expect((await setSharing(kind, id, {
          audience: 'organization',
        }, person)).status).toBe(404)
        expect((await request(person, 'list', {
          query: '?list=with-me',
        })).payload.items ?? []).toEqual([])
      }
    })

    it('opens to nobody outside the chosen people', async () => {
      const id = await add(kind)
      const slug = await share(kind, id, {
        audience: 'people', email: bob.email,
      })

      expect(await openTo(slug)).toEqual(['alice', 'bob'])
      expect((await read(null, slug)).status).toBe(401)
      expect(await readBytes(bob, slug)).toBe(FIRST)
      expect((await request(bob, 'list', {
        query: '?list=with-me',
      })).payload.items)
        .toMatchObject([{ slug, kind, authorName: 'alice', itemId: null }])
      expect((await request(carol, 'list', {
        query: '?list=with-me',
      })).payload.items).toEqual([])
    })

    it('opens to everyone in the organization', async () => {
      const slug = await share(kind, await add(kind), {
        audience: 'organization',
      })

      expect(await openTo(slug)).toEqual(['alice', 'bob', 'carol', 'dave'])
    })

    it('opens to the people of the chosen project', async () => {
      const id = await add(kind)

      await shareProject('people', [[bob, 'use']])

      const slug = await share(kind, id, { audience: 'project', projectId })

      expect(await openTo(slug)).toEqual(['alice', 'bob'])
      expect((await request(bob, 'list', {
        query: `?list=with-me&projectId=${projectId}`,
      })).payload.items).toHaveLength(1)

      await db().delete(schema.projectMembers)

      expect(await openTo(slug)).toEqual(['alice'])
    })

    it('refuses a project that the author cannot open', async () => {
      const id = await add(kind)
      const foreign = await seedProject(db(), carol.id, {
        organizationId: acme, name: 'Secret',
      })
      const { status, payload } = await setSharing(kind, id, {
        audience: 'project', projectId: foreign,
      })

      expect(status).toBe(409)
      expect(JSON.stringify(payload)).not.toContain('Secret')
    })

    it('never opens the original or the chat where it was made', async () => {
      const id = await add(kind)
      const slug = await share(kind, id, { audience: 'organization' })

      expect(new Set(await openOriginal(bob, id))).toEqual(new Set([404]))
      expect((await request(bob, 'chat', {
        params: { slug: chat.slug },
      })).status).toBe(404)

      const page = JSON.stringify((await read(bob, slug)).payload)

      expect(page).not.toContain(chat.id)
      expect(page).not.toContain(chat.slug)
      expect(page).not.toContain('Launch')
    })

    it('shows a new version only after "Update"', async () => {
      const id = await add(kind)
      const slug = await share(kind, id, { audience: 'organization' })

      await addNewVersion(kind, id)

      expect((await request(alice, 'sharing', {
        params: { kind, id },
      })).payload.share).toMatchObject({ version: 1, hasChanges: true })
      expect(await readBytes(bob, slug)).toBe(FIRST)
      expect((await setSharing(kind, id, {
        audience: 'people', email: bob.email,
      })).status).toBe(200)
      expect(await readBytes(bob, slug)).toBe(FIRST)

      expect((await request(alice, 'update', {
        params: { kind, id }, body: {},
      })).payload.share).toMatchObject({ slug, version: 2, hasChanges: false })
      expect(await readBytes(bob, slug)).toBe(SECOND)
    })

    it('closes when the author stops, and gets a new address', async () => {
      const id = await add(kind)
      const slug = await share(kind, id, { audience: 'organization' })
      const { content } = (await read(bob, slug)).payload

      await request(alice, 'stop', { params: { kind, id } })

      expect(await openTo(slug)).toEqual([])

      if (kind === 'document') {
        expect((await request(bob, 'file', {
          params: { key: content.file.storageKey },
        })).status).toBe(403)
      }

      expect(await share(kind, id, { audience: 'organization' }))
        .not.toBe(slug)
    })

    it('closes for a removed person, and for good with the author', async () => {
      const id = await add(kind)
      const slug = await share(kind, id, {
        audience: 'people', email: bob.email,
      })
      const second = await setSharing(kind, id, {
        audience: 'people', email: carol.email,
      })
      const personId = second.payload.share.people.find((person: any) => {
        return person.email === bob.email
      }).id

      expect(await openTo(slug)).toEqual(['alice', 'bob', 'carol'])
      expect((await request(alice, 'removePerson', {
        params: { kind, id, personId },
      })).status).toBe(200)
      expect(await openTo(slug)).toEqual(['alice', 'carol'])

      await leave(alice)

      expect(await openTo(slug)).toEqual([])
      expect(await db().select().from(schema.spaceShares)).toEqual([])
    })

    it('names Google data and asks first', async () => {
      const id = await add(kind)

      await markGoogle(kind)

      const refused = await setSharing(kind, id, { audience: 'organization' })

      expect(refused.status).toBe(409)
      expect(refused.payload.message).toContain('Google')
      expect((await request(alice, 'list', {
        query: '?list=by-me',
      })).payload.items).toEqual([])

      const slug = await share(kind, id, {
        audience: 'organization', includeGoogleContent: true,
      })

      expect((await request(alice, 'update', {
        params: { kind, id }, body: {},
      })).status).toBe(409)

      expect((await setSharing(kind, id, {
        audience: 'people', email: bob.email,
      })).status).toBe(409)
      expect((await setSharing(kind, id, { audience: 'people' })).status)
        .toBe(200)
      expect((await setSharing(kind, id, {
        audience: 'organization',
      })).status).toBe(409)

      await share(kind, id, {
        audience: 'organization', includeGoogleContent: true,
      })

      const copy = await request(bob, 'copy', { params: { slug }, body: {} })
      const rows = kind === 'artifact'
        ? await db().select().from(schema.artifacts)
        : await db().select().from(schema.documents)
      const copied = rows.find(row => row.userId === bob.id)

      expect(copy.status).toBe(200)
      expect(copied!.googleDerivedAt).not.toBeNull()
    })

    it('gives a reader a copy that stays', async () => {
      const id = await add(kind)
      const slug = await share(kind, id, { audience: 'organization' })

      expect((await request(eve, 'copy', {
        params: { slug }, body: {},
      })).status).toBe(404)

      const { payload: copy } = await request(bob, 'copy', {
        params: { slug }, body: {},
      })

      await request(alice, 'stop', { params: { kind, id } })

      expect(copy.kind).toBe(kind)
      expect(copy.id).not.toBe(id)
      expect((await openOriginal(bob, copy.id))[0]).toBe(200)
      expect((await openOriginal(alice, copy.id))[0]).toBe(404)
    })

    it('stays out of the personal space and of a turned off feature', async () => {
      const personal = kind === 'artifact'
        ? await addArtifact(alice, { organizationId: null })
        : await addDocument(alice, { organizationId: null })

      expect((await setSharing(kind, personal, {
        audience: 'organization',
      })).status).toBe(400)

      const slug = await share(kind, await add(kind), {
        audience: 'organization',
      })

      feature.mockImplementation(() => {
        throw Object.assign(new Error('Off'), { status: 403 })
      })

      expect((await read(bob, slug)).status).toBe(403)
      expect((await request(bob, 'copy', {
        params: { slug }, body: {},
      })).status).toBe(403)
    })
  })

  it('shows a colleague no other version of the artifact', async () => {
    const id = await addArtifact(alice)
    const slug = await share('artifact', id, { audience: 'organization' })

    await addNewVersion('artifact', id)

    const open = async (person: Person, version: string, artifactId = id) => {
      return (await request(person, 'sharedSource', {
        params: { slug, artifactId, version },
      })).status
    }

    expect(await open(bob, '1')).toBe(200)
    expect(await open(bob, '2')).toBe(404)
    expect(await open(eve, '1')).toBe(404)
    expect(await open(bob, '1', await addArtifact(alice))).toBe(404)
  })

  it('shows a colleague no other revision of the document', async () => {
    const id = await addDocument(alice)

    await share('document', id, { audience: 'organization' })
    await addNewVersion('document', id)

    const files = await db().select().from(schema.files)

    expect(files).toHaveLength(2)
    expect((await request(bob, 'file', {
      params: { key: files[0]!.storageKey },
    })).status).toBe(200)
    expect((await request(bob, 'file', {
      params: { key: files[1]!.storageKey },
    })).status).toBe(403)
  })

  it('keeps the file name of the shared version until "Update"', async () => {
    const id = await addDocument(alice)
    const slug = await share('document', id, { audience: 'organization' })

    await db().update(schema.files).set({ name: 'Salaries.docx' })

    const { payload: page } = await read(bob, slug)
    const { file } = page.content

    expect(file.name).toBe('Report.docx')
    expect(JSON.stringify(page)).not.toContain('Salaries')

    const { headers } = await request(bob, 'file', {
      params: { key: file.storageKey }, query: '?download=1',
    })

    expect(headers!.get('content-disposition')).toContain('Report.docx')
    expect(headers!.get('content-disposition')).not.toContain('Salaries')
  })

  it('does not take a new document for a deleted one', async () => {
    await shareProject()

    const id = await addDocument(alice)
    const itemId = await addItem('document', id)

    await share('document', id, { audience: 'organization' })
    await db().delete(schema.documents)

    const next = await addDocument(alice, { title: 'Holiday' }, SECOND)

    expect(next).toBe(id)

    const { payload: sharing } = await request(alice, 'sharing', {
      params: { kind: 'document', id: next },
    })

    expect(sharing.addedItems).toEqual([])
    expect(sharing.share).toBeNull()

    const { payload } = await addToProject('document', next)

    expect(payload.items).toHaveLength(2)
    expect((await readItem(bob, itemId)).payload.title).toBe('Report')
  })

  it('closes the files too while documents are turned off', async () => {
    const id = await addDocument(alice)

    await shareProject()

    const itemId = await addItem('document', id)

    await share('document', id, { audience: 'organization' })

    const { payload } = await readItem(bob, itemId)
    const [own] = (await db().select().from(schema.files))
      .filter(file => file.heldByProjectId === null)
    const keys = [own!.storageKey, payload.content.file.storageKey]
    const open = async (person: Person) => {
      return await Promise.all(keys.map(async (key) => {
        return (await request(person, 'file', { params: { key } })).status
      }))
    }

    expect(await open(bob)).toEqual([200, 200])

    await db().update(schema.organizations)
      .set({ featureRules: { documents: 'off' } })
      .where(eq(schema.organizations.id, acme))

    expect(await open(bob)).toEqual([403, 403])
    expect((await open(alice))[0]).toBe(200)
  })

  it('closes an artifact that the site took down or the author deleted', async () => {
    const id = await addArtifact(alice)
    const slug = await share('artifact', id, { audience: 'organization' })

    await db().update(schema.artifacts).set({ takedownAt: new Date() })

    expect(await openTo(slug)).toEqual([])
    expect((await request(bob, 'sharedSource', {
      params: { slug, artifactId: id, version: '1' },
    })).status).not.toBe(200)

    await db().update(schema.artifacts).set({ takedownAt: null })
    await deleteArtifacts({
      db: db(),
      storage: useArtifactBlobStore(),
      userId: alice.id,
      artifactIds: [id],
      logger,
    })

    expect(await openTo(slug)).toEqual([])
    expect(await db().select().from(schema.spaceShares)).toEqual([])
  })

  it('sweeps a share of an artifact that is gone', async () => {
    await share('artifact', await addArtifact(alice), {
      audience: 'organization',
    })
    await deleteOrphanedSpaceShares(db())

    expect(await db().select().from(schema.spaceShares)).toHaveLength(1)

    await db().delete(schema.artifactVersions)
    await db().delete(schema.artifacts)
    await deleteOrphanedSpaceShares(db())

    expect(await db().select().from(schema.spaceShares)).toEqual([])
  })

  describe('saved progress of a colleague', () => {
    it('is their own, and nobody else gets one', async () => {
      const id = await addArtifact(alice)
      const slug = await share('artifact', id, {
        audience: 'people', email: bob.email,
      })
      const query = `?share=${slug}`

      expect((await save(alice, id)).status).toBe(200)
      expect((await save(bob, id)).status).toBe(404)
      expect((await save(bob, id, query)).status).toBe(200)
      expect((await save(carol, id, query)).status).toBe(404)
      expect((await save(eve, id, query)).status).toBe(404)

      const progress = async (person: Person) => {
        return JSON.stringify((await request(person, 'progress', {
          params: { id }, query,
        })).payload)
      }

      expect(await progress(bob)).toContain(bob.email)
      expect(await progress(bob)).not.toContain(alice.email)
      expect(await progress(alice)).not.toContain(bob.email)

      await request(alice, 'stop', { params: { kind: 'artifact', id } })

      expect((await save(bob, id, query)).status).toBe(404)
    })

    it('comes with AI requests on the key of the organization', async () => {
      const id = await addArtifact(alice)

      await shareProject()

      const itemId = await addItem('artifact', id)
      const slug = await share('artifact', id, {
        audience: 'people', email: bob.email,
      })
      const accessOf = (person: Person, artifactId: string) => {
        return resolveArtifactViewerAccess({
          db: db(), viewerUserId: person.id, artifactId, shareSlug: slug,
        })
      }
      const [shared, item] = await Promise.all([
        accessOf(bob, id), accessOf(bob, itemId),
      ])

      expect(shared).toMatchObject({
        ownerUserId: alice.id, viewerUserId: bob.id, spaceId: acme,
      })
      expect(item).toMatchObject({
        ownerUserId: null, viewerUserId: bob.id, spaceId: acme,
      })
      expect(item.artifactInternalId).toBeLessThan(0)
      expect(shared.keyScope).toEqual(
        (await accessOf(bob, await addArtifact(bob))).keyScope,
      )
      await expect(accessOf(carol, id)).rejects.toMatchObject({ status: 404 })
      await expect(accessOf(carol, itemId))
        .rejects.toMatchObject({ status: 404 })
    })

    it('stays while it is shared, and goes after 30 days', async () => {
      const id = await addArtifact(alice)
      const slug = await share('artifact', id, { audience: 'organization' })
      const later = new Date(Date.now() + 31 * DAY_IN_MS)

      await save(bob, id, `?share=${slug}`)
      await save(alice, id)
      await sweepViewerArtifactStorage({ db: db(), now: later })

      expect(await savedBy(bob)).toHaveLength(1)

      await request(alice, 'stop', { params: { kind: 'artifact', id } })
      await sweepViewerArtifactStorage({ db: db(), now: new Date() })

      expect(await savedBy(bob)).toHaveLength(1)

      await sweepViewerArtifactStorage({ db: db(), now: later })

      expect(await savedBy(bob)).toEqual([])
      expect(await savedBy(alice)).toHaveLength(1)
    })

    it('goes with a member who leaves', async () => {
      const id = await addArtifact(alice)
      const slug = await share('artifact', id, { audience: 'organization' })

      await save(bob, id, `?share=${slug}`)
      await save(alice, id)
      await leave(bob)

      expect(await savedBy(bob)).toEqual([])
      expect(await savedBy(alice)).toHaveLength(1)
    })
  })

  describe.each(KINDS)('giving an %s to a project', (kind) => {
    async function readItemBytes(person: Person, itemId: string) {
      const { status, payload } = await readItem(person, itemId)

      if (status !== 200) {
        return status
      }

      if (payload.content.kind === 'artifact') {
        return (await request(person, 'itemSource', {
          params: { itemId },
        })).payload.content
      }

      return await new Response((await request(person, 'file', {
        params: { key: payload.content.file.storageKey },
      })).payload).text()
    }

    it('opens it to the people of the project only', async () => {
      await shareProject()

      const id = await add(kind)
      const itemId = await addItem(kind, id)

      expect((await itemsFor(bob)).payload).toMatchObject({
        canChange: true,
        items: [{
          id: itemId, kind, revision: 1, addedByName: 'alice',
        }],
      })
      expect((await itemsFor(dave)).payload.canChange).toBe(false)

      for (const person of [alice, bob, dave]) {
        expect(await readItemBytes(person, itemId)).toBe(FIRST)
      }

      const [held] = await heldFiles()

      for (const person of [carol, eve]) {
        expect((await itemsFor(person)).status).toBe(404)
        expect((await readItem(person, itemId)).status).toBe(404)
        expect((await request(person, 'itemSource', {
          params: { itemId },
        })).status).toBe(404)
        expect((await request(person, 'copyItem', {
          params: { itemId }, body: {},
        })).status).toBe(404)
        expect((await request(person, 'deleteItem', {
          params: { itemId },
        })).status).toBe(404)
        expect((await request(person, 'file', {
          params: { key: held!.storageKey },
        })).status).toBe(403)
      }
    })

    it('keeps the original and its chat private', async () => {
      await shareProject()

      const id = await add(kind)
      const itemId = await addItem(kind, id)
      const page = JSON.stringify((await readItem(bob, itemId)).payload)

      expect(page).not.toContain(chat.id)
      expect(page).not.toContain('Launch')
      expect((await request(bob, 'chat', {
        params: { slug: chat.slug },
      })).status).toBe(404)
      expect((await request(
        bob, kind === 'artifact' ? 'artifact' : 'document', { params: { id } },
      )).status).toBe(404)
    })

    it('names only the items of this original', async () => {
      await shareProject()

      const addedItems = async (id: string) => {
        return (await request(alice, 'sharing', { params: { kind, id } }))
          .payload.addedItems
      }
      const id = await add(kind)
      const itemId = await addItem(kind, id)

      expect(await addedItems(await add(kind))).toEqual([])

      await addNewVersion(kind, id)

      expect(await addedItems(id)).toEqual([{ itemId, projectId }])
    })

    it('takes a new version from a person who can edit', async () => {
      await shareProject()

      const id = await add(kind)
      const itemId = await addItem(kind, id)

      expect((await addToProject(kind, await add(kind, dave), {
        person: dave, replaces: itemId,
      })).status).toBe(403)

      await addNewVersion(kind, id)

      expect(await readItemBytes(bob, itemId)).toBe(FIRST)
      expect((await addToProject(kind, id, {
        replaces: itemId,
      })).payload.items).toMatchObject([{ id: itemId, revision: 2 }])
      expect(await readItemBytes(bob, itemId)).toBe(SECOND)

      const { payload } = await addToProject(kind, await add(kind, bob), {
        person: bob, replaces: itemId,
      })

      expect(payload.items).toMatchObject([{
        id: itemId, revision: 3, addedByName: 'alice', changedByName: 'bob',
      }])
      expect(await heldFiles()).toHaveLength(kind === 'artifact' ? 1 : 2)
      expect((await heldFiles()).every(file => file.expiresAt === null))
        .toBe(true)
    })

    it('stays when its author leaves or deletes the account', async () => {
      await shareProject()

      const itemId = await addItem(kind, await add(kind))

      await db().update(schema.projects)
        .set({ userId: bob.id })
        .where(eq(schema.projects.id, projectId))
      await db().update(schema.files)
        .set({ userId: bob.id })
      await leave(alice)

      expect((await readItem(alice, itemId)).status).toBe(404)
      expect(await readItemBytes(dave, itemId)).toBe(FIRST)

      await purgeUserData({ userId: alice.id })
      await db().delete(schema.users).where(eq(schema.users.id, alice.id))

      expect(await readItemBytes(dave, itemId)).toBe(FIRST)
      expect((await itemsFor(dave)).payload.items)
        .toMatchObject([{ id: itemId, addedByName: null }])
    })

    it('goes for good, together with its files', async () => {
      await shareProject()

      const id = await add(kind)
      const itemId = await addItem(kind, id)
      const objects = bucket.size

      expect((await request(dave, 'deleteItem', {
        params: { itemId },
      })).status).toBe(403)
      expect((await request(bob, 'deleteItem', {
        params: { itemId },
      })).payload.items).toEqual([])
      expect((await readItem(alice, itemId)).status).toBe(404)
      expect(await heldFiles()).toEqual([])
      expect(bucket.size).toBe(objects - (kind === 'artifact' ? 1 : 2))
      expect((await request(alice, kind, { params: { id } })).status).toBe(200)
    })

    it('goes with the project', async () => {
      await shareProject()

      const itemId = await addItem(kind, await add(kind))

      expect((await request(alice, 'deleteProject', {
        params: { id: projectId },
      })).status).toBe(200)
      expect((await readItem(alice, itemId)).status).toBe(404)
      expect(await db().select().from(schema.projectItems)).toEqual([])
      expect(await heldFiles()).toEqual([])
    })

    it('gives a person a private copy', async () => {
      await shareProject()

      const itemId = await addItem(kind, await add(kind))
      const { status, payload } = await request(dave, 'copyItem', {
        params: { itemId }, body: {},
      })

      expect(status).toBe(200)
      expect((await request(dave, kind, {
        params: { id: payload.id },
      })).status).toBe(200)
      expect((await request(bob, kind, {
        params: { id: payload.id },
      })).status).toBe(404)
    })

    it('refuses Google content and a private project', async () => {
      const id = await add(kind)

      expect((await addToProject(kind, id)).status).toBe(409)

      await shareProject()
      await markGoogle(kind)

      const { status, payload } = await addToProject(kind, id)

      expect(status).toBe(409)
      expect(payload.message).toContain('Google')
      expect(await heldFiles()).toEqual([])
    })

    it('refuses an item of somebody else and of another project', async () => {
      await shareProject()

      const foreign = await add(kind, carol)
      const itemId = await addItem(kind, await add(kind))

      expect((await addToProject(kind, foreign)).status).toBe(404)

      const mine = projectId

      projectId = await seedProject(db(), alice.id, {
        organizationId: acme, name: 'Another',
      })
      await shareProject('organization', [])

      expect((await addToProject(kind, await add(kind), {
        replaces: itemId,
      })).status).toBe(404)

      projectId = mine

      expect((await itemsFor(alice)).payload.items)
        .toMatchObject([{ id: itemId, revision: 1 }])
    })

    it('leaves nothing when the storage of the organization is full', async () => {
      await shareProject()

      const id = await add(kind)

      await db().insert(schema.files).values({
        userId: alice.id,
        organizationId: acme,
        heldByProjectId: projectId,
        storageKey: 'huge',
        name: 'huge',
        size: 10 ** 15,
        type: 'text/plain',
      })

      const { status, payload } = await addToProject(kind, id)

      expect(status).toBeGreaterThanOrEqual(400)
      expect(payload.message).toMatch(/storage|full/i)
      expect(await heldFiles()).toHaveLength(1)
      expect(await db().select().from(schema.projectItems)).toEqual([])
    })
  })

  describe('an artifact of a project', () => {
    it('keeps the progress of each person apart', async () => {
      await shareProject()

      const id = await addArtifact(alice)
      const itemId = await addItem('artifact', id)

      expect((await save(alice, id)).status).toBe(200)
      expect((await save(bob, itemId)).status).toBe(200)
      expect((await save(dave, itemId)).status).toBe(200)
      expect((await save(carol, itemId)).status).toBe(404)
      expect(await savedBy(alice)).toHaveLength(1)

      const { payload } = await request(alice, 'progress', {
        params: { id: itemId },
      })

      expect(JSON.stringify(payload)).not.toContain('@')

      await leave(dave)

      expect(await savedBy(dave)).toEqual([])
      expect(await savedBy(bob)).toHaveLength(1)

      await sweepViewerArtifactStorage({
        db: db(), now: new Date(Date.now() + 90 * DAY_IN_MS),
      })

      expect(await savedBy(bob)).toHaveLength(1)

      await request(bob, 'deleteItem', { params: { itemId } })

      expect(await savedBy(bob)).toEqual([])
      expect(await savedBy(alice)).toHaveLength(1)
    })

    it('closes with a takedown, also after the original is gone', async () => {
      await shareProject()

      const id = await addArtifact(alice)
      const itemId = await addItem('artifact', id)

      await db().update(schema.artifacts).set({ takedownAt: new Date() })

      expect((await readItem(bob, itemId)).status).toBe(404)
      expect((await request(bob, 'itemSource', {
        params: { itemId },
      })).status).toBe(404)
      expect((await save(bob, itemId)).status).toBe(404)
      expect((await itemsFor(bob)).payload.items)
        .toMatchObject([{ id: itemId, isTakenDown: true }])
      expect((await addToProject('artifact', id)).status).toBe(451)

      await purgeUserData({ userId: alice.id })
      await db().delete(schema.artifactVersions)
      await db().delete(schema.artifacts)

      expect((await readItem(bob, itemId)).status).toBe(404)
    })
  })
})
