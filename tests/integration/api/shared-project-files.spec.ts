import type { OrganizationRole } from '#shared/utils/organizations'
import type {
  ProjectAudience,
  ProjectShareRole,
} from '#shared/utils/project-sharing'
import type {
  MemoryExtractionTestDb,
} from '../../setup/helpers/memory-extraction-db'
import { and, eq } from 'drizzle-orm'
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import { PROJECT_FILES_NOT_CONFIRMED_CODE } from '#shared/utils/project-sharing'
import { KNOWLEDGE_LIMITS } from '#shared/utils/project-knowledge-policy'
import { SPACE_HEADER } from '#shared/utils/spaces'
import * as schema from '~~/server/db/schema'
import { purgeUserData } from '~~/server/utils/account/purge-user-data'
import {
  decodePublicId,
  encodePublicId,
} from '~~/server/utils/custom-db-types'
import {
  getOwnedFilesByStorageKeys,
  recomputeUserFileExpiry,
} from '~~/server/utils/files/file-governance'
import { removeKnowledgeItems } from '~~/server/utils/knowledge/ingest'
import { loadKnowledgeSendData } from '~~/server/utils/knowledge/send-data'
import {
  addMcpProjectText,
  deleteMcpKnowledgeItems,
  getMcpProject,
  readMcpKnowledgeItem,
} from '~~/server/utils/mcp/private/projects'
import { endOrganizationAccess } from '~~/server/utils/organizations/end-work'
import {
  loadOrganizationStorage,
  ORGANIZATION_STORAGE_FULL_CODE,
} from '~~/server/utils/organizations/storage'
import { findOpenProject } from '~~/server/utils/projects/access'
import {
  createMemoryExtractionTestDb,
  seedProject,
  seedUser,
} from '../../setup/helpers/memory-extraction-db'

const DAY_IN_MS = 24 * 60 * 60 * 1000
const TEXT = 'The launch of Aurora is on the fifth of May.'
const PDF = '%PDF-1.7 the original'

interface Person {
  id: number
  email: string
}

const routes = {
  summary: () => import('~~/server/api/v1/projects/[id]/knowledge/index.get'),
  addItems: () => {
    return import('~~/server/api/v1/projects/[id]/knowledge/items/index.post')
  },
  addNote: () => {
    return import('~~/server/api/v1/projects/[id]/knowledge/notes/index.post')
  },
  mode: () => import('~~/server/api/v1/projects/[id]/knowledge/mode.patch'),
  commit: () => import('~~/server/api/v1/projects/[id]/knowledge/commit.post'),
  itemText: () => {
    return import(
      '~~/server/api/v1/projects/[id]/knowledge/items/[itemId]/text/index.get'
    )
  },
  original: () => {
    return import(
      '~~/server/api/v1/projects/[id]/knowledge/items/[itemId]/original.get'
    )
  },
  changeItem: () => {
    return import(
      '~~/server/api/v1/projects/[id]/knowledge/items/[itemId]/index.patch'
    )
  },
  removeItem: () => {
    return import(
      '~~/server/api/v1/projects/[id]/knowledge/items/[itemId]/index.delete'
    )
  },
  upload: () => {
    return import(
      '~~/server/api/v1/projects/[id]/knowledge/originals/index.put'
    )
  },
  cancelUpload: () => {
    return import(
      '~~/server/api/v1/projects/[id]/knowledge/originals/[fileId].delete'
    )
  },
  download: () => import('~~/server/routes/files/[key].get'),
  library: () => import('~~/server/api/v1/files/index.get'),
  sharing: () => import('~~/server/api/v1/projects/[id]/sharing/index.get'),
  share: () => import('~~/server/api/v1/projects/[id]/sharing/index.patch'),
  addPerson: () => {
    return import('~~/server/api/v1/projects/[id]/sharing/people/index.post')
  },
  removePerson: () => {
    return import(
      '~~/server/api/v1/projects/[id]/sharing/people/[personId].delete'
    )
  },
  handOver: () => {
    return import('~~/server/api/v1/projects/[id]/sharing/owner.post')
  },
  deleteProject: () => import('~~/server/api/v1/projects/[id]/index.delete'),
}

type RouteName = keyof typeof routes

vi.mock('~~/server/utils/features/guards', async importOriginal => ({
  ...await importOriginal<object>(),
  requireFeature: vi.fn(),
}))

describe('files of shared projects', () => {
  let testDb: MemoryExtractionTestDb
  let previousCi: string | undefined
  let bucket: Map<string, Uint8Array>
  let failsDelete: boolean
  /** Runs once when a stored file is read. */
  let onRead: (() => Promise<void>) | null
  let clearedKeys: string[]
  let viewer: Person | null
  let alice: Person
  let bob: Person
  let carol: Person
  let eve: Person
  let acme: number
  let projectId: string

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

  async function join(person: Person, role: OrganizationRole = 'member') {
    await db().insert(schema.organizationMembers).values({
      organizationId: acme, userId: person.id, role,
    })
  }

  /** What the plugin does when a member leaves or is removed. */
  async function leave(person: Person) {
    await db().delete(schema.organizationMembers).where(and(
      eq(schema.organizationMembers.organizationId, acme),
      eq(schema.organizationMembers.userId, person.id),
    ))
    await endOrganizationAccess(
      db(),
      { userId: person.id, organizationId: acme },
      { set: vi.fn() } as never,
    )
  }

  async function deleteAccount(person: Person) {
    await purgeUserData({ userId: person.id })
    await db().delete(schema.users).where(eq(schema.users.id, person.id))
  }

  async function request(
    person: Person | null,
    route: RouteName,
    options: {
      params?: Record<string, string>
      query?: string
      body?: unknown
      data?: string
      headers?: Record<string, string>
    } = {},
  ): Promise<{ status: number, payload: any }> {
    viewer = person

    const url = new URL(`https://besidka.com/${options.query ?? ''}`)
    const headers = new Headers({
      'content-type': 'application/json',
      [SPACE_HEADER]: String(acme),
      ...options.headers,
    })
    const body = options.data
      ?? (options.body === undefined ? undefined : JSON.stringify(options.body))
    const method = body ? 'POST' : 'GET'
    const event = {
      method,
      context: {
        params: { id: projectId, ...options.params }, log: { set: vi.fn() },
      },
      path: `${url.pathname}${url.search}`,
      url,
      headers,
      req: new Request(url, { method, headers, body }),
      res: { headers: new Headers(), status: 200 },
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

  async function addLibraryFile(
    person: Person,
    name: string,
    values: Partial<typeof schema.files.$inferInsert> = {},
  ) {
    const storageKey = `${name}-${crypto.randomUUID()}.pdf`
    const data = new TextEncoder().encode(PDF)

    bucket.set(storageKey, data)

    const [file] = await db().insert(schema.files).values({
      userId: person.id,
      organizationId: acme,
      storageKey,
      name,
      size: data.byteLength,
      type: 'application/pdf',
      source: 'upload',
      ...values,
    }).returning()

    return file!
  }

  async function addItem(
    person: Person,
    fields: Record<string, unknown> = {},
    id = projectId,
  ) {
    return await request(person, 'addItems', {
      params: { id },
      body: {
        commit: true,
        items: [{
          ...(fields.fileId
            ? {}
            : { title: 'plan.md', mediaType: 'text/markdown' }),
          extractor: 'text',
          extractStatus: 'ready',
          text: TEXT,
          ...fields,
        }],
      },
    })
  }

  async function upload(person: Person, data = PDF) {
    return await request(person, 'upload', {
      data,
      headers: { 'content-type': 'application/pdf', 'x-filename': 'a.pdf' },
    })
  }

  async function share(
    audience: ProjectAudience | null,
    options: { everyoneRole?: ProjectShareRole, givesFiles?: boolean } = {},
  ) {
    return await request(alice, 'share', { body: { audience, ...options } })
  }

  async function add(person: Person, role: ProjectShareRole): Promise<string> {
    const { status, payload } = await request(alice, 'addPerson', {
      body: { email: person.email, role },
    })

    expect(status).toBe(200)

    return payload.people.find((row: any) => row.email === person.email).id
  }

  async function shareWith(person: Person, role: ProjectShareRole) {
    expect((await share('people', { givesFiles: true })).status).toBe(200)

    return await add(person, role)
  }

  /** A private chat of the person with a message that shows something. */
  async function addMessage(person: Person, part: Record<string, unknown>) {
    const slug = crypto.randomUUID()
    const [chat] = await db().insert(schema.chats)
      .values({ userId: person.id, organizationId: acme, slug })
      .returning()

    await db().insert(schema.messages).values({
      chatId: chat!.id,
      publicId: slug,
      role: 'user',
      parts: [part] as never,
      tools: [],
    })
  }

  async function fileRow(id: string) {
    return await db().query.files.findFirst({ where: { id } })
  }

  async function itemsOf(id = projectId) {
    return await db().query.projectKnowledgeItems.findMany({
      where: { projectId: decodePublicId(id) as never },
    })
  }

  async function heldFiles() {
    return await db().query.files.findMany({
      where: { heldByProjectId: { isNotNull: true } },
    })
  }

  async function download(person: Person | null, storageKey: string) {
    return await request(person, 'download', { params: { key: storageKey } })
  }

  async function setLimit(bytes: number | null) {
    await db().update(schema.organizations)
      .set({ storageLimitBytes: bytes })
      .where(eq(schema.organizations.id, acme))
  }

  async function usedBytes() {
    return (await loadOrganizationStorage(db(), acme)).usedBytes
  }

  beforeEach(async () => {
    previousCi = process.env.CI
    process.env.CI = ''
    testDb = createMemoryExtractionTestDb()
    bucket = new Map()
    failsDelete = false
    onRead = null
    clearedKeys = []
    vi.stubGlobal('useDb', () => testDb.db)
    vi.stubGlobal('useKV', () => ({
      get: async () => null,
      put: async () => {},
      delete: async (key: string) => {
        clearedKeys.push(key)
      },
      list: async () => ({ keys: [], list_complete: true }),
    }))
    vi.stubGlobal('useFileStorage', () => ({
      put: async (key: string, value: BodyInit) => {
        bucket.set(key, new Uint8Array(await new Response(value).arrayBuffer()))

        return { key }
      },
      get: async (key: string) => {
        const run = onRead

        onRead = null
        await run?.()

        const data = bucket.get(key)

        return data
          ? {
            size: data.byteLength,
            body: new Response(data.slice()).body,
            text: async () => new TextDecoder().decode(data),
            arrayBuffer: async () => data.slice().buffer,
          }
          : null
      },
      list: async ({ prefix }: { prefix: string }) => ({
        objects: [...bucket.keys()]
          .filter(key => key.startsWith(prefix))
          .map(key => ({ key, uploaded: new Date() })),
        truncated: false,
      }),
      delete: async (keys: string | string[]) => {
        if (failsDelete) {
          throw new Error('r2 down')
        }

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
            token: `token-${viewer.id}`,
            activeOrganizationId: null,
          },
        }
        : null
    })
    vi.stubGlobal('useAnalytics', () => undefined)
    vi.stubGlobal('assertNotCrossSiteRequest', () => {})
    vi.stubGlobal('useUnauthorizedError', () => {
      throw Object.assign(new Error('Unauthorized'), { status: 401 })
    })

    alice = await createPerson('alice')
    bob = await createPerson('bob')
    carol = await createPerson('carol')
    eve = await createPerson('eve')

    const [organization] = await db().insert(schema.organizations)
      .values({ name: 'acme', slug: 'acme' })
      .returning()

    acme = organization!.id
    await join(carol, 'owner')
    await join(alice)
    await join(bob)
    projectId = await seedProject(db(), alice.id, {
      organizationId: acme, name: 'Plan',
    })
  })

  afterEach(() => {
    testDb.close()
    process.env.CI = previousCi
    vi.unstubAllGlobals()
  })

  describe('giving the files to the organization', () => {
    it('asks first, and then moves the files out of the library', async () => {
      const file = await addLibraryFile(alice, 'deck')

      expect((await addItem(alice, { fileId: file.id })).payload.items)
        .toHaveLength(1)

      const refused = await share('organization')

      expect(refused.status).toBe(409)
      expect(refused.payload.code).toBe(PROJECT_FILES_NOT_CONFIRMED_CODE)
      expect((await request(alice, 'sharing')).payload)
        .toMatchObject({ audience: null, filesCount: 1, hasGivenFiles: false })
      expect((await fileRow(file.id))!.heldByProjectId).toBeNull()

      expect((await share('organization', { givesFiles: true })).payload)
        .toMatchObject({ hasGivenFiles: true, filesCount: 1 })
      expect(await fileRow(file.id)).toMatchObject({
        heldByProjectId: projectId, organizationId: acme,
      })
      expect(clearedKeys).toContain(`storage-stats:${alice.id}`)
      expect((await request(alice, 'library')).payload.files).toEqual([])
      expect(await usedBytes()).toBe(PDF.length + TEXT.length)
    })

    it('takes several files and refuses only the same one twice', async () => {
      const deck = await addLibraryFile(alice, 'deck')
      const offer = await addLibraryFile(alice, 'offer')

      await addItem(alice, { fileId: deck.id })
      expect((await addItem(alice, {
        fileId: offer.id, text: 'The offer.',
      })).status).toBe(200)

      const { status, payload } = await addItem(alice, {
        fileId: offer.id, text: 'Another text.',
      })

      expect([status, payload.message]).toEqual([409, 'File already added'])
      expect(await itemsOf()).toHaveLength(2)
    })

    it('asks nothing for a project without files', async () => {
      expect((await share('organization')).status).toBe(200)
      expect((await request(alice, 'summary')).payload)
        .toMatchObject({ canEdit: true, organizationStorage: { usedBytes: 0 } })
    })

    it('copies a file that another project of the owner uses', async () => {
      const file = await addLibraryFile(alice, 'deck')
      const otherId = await seedProject(db(), alice.id, {
        organizationId: acme, name: 'Mine',
      })

      await addItem(alice, { fileId: file.id })
      await addItem(alice, { fileId: file.id }, otherId)
      expect((await share('people', { givesFiles: true })).status).toBe(200)

      const [given] = await itemsOf()
      const [kept] = await itemsOf(otherId)
      const [copy] = await heldFiles()

      expect(kept!.fileId).toBe(decodePublicId(file.id))
      expect(await fileRow(file.id))
        .toMatchObject({ heldByProjectId: null, expiresAt: null })
      expect(given!.fileId).toBe(decodePublicId(copy!.id))
      expect(copy).toMatchObject({ name: 'deck', expiresAt: null })
      expect(copy!.storageKey).not.toBe(file.storageKey)
      expect(bucket.has(copy!.storageKey)).toBe(true)
    })

    it.each([
      ['an attachment', (url: string) => ({ type: 'file', url })],
      ['an image of a connector', (url: string) => {
        return { type: 'data-connector-image', data: { url } }
      }],
    ])('leaves %s of a private chat to its owner', async (_, toPart) => {
      const file = await addLibraryFile(alice, 'offer')

      await addMessage(alice, toPart(`/files/${file.storageKey}`))
      await addItem(alice, { fileId: file.id })
      await shareWith(bob, 'edit')

      const [item] = await itemsOf()
      const [copy] = await heldFiles()

      expect((await fileRow(file.id))!.heldByProjectId).toBeNull()
      expect(item!.fileId).toBe(decodePublicId(copy!.id))

      expect((await request(bob, 'removeItem', {
        params: { itemId: item!.id },
      })).status).toBe(200)
      expect(await heldFiles()).toEqual([])
      expect(bucket.has(copy!.storageKey)).toBe(false)
      expect((await download(alice, file.storageKey)).status).toBe(200)
    })

    it.each([
      ['free', 30],
      ['vip', null],
    ] as const)('lets the kept file of a %s account expire in %s days', async (
      tier, days,
    ) => {
      const file = await addLibraryFile(alice, 'offer')

      await db().insert(schema.storages).values({
        userId: alice.id, tier, storage: 1024 * 1024 * 1024,
      } as never)
      await addMessage(alice, { type: 'file', url: `/files/${file.storageKey}` })
      await addItem(alice, { fileId: file.id })
      expect((await fileRow(file.id))!.expiresAt).toBeNull()
      expect((await share('people', { givesFiles: true })).status).toBe(200)

      const { expiresAt } = (await fileRow(file.id))!

      expect(expiresAt && Math.round(
        (expiresAt.getTime() - Date.now()) / DAY_IN_MS,
      )).toBe(days)
      expect((await heldFiles())[0]!.expiresAt).toBeNull()
    })

    it('moves a file that only a colleague has in a message', async () => {
      const file = await addLibraryFile(alice, 'offer')

      await addMessage(bob, { type: 'file', url: `/files/${file.storageKey}` })
      await addItem(alice, { fileId: file.id })
      await share('people', { givesFiles: true })

      expect((await fileRow(file.id))!.heldByProjectId).toBe(projectId)
    })

    it('leaves a document that Besidka made to its owner', async () => {
      const file = await addLibraryFile(alice, 'report')

      await db().insert(schema.documents).values({
        userId: alice.id,
        organizationId: acme,
        fileId: file.id,
        format: 'pdf',
        status: 'ready',
        createdVia: 'chat',
      })
      await addItem(alice, { fileId: file.id })
      await share('people', { givesFiles: true })

      expect((await fileRow(file.id))!.heldByProjectId).toBeNull()
      expect(await heldFiles()).toHaveLength(1)
    })

    it('starts over when a file gets into a chat while it is given', async () => {
      const deck = await addLibraryFile(alice, 'deck')
      const offer = await addLibraryFile(alice, 'offer')

      await addMessage(alice, { type: 'file', url: `/files/${deck.storageKey}` })
      await addItem(alice, { fileId: deck.id })
      await addItem(alice, { fileId: offer.id, text: 'The offer.' })
      expect(await itemsOf()).toHaveLength(2)
      onRead = async () => {
        await addMessage(
          alice, { type: 'file', url: `/files/${offer.storageKey}` },
        )
      }

      expect((await share('people', { givesFiles: true })).status).toBe(409)
      expect(await heldFiles()).toEqual([])
      expect((await share('people', { givesFiles: true })).status).toBe(200)
      expect((await fileRow(offer.id))!.heldByProjectId).toBeNull()
      expect(await heldFiles()).toHaveLength(2)
    })

    it('gives back a file whose item is removed at the same time', async () => {
      const deck = await addLibraryFile(alice, 'deck')
      const offer = await addLibraryFile(alice, 'offer')

      await addMessage(alice, { type: 'file', url: `/files/${deck.storageKey}` })
      await addItem(alice, { fileId: deck.id })
      await addItem(alice, { fileId: offer.id, text: 'The offer.' })
      expect(await itemsOf()).toHaveLength(2)

      const targets = (await itemsOf()).map(item => ({
        itemId: decodePublicId(item.id), fileId: item.fileId,
      }))

      await share('people', { givesFiles: true })
      await removeKnowledgeItems({
        userId: alice.id,
        actorId: alice.id,
        storageUserId: alice.id,
        organizationId: acme,
        projectId: decodePublicId(projectId),
        isGiven: false,
        logger: { set: vi.fn() },
      }, targets)

      expect(await itemsOf()).toEqual([])
      expect(await heldFiles()).toEqual([])
      expect((await request(alice, 'library')).payload.files).toHaveLength(2)
      expect([...bucket.keys()].filter(key => key.endsWith('.pdf')).sort())
        .toEqual([deck.storageKey, offer.storageKey].sort())
    })

    it('keeps no copy of a file whose item is removed meanwhile', async () => {
      const deck = await addLibraryFile(alice, 'deck')

      await addMessage(alice, { type: 'file', url: `/files/${deck.storageKey}` })
      await addItem(alice, { fileId: deck.id })

      const [item] = await itemsOf()

      onRead = async () => {
        await request(alice, 'removeItem', { params: { itemId: item!.id } })
      }

      expect((await share('people', { givesFiles: true })).status).toBe(200)
      expect(await itemsOf()).toEqual([])
      expect(await heldFiles()).toEqual([])
      expect((await fileRow(deck.id))!.heldByProjectId).toBeNull()
    })

    it('refuses more items than an organization can have', async () => {
      const otherId = await seedProject(db(), alice.id, {
        organizationId: acme, name: 'Full',
      })

      await addItem(alice, {}, otherId)
      await db().update(schema.projects).set({ filesGivenAt: new Date() })
        .where(eq(schema.projects.id, otherId))
      const limits = KNOWLEDGE_LIMITS as { maxItemsPerOrganization: number }
      const { maxItemsPerOrganization } = limits

      limits.maxItemsPerOrganization = 1
      await addItem(alice)

      const { status, payload } = await share('people', { givesFiles: true })

      limits.maxItemsPerOrganization = maxItemsPerOrganization
      expect([status, payload.message]).toEqual(
        [422, 'The shared projects of the organization have too many files'],
      )
    })

    it('refuses files that do not fit, and leaves nothing behind', async () => {
      const file = await addLibraryFile(alice, 'deck')

      await addItem(alice, { fileId: file.id })
      await setLimit(10)

      const { status, payload } = await share('people', { givesFiles: true })

      expect([status, payload.code])
        .toEqual([413, ORGANIZATION_STORAGE_FULL_CODE])
      expect((await fileRow(file.id))!.heldByProjectId).toBeNull()
      expect((await request(alice, 'sharing')).payload.audience).toBeNull()
      expect(await heldFiles()).toEqual([])
    })

    it('takes the file out of the public links of chats', async () => {
      const file = await addLibraryFile(alice, 'deck')

      await addItem(alice, { fileId: file.id })
      await share('organization', { givesFiles: true })

      const keys = [file.storageKey]

      expect((await getOwnedFilesByStorageKeys(alice.id, keys)).size).toBe(0)
      expect((await getOwnedFilesByStorageKeys(
        alice.id, keys, { withProjectFiles: true },
      )).size).toBe(1)
    })

    it('stays with the organization after the sharing ends', async () => {
      await addItem(alice)
      await share('organization', { givesFiles: true })
      expect((await share(null)).status).toBe(200)

      expect((await request(alice, 'sharing')).payload.hasGivenFiles)
        .toBe(true)
      expect((await request(bob, 'summary')).status).toBe(404)
      expect((await request(alice, 'summary')).payload.items).toHaveLength(1)
      expect((await share('organization')).status).toBe(200)
    })
  })

  describe('roles', () => {
    it('lets Can use read everything and change nothing', async () => {
      const file = await addLibraryFile(alice, 'deck')

      await addItem(alice, { fileId: file.id })
      await shareWith(bob, 'use')

      const { payload } = await request(bob, 'summary')
      const params = { itemId: payload.items[0].id }

      expect(payload).toMatchObject({ canEdit: false })
      expect((await request(bob, 'itemText', { params })).payload.text)
        .toBe(TEXT)
      expect((await request(bob, 'original', { params })).status).toBe(200)

      const changes: [RouteName, Parameters<typeof request>[2]][] = [
        ['addItems', { body: { items: [] } }],
        ['addNote', { body: { title: 'Note', text: 'Mine' } }],
        ['mode', { body: { mode: 'search' } }],
        ['commit', { body: { remove: [params.itemId] } }],
        ['changeItem', { params, body: { pinned: true } }],
        ['removeItem', { params }],
        ['cancelUpload', { params: { fileId: file.id } }],
      ]

      for (const [route, options] of changes) {
        expect([route, (await request(bob, route, options)).status])
          .toEqual([route, 403])
      }

      expect((await upload(bob)).status).toBe(403)
      expect(await itemsOf()).toHaveLength(1)
    })

    it('hides the files from everybody else', async () => {
      await addItem(alice)

      const [item] = await itemsOf()
      const params = { itemId: item!.id }

      await share('people', { givesFiles: true })

      for (const person of [bob, eve]) {
        for (const route of [
          'summary', 'itemText', 'original', 'removeItem',
        ] as const) {
          expect([route, (await request(person, route, { params })).status])
            .toEqual([route, 404])
        }

        expect((await upload(person)).status).toBe(404)
      }
    })

    it('lets Can edit add, change and remove', async () => {
      await addItem(alice)
      await shareWith(bob, 'edit')

      const added = await addItem(bob, { title: 'bob.md', text: 'From bob' })
      const params = { itemId: added.payload.items[0].id }

      expect((await itemsOf()).map(item => item.userId))
        .toEqual([alice.id, alice.id])
      expect((await request(alice, 'itemText', { params })).payload.text)
        .toBe('From bob')
      expect((await request(bob, 'changeItem', {
        params, body: { pinned: true },
      })).status).toBe(200)
      expect((await request(bob, 'mode', { body: { mode: 'search' } })).status)
        .toBe(200)

      const [aliceItem] = await itemsOf()

      expect((await request(bob, 'removeItem', {
        params: { itemId: aliceItem!.id },
      })).status).toBe(200)
      expect((await itemsOf()).map(item => item.title)).toEqual(['bob.md'])
    })

    it('copies a library file and never takes one of a colleague', async () => {
      await shareWith(bob, 'edit')

      const own = await addLibraryFile(bob, 'own')
      const foreign = await addLibraryFile(alice, 'foreign')

      expect((await addItem(bob, { fileId: foreign.id })).status).toBe(404)
      expect((await addItem(bob, { fileId: own.id })).status).toBe(200)

      const [copy] = await heldFiles()

      expect(copy!.id).not.toBe(own.id)
      expect(await fileRow(own.id)).toMatchObject({
        heldByProjectId: null, userId: bob.id,
      })

      const [item] = await itemsOf()

      await request(alice, 'removeItem', { params: { itemId: item!.id } })
      expect(await heldFiles()).toEqual([])
      expect(bucket.has(copy!.storageKey)).toBe(false)
      expect(bucket.has(own.storageKey)).toBe(true)
    })
  })

  describe('uploads', () => {
    it('keeps an upload in the project, not in a library', async () => {
      await shareWith(bob, 'edit')

      const { payload } = await upload(bob)

      expect(payload).toMatchObject({
        name: 'a.pdf', type: 'application/pdf', size: PDF.length,
      })
      expect((await fileRow(payload.id))!.expiresAt).toBeInstanceOf(Date)
      expect((await request(bob, 'library')).payload.files).toEqual([])

      await addItem(bob, { fileId: payload.id })

      expect(await fileRow(payload.id)).toMatchObject({
        heldByProjectId: projectId, expiresAt: null,
      })
      expect((await request(bob, 'cancelUpload', {
        params: { fileId: payload.id },
      })).status).toBe(404)
      expect(await fileRow(payload.id)).toBeDefined()
    })

    it('takes back an upload that nothing uses', async () => {
      await shareWith(bob, 'edit')

      const { payload } = await upload(bob)

      expect((await request(alice, 'cancelUpload', {
        params: { fileId: payload.id },
      })).status).toBe(200)
      expect(await fileRow(payload.id)).toBeUndefined()
      expect(bucket.size).toBe(0)
    })

    it('leaves the row for the cleanup when the storage fails', async () => {
      await shareWith(bob, 'edit')

      const { payload } = await upload(bob)

      failsDelete = true
      await request(bob, 'cancelUpload', { params: { fileId: payload.id } })

      expect((await fileRow(payload.id))!.expiresAt!.getTime())
        .toBeLessThanOrEqual(Date.now())
    })

    it('refuses an upload into a private project', async () => {
      expect((await upload(alice)).status).toBe(409)
      expect(bucket.size).toBe(0)
    })

    it('counts uploads toward the organization alone', async () => {
      await shareWith(bob, 'edit')
      await setLimit(PDF.length + 5)
      expect((await upload(bob)).status).toBe(200)

      const { status, payload } = await upload(bob)

      expect([status, payload.status]).toEqual([413, 413])
      expect((await addItem(bob)).payload.code)
        .toBe(ORGANIZATION_STORAGE_FULL_CODE)
      expect(await heldFiles()).toHaveLength(1)
      expect(bucket.size).toBe(1)

      await setLimit(null)
      expect((await addItem(bob)).status).toBe(200)
    })
  })

  describe('after a person is gone', () => {
    async function seedGivenFiles() {
      const file = await addLibraryFile(alice, 'deck')

      await addItem(alice, { fileId: file.id, contentHash: null })

      return file
    }

    async function expectProjectWorks(person: Person, storageKey: string) {
      const { payload } = await request(person, 'summary')

      expect(payload.items).toHaveLength(1)

      const params = { itemId: payload.items[0].id }

      expect((await request(person, 'itemText', { params })).payload.text)
        .toBe(TEXT)
      expect((await request(person, 'original', { params })).status).toBe(200)
      expect((await download(person, storageKey)).status).toBe(200)

      const scope = toScope((await findOpenProject(
        db(), person.id, projectId,
      ))!)
      const sent = await loadKnowledgeSendData(scope)
      const pack = await sent!.loadPack()

      expect(sent!.items[0]!.storageKey).toBe(storageKey)
      expect(JSON.stringify(pack!.lines)).toContain('Aurora')
    }

    function toScope(project: { userId: number }) {
      return {
        userId: project.userId, projectId: decodePublicId(projectId),
      }
    }

    it('keeps working when the account of the owner is deleted', async () => {
      const file = await seedGivenFiles()

      await shareWith(bob, 'use')
      await deleteAccount(alice)

      await expectProjectWorks(bob, file.storageKey)
      expect(await fileRow(file.id)).toMatchObject({ userId: bob.id })
      expect((await request(bob, 'summary')).payload.canEdit).toBe(true)

      const changed = await addItem(bob, { title: 'next.md', text: 'More' })

      expect(changed.status).toBe(200)
      expect((await request(bob, 'itemText', {
        params: { itemId: changed.payload.items[0].id },
      })).payload.text).toBe('More')
    })

    it('keeps the files of an editor whose account is deleted', async () => {
      await shareWith(bob, 'edit')

      const { payload } = await upload(bob)

      await addItem(bob, { fileId: payload.id })

      const { storageKey } = (await fileRow(payload.id))!

      await deleteAccount(bob)
      await expectProjectWorks(alice, storageKey)
    })

    it('keeps the files through several owners', async () => {
      const file = await seedGivenFiles()

      await shareWith(carol, 'use')
      await shareWithAnother(bob)
      await deleteAccount(alice)
      expect((await db().query.projects.findFirst({
        where: { id: projectId },
      }))!.userId).toBe(bob.id)
      await deleteAccount(bob)
      await expectProjectWorks(carol, file.storageKey)

      async function shareWithAnother(person: Person) {
        await add(person, 'edit')
      }
    })

    it('moves the files to the person who gets the project', async () => {
      const file = await seedGivenFiles()
      const personId = await shareWith(bob, 'edit')

      expect((await request(alice, 'handOver', { body: { personId } })).status)
        .toBe(200)
      await expectProjectWorks(bob, file.storageKey)
      await expectProjectWorks(alice, file.storageKey)
      expect((await itemsOf())[0]!.userId).toBe(bob.id)
    })

    it('deletes everything with the project', async () => {
      await seedGivenFiles()
      await shareWith(bob, 'edit')
      await deleteAccount(alice)
      expect((await request(bob, 'deleteProject')).status).toBe(200)

      expect(await heldFiles()).toEqual([])
      expect([...bucket.keys()]).toEqual([])
      expect(await usedBytes()).toBe(0)
    })
  })

  describe('the address of a file', () => {
    it('stops working with the access', async () => {
      const file = await addLibraryFile(alice, 'deck')

      await addItem(alice, { fileId: file.id })

      const personId = await shareWith(bob, 'use')

      expect((await download(bob, file.storageKey)).status).toBe(200)
      expect((await download(eve, file.storageKey)).status).toBe(403)
      expect((await download(null, file.storageKey)).status).toBe(403)

      await request(alice, 'removePerson', { params: { personId } })
      expect((await download(bob, file.storageKey)).status).toBe(403)

      await add(bob, 'edit')
      expect((await download(bob, file.storageKey)).status).toBe(200)
      await leave(bob)
      expect((await download(bob, file.storageKey)).status).toBe(403)

      await leave(alice)
      expect((await download(alice, file.storageKey)).status).toBe(403)
      expect((await getOwnedFilesByStorageKeys(
        alice.id, [file.storageKey], { withProjectFiles: true },
      )).size).toBe(0)
    })

    it('ignores the retention setting of the owner', async () => {
      const file = await addLibraryFile(alice, 'deck')

      await addItem(alice, { fileId: file.id })
      await share('organization', { givesFiles: true })
      await recomputeUserFileExpiry(alice.id)

      expect((await fileRow(file.id))!.expiresAt).toBeNull()
    })
  })

  describe('tools', () => {
    const logger = { set: vi.fn() }

    it('reads and changes the files within the role', async () => {
      await addItem(alice)

      const personId = await shareWith(bob, 'use')
      const [item] = await itemsOf()
      const input = { projectId, itemId: item!.id }

      expect(await getMcpProject(db(), bob.id, acme, projectId))
        .toMatchObject({ role: 'use', knowledge: [{ id: item!.id }] })
      expect(await readMcpKnowledgeItem(db(), bob.id, acme, input))
        .toMatchObject({ text: TEXT })
      await expect(addMcpProjectText(
        db(), bob.id, acme, { projectId, name: 'a.md', text: 'x' }, logger,
      )).rejects.toMatchObject({ status: 403 })
      await expect(deleteMcpKnowledgeItems(
        db(), bob.id, acme, { projectId, itemIds: [item!.id] }, logger,
      )).rejects.toMatchObject({ status: 403 })

      await request(alice, 'removePerson', { params: { personId } })
      await expect(readMcpKnowledgeItem(db(), bob.id, acme, input))
        .rejects.toMatchObject({ status: 404 })

      await add(bob, 'edit')
      await addMcpProjectText(
        db(), bob.id, acme, { projectId, name: 'a.md', text: 'By bob' }, logger,
      )
      expect(await deleteMcpKnowledgeItems(
        db(), bob.id, acme, { projectId, itemIds: [item!.id] }, logger,
      )).toEqual({ deleted: 1, skipped: [] })
      expect((await itemsOf()).map(row => row.title)).toEqual(['a.md'])
    })
  })

  it('answers the same for an unknown item and one of another project', async () => {
    await addItem(alice)
    await share('organization', { givesFiles: true })

    const otherId = await seedProject(db(), bob.id, { organizationId: acme })
    const [item] = await itemsOf()

    for (const itemId of [item!.id, encodePublicId(999_999)]) {
      expect((await request(bob, 'itemText', {
        params: { id: otherId, itemId },
      })).status).toBe(404)
    }
  })
})
