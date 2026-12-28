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
import { SPACE_HEADER } from '#shared/utils/spaces'
import * as schema from '~~/server/db/schema'
import { purgeUserData } from '~~/server/utils/account/purge-user-data'
import { decodePublicId } from '~~/server/utils/custom-db-types'
import { getMcpChat, listMcpChats } from '~~/server/utils/mcp/private/chats'
import {
  getMcpProject,
  listMcpProjects,
  updateMcpProject,
  updateMcpProjectInstructions,
} from '~~/server/utils/mcp/private/projects'
import { endOrganizationAccess } from '~~/server/utils/organizations/end-work'
import { touchProjectActivity } from '~~/server/utils/projects/activity'
import { deleteOrphanedShares } from '~~/server/utils/projects/share-cleanup'
import {
  createMemoryExtractionTestDb,
  seedChat,
  seedMessage,
  seedProject,
  seedUser,
} from '../../setup/helpers/memory-extraction-db'

const DAY_IN_MS = 24 * 60 * 60 * 1000
const SECRET = 'Only the team knows this'

interface Person {
  id: number
  email: string
}

const routes = {
  projects: () => import('~~/server/api/v1/projects/index.get'),
  project: () => import('~~/server/api/v1/projects/[id]/index.get'),
  chats: () => import('~~/server/api/v1/projects/[id]/chats.get'),
  rename: () => import('~~/server/api/v1/projects/[id]/name.patch'),
  pin: () => import('~~/server/api/v1/projects/[id]/pin.post'),
  archive: () => import('~~/server/api/v1/projects/[id]/archive.post'),
  delete: () => import('~~/server/api/v1/projects/[id]/index.delete'),
  instructions: () => {
    return import('~~/server/api/v1/projects/[id]/instructions.patch')
  },
  memory: () => import('~~/server/api/v1/projects/[id]/memory/index.get'),
  files: () => import('~~/server/api/v1/projects/[id]/knowledge/index.get'),
  skills: () => import('~~/server/api/v1/projects/[id]/skills/index.get'),
  sharing: () => import('~~/server/api/v1/projects/[id]/sharing/index.get'),
  share: () => import('~~/server/api/v1/projects/[id]/sharing/index.patch'),
  handOver: () => {
    return import('~~/server/api/v1/projects/[id]/sharing/owner.post')
  },
  addPerson: () => {
    return import('~~/server/api/v1/projects/[id]/sharing/people/index.post')
  },
  changeRole: () => {
    return import(
      '~~/server/api/v1/projects/[id]/sharing/people/[personId].patch'
    )
  },
  removePerson: () => {
    return import(
      '~~/server/api/v1/projects/[id]/sharing/people/[personId].delete'
    )
  },
  ownerless: () => {
    return import('~~/server/api/v1/organizations/[slug]/projects/index.get')
  },
  nameOwner: () => {
    return import(
      '~~/server/api/v1/organizations/[slug]/projects/[id]/owner.post'
    )
  },
  deleteOwnerless: () => {
    return import(
      '~~/server/api/v1/organizations/[slug]/projects/[id]/index.delete'
    )
  },
  chat: () => import('~~/server/api/v1/chats/[slug]/index.get'),
  moveChat: () => import('~~/server/api/v1/chats/[slug]/project.patch'),
  newChat: () => import('~~/server/api/v1/chats/new/index.put'),
  history: () => import('~~/server/api/v1/chats/history/index.get'),
  space: () => import('~~/server/api/v1/organizations/[slug]/space/index.get'),
  deleteLeft: () => {
    return import(
      '~~/server/api/v1/organizations/[slug]/space/former-members/'
      + '[userId].delete'
    )
  },
}

type RouteName = keyof typeof routes

vi.mock('~~/server/utils/features/guards', async importOriginal => ({
  ...await importOriginal<object>(),
  requireFeature: vi.fn(),
}))

/** Everything that a person without access could ask about a project. */
const PROJECT_ROUTES: [RouteName, unknown?][] = [
  ['project'], ['chats'], ['memory'], ['files'], ['skills'], ['sharing'],
  ['rename', { name: 'Mine now' }],
  ['pin', { pinned: true }],
  ['archive', { archived: true }],
  ['instructions', { instructions: 'Mine', version: 0 }],
  ['share', { audience: null }],
  ['addPerson', { email: 'eve@example.test', role: 'edit' }],
  ['handOver', { personId: '1' }],
  ['delete'],
]

describe('shared projects', () => {
  let testDb: MemoryExtractionTestDb
  let previousCi: string | undefined
  let kvValues: Map<string, string>
  let viewer: Person | null
  let alice: Person
  let bob: Person
  let carol: Person
  let eve: Person
  let acme: number
  let other: number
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

  async function join(
    person: Person,
    organizationId: number,
    role: OrganizationRole = 'member',
  ) {
    await db().insert(schema.organizationMembers).values({
      organizationId, userId: person.id, role,
    })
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
    person: Person,
    route: RouteName,
    options: {
      id?: string
      params?: Record<string, string>
      space?: number
      query?: string
      body?: unknown
      keepsLimits?: boolean
    } = {},
  ): Promise<{ status: number, payload: any }> {
    viewer = person

    if (!options.keepsLimits) {
      kvValues.clear()
    }

    const url = new URL(`https://besidka.com/${options.query ?? ''}`)
    const headers = new Headers({ 'content-type': 'application/json' })
    const body = options.body === undefined
      ? undefined
      : JSON.stringify(options.body)
    const method = body ? 'POST' : 'GET'

    if (options.space !== undefined) {
      headers.set(SPACE_HEADER, String(options.space))
    }

    const params = { id: options.id ?? projectId, ...options.params }
    const event = {
      method,
      context: { params, log: { set: vi.fn() } },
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

  async function share(
    audience: ProjectAudience | null,
    everyoneRole?: ProjectShareRole,
  ) {
    const { status } = await request(alice, 'share', {
      body: { audience, everyoneRole },
    })

    expect(status).toBe(200)
  }

  async function add(
    person: Person,
    role: ProjectShareRole,
    by = alice,
  ): Promise<string> {
    const { status, payload } = await request(by, 'addPerson', {
      body: { email: person.email, role },
    })

    expect(status).toBe(200)

    return payload.people.find((row: any) => row.email === person.email).id
  }

  async function shareWith(person: Person, role: ProjectShareRole) {
    await share('people')

    return await add(person, role)
  }

  async function row(id = projectId) {
    return await db().query.projects.findFirst({ where: { id } })
  }

  async function chatRow(id: string) {
    return await db().query.chats.findFirst({ where: { id } })
  }

  async function shareRows() {
    return [
      ...await db().select().from(schema.projectMembers),
      ...await db().select().from(schema.projectStates),
    ]
  }

  async function namesOf(person: Person, space = acme): Promise<string[]> {
    const { payload } = await request(person, 'projects', { space })

    return [...payload.pinned, ...payload.projects]
      .map((project: any) => project.name)
  }

  async function switchSharing(
    column: 'featureRules' | 'siteFeatureRules',
    state: 'on' | 'off',
  ) {
    await db().update(schema.organizations)
      .set({ [column]: { 'project-sharing': state } })
      .where(eq(schema.organizations.id, acme))
  }

  beforeEach(async () => {
    previousCi = process.env.CI
    process.env.CI = ''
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
      get: async () => null,
      list: async () => ({ objects: [], truncated: false }),
      delete: async () => {},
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
    vi.stubGlobal('useUnauthorizedError', () => {
      throw Object.assign(new Error('Unauthorized'), { status: 401 })
    })

    alice = await createPerson('alice')
    bob = await createPerson('bob')
    carol = await createPerson('carol')
    eve = await createPerson('eve')
    acme = await createOrganization('acme', [
      [carol, 'owner'], [alice, 'member'], [bob, 'member'],
    ])
    other = await createOrganization('other', [
      [eve, 'owner'], [bob, 'member'],
    ])
    projectId = await seedProject(db(), alice.id, {
      organizationId: acme,
      name: 'Plan',
      instructions: SECRET,
      memory: 'Private memory of alice',
      activityAt: new Date('2026-12-01T00:00:00.000Z'),
      createdAt: new Date('2026-11-01T00:00:00.000Z'),
    })
  })

  afterEach(() => {
    testDb.close()
    process.env.CI = previousCi
    vi.unstubAllGlobals()
  })

  describe('people without access', () => {
    async function expectNothing(person: Person) {
      for (const [route, body] of PROJECT_ROUTES) {
        const { status, payload } = await request(person, route, {
          body, space: acme,
        })

        expect([route, status]).toEqual([route, 404])
        expect(JSON.stringify(payload)).not.toContain(SECRET)
        expect(String(payload.message)).not.toContain('Plan')
      }

      expect(await row()).toMatchObject({
        name: 'Plan', instructions: SECRET, userId: alice.id,
      })
    }

    it('hides a private project from the whole organization', async () => {
      await expectNothing(bob)
      await expectNothing(carol)
      await expectNothing(eve)
      expect(await namesOf(bob)).toEqual([])
      expect(await namesOf(carol)).toEqual([])
    })

    it('hides a shared project from everybody who was not chosen', async () => {
      await shareWith(bob, 'use')

      await expectNothing(carol)
      await expectNothing(eve)
      expect(await namesOf(carol)).toEqual([])
      expect(await namesOf(bob, other)).toEqual([])
      expect((await request(eve, 'projects', { space: acme })).status)
        .not.toBe(200)
    })

    it('keeps an unknown project the same as a hidden one', async () => {
      const hidden = await request(eve, 'project')

      for (const id of ['not an id', await seedProject(db(), eve.id)]) {
        const unknown = await request(bob, 'project', { id })

        expect(unknown.status).toBe(404)
        expect(unknown.payload.message).toBe(hidden.payload.message)
      }
    })

    it('hides it from the tools too', async () => {
      await shareWith(bob, 'use')

      for (const [person, space] of [
        [carol, acme], [eve, other], [eve, null], [bob, other], [bob, null],
      ] as const) {
        await expect(getMcpProject(db(), person.id, space, projectId))
          .rejects.toMatchObject({ status: 404 })
        await expect(listMcpChats(db(), person.id, space, { projectId }))
          .rejects.toMatchObject({ status: 404 })
        expect((await listMcpProjects(db(), person.id, space, {})).projects)
          .toEqual([])
      }
    })

    it('adds no chat to it', async () => {
      const chat = await seedChat(db(), carol.id, { organizationId: acme })

      expect((await request(carol, 'moveChat', {
        params: { slug: chat.slug }, body: { projectId },
      })).payload.message).toBe('Project not found')
      expect((await chatRow(chat.id))!.projectId).toBeNull()
    })
  })

  describe('people of the project', () => {
    it('lets Can use read and chat, and change nothing', async () => {
      await shareWith(bob, 'use')

      const { payload } = await request(bob, 'project')

      expect(payload).toMatchObject({
        name: 'Plan',
        role: 'use',
        audience: 'people',
        instructions: SECRET,
        memory: null,
        memoryStatus: 'idle',
      })
      expect(JSON.stringify(payload)).not.toContain('Private memory')
      expect(await namesOf(bob)).toEqual(['Plan'])

      for (const [route, body] of [
        ['rename', { name: 'Mine' }],
        ['instructions', { instructions: 'Mine', version: 0 }],
        ['archive', { archived: true }],
        ['share', { audience: 'organization' }],
        ['addPerson', { email: carol.email, role: 'use' }],
        ['handOver', { personId: '1' }],
        ['delete'],
      ] as [RouteName, unknown?][]) {
        expect([route, (await request(bob, route, { body })).status])
          .toEqual([route, 403])
      }

      expect(await row()).toMatchObject({
        name: 'Plan', instructions: SECRET, archivedAt: null,
      })
    })

    it('keeps skills with the owner', async () => {
      await shareWith(bob, 'edit')

      expect((await request(bob, 'skills')).status).toBe(404)
      expect((await request(alice, 'skills')).status).toBe(200)
    })

    it('lets Can edit change the project and its people', async () => {
      await shareWith(bob, 'edit')
      expect((await request(bob, 'rename', { body: { name: 'Road map' } }))
        .status).toBe(200)

      const carolId = await add(carol, 'use', bob)

      expect((await request(bob, 'changeRole', {
        params: { personId: carolId }, body: { role: 'edit' },
      })).status).toBe(200)
      expect((await request(carol, 'project')).payload.role).toBe('edit')
      expect((await request(bob, 'removePerson', {
        params: { personId: carolId },
      })).payload).toEqual({ isYou: false })
      expect((await request(carol, 'project')).status).toBe(404)

      for (const [route, body] of [
        ['share', { audience: null }],
        ['archive', { archived: true }],
        ['delete'],
      ] as [RouteName, unknown?][]) {
        expect((await request(bob, route, { body })).status).toBe(403)
      }

      expect(await row()).toMatchObject({ name: 'Road map' })
    })

    it('shows the people only to those who manage them', async () => {
      await shareWith(bob, 'use')
      await add(carol, 'edit')

      const seenByBob = (await request(bob, 'sharing')).payload
      const seenByCarol = (await request(carol, 'sharing')).payload

      expect(seenByBob).toMatchObject({
        role: 'use', ownerName: 'alice', organizationName: 'acme', people: [],
      })
      expect(JSON.stringify(seenByBob)).not.toContain('@')
      expect(seenByCarol.people).toEqual([
        expect.objectContaining({ email: bob.email, role: 'use', isYou: false }),
        expect.objectContaining({ email: carol.email, isYou: true }),
      ])
    })

    it('opens it to every member of the organization alone', async () => {
      await share('organization')

      expect((await request(bob, 'project')).payload.role).toBe('use')
      expect((await request(carol, 'project')).payload.role).toBe('use')
      expect((await request(eve, 'project')).status).toBe(404)
      expect((await request(bob, 'rename', { body: { name: 'No' } })).status)
        .toBe(403)

      await share('organization', 'edit')

      expect((await request(bob, 'project')).payload.role).toBe('edit')
      expect((await request(eve, 'project')).status).toBe(404)

      await join(eve, acme)

      expect((await request(eve, 'project')).status).toBe(200)
    })

    it('adds only members, and answers the same for all others', async () => {
      await share('people')

      const answers = []

      for (const email of [eve.email, 'nobody@example.test', 'not an email']) {
        answers.push(await request(alice, 'addPerson', {
          body: { email, role: 'use' },
        }))
      }

      expect(answers.map(answer => answer.status)).toEqual([404, 404, 404])
      expect(new Set(answers.map(answer => answer.payload.message)).size)
        .toBe(1)
      expect((await request(alice, 'addPerson', {
        body: { email: alice.email, role: 'use' },
      })).status).toBe(409)
      await add(bob, 'use')
      expect((await request(alice, 'addPerson', {
        body: { email: bob.email.toUpperCase(), role: 'edit' },
      })).status).toBe(409)
      expect(await shareRows()).toHaveLength(1)
    })

    it('lists personal projects with the pinned ones first', async () => {
      await seedProject(db(), alice.id, { name: 'Diary' })
      await seedProject(db(), alice.id, {
        name: 'Recipes', pinnedAt: new Date(),
      })

      const { status, payload } = await request(alice, 'projects')

      expect(status).toBe(200)
      expect(payload.pinned).toMatchObject([
        { name: 'Recipes', pinnedAt: expect.any(Date) },
      ])
      expect(payload.projects).toMatchObject([
        { name: 'Diary', pinnedAt: null, activityAt: expect.any(Date) },
      ])
    })

    it('refuses to share a personal project', async () => {
      const personal = await seedProject(db(), alice.id, { name: 'Diary' })

      expect((await request(alice, 'share', {
        id: personal, body: { audience: 'organization' },
      })).status).toBe(400)
      expect((await row(personal))!.audience).toBeNull()
    })

    it('limits how many addresses a person can try', async () => {
      await share('people')

      let status = 0

      for (let attempt = 0; attempt < 201; attempt += 1) {
        status = (await request(alice, 'addPerson', {
          body: { email: `a${attempt}@example.test`, role: 'use' },
          keepsLimits: true,
        })).status
      }

      expect(status).toBe(429)
    })

    it('dates the project from when the person was added', async () => {
      await shareWith(bob, 'use')

      const added = new Date('2026-12-15T00:00:00.000Z')

      await db().update(schema.projectMembers).set({ createdAt: added })

      const open = (await request(bob, 'project')).payload
      const { payload } = await request(bob, 'projects', { space: acme })

      expect(open.activityAt).toEqual(added)
      expect(payload.projects[0].activityAt).toEqual(added)
      expect((await request(alice, 'project')).payload.activityAt)
        .toEqual(new Date('2026-12-01T00:00:00.000Z'))

      await request(alice, 'handOver', {
        body: {
          personId: (await request(alice, 'sharing')).payload.people[0].id,
        },
      })
      expect((await row())!.activityAt).toEqual(added)
    })

    it('keeps the pin and the activity of each person apart', async () => {
      await shareWith(bob, 'use')
      expect((await request(bob, 'pin', { body: { pinned: true } })).status)
        .toBe(200)

      expect((await request(bob, 'projects', { space: acme })).payload.pinned)
        .toHaveLength(1)
      expect((await request(alice, 'projects', { space: acme })).payload.pinned)
        .toHaveLength(0)

      const before = (await request(bob, 'project')).payload.activityAt

      await touchProjectActivity(
        db(), alice.id, projectId, new Date('2026-12-10T00:00:00.000Z'),
      )
      expect((await request(bob, 'project')).payload.activityAt)
        .toEqual(before)
      expect((await request(bob, 'projects', { space: acme }))
        .payload.pinned[0].activityAt).not.toEqual((await row())!.activityAt)

      const ownersActivity = (await row())!.activityAt

      await touchProjectActivity(
        db(), bob.id, projectId, new Date('2026-12-20T00:00:00.000Z'),
      )
      expect((await row())!.activityAt).toEqual(ownersActivity)
      expect((await request(bob, 'project')).payload.activityAt)
        .toEqual(new Date('2026-12-20T00:00:00.000Z'))
    })
  })

  describe('chats', () => {
    async function seedChatOf(person: Person, text: string) {
      const chat = await seedChat(db(), person.id, {
        organizationId: acme, projectId, title: `Chat of ${text}`,
      })

      await seedMessage(
        db(), chat.id, 'user', [{ type: 'text', text: `Words of ${text}` }],
        new Date(),
      )

      return chat
    }

    it('shows no chat of a colleague after sharing', async () => {
      const chats = { alice: await seedChatOf(alice, 'alice'), bob: null as any }

      await share('organization', 'edit')
      chats.bob = await seedChatOf(bob, 'bob')

      for (const [person, own, foreign] of [
        [alice, chats.alice, chats.bob],
        [bob, chats.bob, chats.alice],
      ] as const) {
        const list = (await request(person, 'chats')).payload

        expect(list.chats.map((chat: any) => chat.id)).toEqual([own.id])
        expect((await request(person, 'chat', {
          params: { slug: foreign.slug },
        })).status).toBe(404)

        const history = (await request(person, 'history', { space: acme }))
          .payload

        expect(history.chats.map((chat: any) => chat.id)).toEqual([own.id])

        const tool = await listMcpChats(db(), person.id, acme, { projectId })

        expect(tool.chats.map((chat: any) => chat.slug)).toEqual([own.slug])
        await expect(getMcpChat(db(), person.id, acme, { slug: foreign.slug }))
          .rejects.toMatchObject({ status: 404 })
      }

      expect((await request(carol, 'chats')).payload.chats).toEqual([])
    })

    it('makes and moves chats in a project of a colleague', async () => {
      await shareWith(bob, 'use')

      const chat = await seedChat(db(), bob.id, { organizationId: acme })

      expect((await request(bob, 'moveChat', {
        params: { slug: chat.slug }, body: { projectId },
      })).status).toBe(200)
      expect((await request(bob, 'chat', { params: { slug: chat.slug } }))
        .payload.projectId).toBe(projectId)

      const personal = await seedChat(db(), bob.id)

      expect((await request(bob, 'moveChat', {
        params: { slug: personal.slug }, body: { projectId },
      })).status).not.toBe(200)
    })

    it.each([
      ['removed', async (personId: string) => {
        await request(alice, 'removePerson', { params: { personId } })
      }],
      ['leaves', async () => {
        await request(bob, 'removePerson', { params: { personId: 'me' } })
      }],
      ['loses a project that is private again', async () => {
        await share(null)
      }],
      ['loses a project that is deleted', async () => {
        await request(alice, 'delete')
      }],
    ])('keeps the chats of a person who is %s', async (_label, end) => {
      const personId = await shareWith(bob, 'edit')
      const chat = await seedChatOf(bob, 'bob')
      const chatOfAlice = await seedChatOf(alice, 'alice')

      await end(personId)

      expect((await request(bob, 'project')).status).toBe(404)

      const opened = await request(bob, 'chat', { params: { slug: chat.slug } })

      expect(opened.status).toBe(200)
      expect(opened.payload.projectId).toBeNull()
      expect((await chatRow(chat.id))!.projectId).toBeNull()

      if (await row()) {
        expect((await chatRow(chatOfAlice.id))!.projectId).toBe(projectId)
      }

      expect((await shareRows()).filter(share => share.userId === bob.id))
        .toEqual([])
    })

    it('narrows everyone to chosen people', async () => {
      await share('organization')
      await add(bob, 'use')

      const chatOfBob = await seedChatOf(bob, 'bob')
      const chatOfCarol = await seedChatOf(carol, 'carol')

      await share('people')

      expect((await request(bob, 'project')).status).toBe(200)
      expect((await request(carol, 'project')).status).toBe(404)
      expect((await chatRow(chatOfBob.id))!.projectId).toBe(projectId)
      expect((await chatRow(chatOfCarol.id))!.projectId).toBeNull()
    })
  })

  describe('instructions', () => {
    it('never overwrites a version that the person did not see', async () => {
      await shareWith(bob, 'edit')

      const { instructionsVersion: version }
        = (await request(bob, 'project')).payload
      const first = await request(bob, 'instructions', {
        body: { instructions: 'From bob', version },
      })
      const second = await request(alice, 'instructions', {
        body: { instructions: 'From alice', version },
      })

      expect(first.status).toBe(200)
      expect(second.status).toBe(409)
      expect(second.payload.code).toBe('project-instructions-changed')
      expect(second.payload.why).toContain('bob')
      expect(await row()).toMatchObject({
        instructions: 'From bob', instructionsUpdatedBy: bob.id,
      })

      const { payload } = await request(alice, 'project')

      expect(payload).toMatchObject({
        instructions: 'From bob', instructionsUpdatedByName: 'bob',
      })
      expect((await request(alice, 'instructions', {
        body: {
          instructions: 'From alice', version: payload.instructionsVersion,
        },
      })).status).toBe(200)
      expect((await row())!.instructions).toBe('From alice')
    })

    it('asks an old page for a version once the project is shared', async () => {
      expect((await request(alice, 'instructions', {
        body: { instructions: 'Private' },
      })).status).toBe(200)
      await share('people')
      expect((await request(alice, 'instructions', {
        body: { instructions: 'Blind' },
      })).status).toBe(409)
      expect((await row())!.instructions).toBe('Private')
    })
  })

  describe('leaving', () => {
    it('ends the access with the membership', async () => {
      await shareWith(bob, 'edit')
      await request(bob, 'pin', { body: { pinned: true } })
      await leave(bob, acme)

      expect((await request(bob, 'project')).status).toBe(404)
      expect(await shareRows()).toEqual([])

      await join(bob, acme)
      expect((await request(bob, 'project')).status).toBe(404)
    })

    it('ends the work also when the shares cannot be deleted', async () => {
      const logger = { set: vi.fn() }
      const failing = new Proxy(db(), {
        get: (target, key) => key === 'batch'
          ? async () => {
            throw new Error('d1 down')
          }
          : Reflect.get(target, key),
      })

      await endOrganizationAccess(
        failing,
        { userId: bob.id, organizationId: acme },
        logger as never,
      )

      const attributes = logger.set.mock.calls.map(([call]) => {
        return Object.keys(call.attributes)[0]
      })

      expect(attributes).toContain('organizationProjectShares')
      expect(attributes).toContain('organizationWorkEnd')
    })

    it('keeps the project of an owner who left', async () => {
      await shareWith(bob, 'use')
      await seedProject(db(), alice.id, {
        organizationId: acme, name: 'Private of alice',
      })
      await leave(alice, acme)

      expect((await request(alice, 'project')).status).toBe(404)
      expect((await request(bob, 'project')).status).toBe(200)

      const { payload } = await request(carol, 'ownerless', {
        params: { slug: 'acme' },
      })

      expect(payload.projects).toEqual([{
        id: projectId,
        name: null,
        audience: 'people',
        formerOwnerName: 'alice',
        candidates: [
          { userId: String(bob.id), name: 'bob', email: bob.email },
        ],
      }])
      expect(JSON.stringify(payload)).not.toContain(SECRET)

      const nameOwner = (person: Person, userId: number) => {
        return request(person, 'nameOwner', {
          params: { slug: 'acme' }, body: { userId: String(userId) },
        })
      }

      expect((await nameOwner(bob, bob.id)).status).toBe(403)
      expect((await nameOwner(eve, bob.id)).status).toBe(404)
      expect((await nameOwner(carol, carol.id)).status).toBe(409)
      expect((await nameOwner(carol, eve.id)).status).toBe(409)
      expect((await nameOwner(carol, bob.id)).status).toBe(200)

      expect((await request(bob, 'project')).payload).toMatchObject({
        role: 'owner', memory: null, instructions: SECRET,
        instructionsUpdatedByName: 'alice',
      })
      expect((await request(carol, 'project')).status).toBe(404)
      expect((await nameOwner(carol, bob.id)).status).toBe(404)
      expect(await shareRows()).toEqual([])
    })

    it('deletes what a former member left, but not a shared project', async () => {
      const privateId = await seedProject(db(), alice.id, {
        organizationId: acme, name: 'Private of alice',
      })

      await share('organization')

      const chat = await seedChat(db(), bob.id, {
        organizationId: acme, projectId,
      })

      await leave(alice, acme)

      const former = (await request(carol, 'space', {
        params: { slug: 'acme' },
      })).payload.formerMembers

      expect(former).toEqual([
        expect.objectContaining({ userId: String(alice.id), projects: 1 }),
      ])
      expect((await request(carol, 'deleteLeft', {
        params: { slug: 'acme', userId: String(alice.id) },
      })).status).toBe(200)
      expect(await row(privateId)).toBeUndefined()
      expect(await row()).toBeDefined()

      expect((await request(bob, 'deleteOwnerless', {
        params: { slug: 'acme' },
      })).status).toBe(403)
      expect((await request(carol, 'deleteOwnerless', {
        params: { slug: 'acme' },
      })).status).toBe(200)
      expect(await row()).toBeUndefined()
      expect(await chatRow(chat.id)).toMatchObject({ projectId: null })
    })

    it('never touches a project whose owner is still there', async () => {
      await share('organization')

      expect((await request(carol, 'ownerless', {
        params: { slug: 'acme' },
      })).payload.projects).toEqual([])
      expect((await request(carol, 'nameOwner', {
        params: { slug: 'acme' }, body: { userId: String(carol.id) },
      })).status).toBe(404)
      expect((await request(carol, 'deleteOwnerless', {
        params: { slug: 'acme' },
      })).status).toBe(404)
      expect(await row()).toMatchObject({ userId: alice.id })
    })

    it('hands a project over to a person who is in it', async () => {
      const bobId = await shareWith(bob, 'use')
      const chat = await seedChat(db(), alice.id, {
        organizationId: acme, projectId,
      })

      await request(alice, 'pin', { body: { pinned: true } })

      expect((await request(alice, 'handOver', {
        body: { personId: '999999' },
      })).status).toBe(404)

      const { status, payload } = await request(alice, 'handOver', {
        body: { personId: bobId },
      })

      expect(status).toBe(200)
      expect(payload).toMatchObject({
        role: 'edit',
        ownerName: 'bob',
        people: [{ email: alice.email, role: 'edit', isYou: true }],
      })
      expect((await request(alice, 'project')).payload)
        .toMatchObject({ role: 'edit', memory: null })
      expect((await request(alice, 'project')).payload.pinnedAt)
        .toBeInstanceOf(Date)
      expect((await request(bob, 'project')).payload)
        .toMatchObject({ role: 'owner', memory: null, pinnedAt: null })
      expect((await chatRow(chat.id))!.projectId).toBe(projectId)
      expect((await request(alice, 'delete')).status).toBe(403)
    })

    it.each([
      ['the oldest editor', 'people', 'edit', 'bob'],
      ['the oldest user', 'people', 'use', 'carol'],
      ['an owner of the organization', 'organization', 'use', 'carol'],
    ] as const)('gives %s the project of a deleted account', async (
      _label, audience, role, next,
    ) => {
      await share(audience)

      if (audience === 'people') {
        await add(carol, 'use')
        await add(bob, role)
      }

      await request(alice, 'instructions', {
        body: { instructions: SECRET, version: 0 },
      })
      await purgeUserData({ userId: alice.id })
      await db().delete(schema.users).where(eq(schema.users.id, alice.id))

      const people = { bob, carol }

      expect(await row()).toMatchObject({
        userId: people[next].id,
        instructions: SECRET,
        instructionsUpdatedBy: 0,
        memory: null,
      })
      expect((await request(people[next], 'project')).payload)
        .toMatchObject({ role: 'owner', instructionsUpdatedByName: null })
    })

    it('deletes a private project with the account', async () => {
      await purgeUserData({ userId: alice.id })
      await db().delete(schema.users).where(eq(schema.users.id, alice.id))

      expect(await row()).toBeUndefined()
    })

    it('sweeps the shares of an organization that is gone', async () => {
      await shareWith(bob, 'use')
      await request(bob, 'pin', { body: { pinned: true } })
      await deleteOrphanedShares(db())
      expect(await shareRows()).toHaveLength(2)

      await db().delete(schema.organizations)
        .where(eq(schema.organizations.id, acme))
      await deleteOrphanedShares(db())
      expect(await shareRows()).toEqual([])
    })
  })

  describe('the switch of the organization', () => {
    it.each(['featureRules', 'siteFeatureRules'] as const)(
      'closes shared projects with %s and opens them again',
      async (column) => {
        await shareWith(bob, 'edit')

        const chat = await seedChat(db(), bob.id, {
          organizationId: acme, projectId,
        })

        await switchSharing(column, 'off')

        expect((await request(bob, 'project')).status).toBe(404)
        expect(await namesOf(bob)).toEqual([])
        expect((await request(bob, 'chat', { params: { slug: chat.slug } }))
          .payload.projectId).toBeNull()
        expect((await request(alice, 'sharing')).payload.isOff).toBe(true)
        expect((await request(alice, 'addPerson', {
          body: { email: carol.email, role: 'use' },
        })).status).toBe(403)

        await switchSharing(column, 'on')

        expect((await request(bob, 'project')).status).toBe(200)
        expect((await request(bob, 'chat', { params: { slug: chat.slug } }))
          .payload.projectId).toBe(projectId)
      },
    )

    it('still lets the owner stop sharing', async () => {
      await shareWith(bob, 'edit')
      await switchSharing('featureRules', 'off')
      await share(null)
      await switchSharing('featureRules', 'on')

      expect((await request(bob, 'project')).status).toBe(404)
    })

    it('closes them while the organization is suspended', async () => {
      await share('organization')
      await db().update(schema.organizations)
        .set({ suspendedAt: new Date() })
        .where(eq(schema.organizations.id, acme))

      expect((await request(bob, 'project')).status).toBe(404)
      expect((await request(alice, 'project')).status).toBe(404)
    })
  })

  describe('tools', () => {
    it('reads and changes a shared project within the role', async () => {
      await shareWith(bob, 'use')

      const listed = (await listMcpProjects(db(), bob.id, acme, {})).projects

      expect(listed).toEqual([
        expect.objectContaining({ id: projectId, shared: true, role: 'use' }),
      ])

      const read = await getMcpProject(db(), bob.id, acme, projectId)

      expect(read).toMatchObject({ instructions: SECRET, role: 'use' })
      expect(read).toMatchObject({ memory: { status: 'idle', entryCount: 0 } })
      expect(JSON.stringify(read)).not.toContain('Private memory')

      const logger = { set: vi.fn() } as never

      await expect(updateMcpProject(
        db(), bob.id, acme, { projectId, name: 'Mine' }, logger,
      )).rejects.toMatchObject({ status: 403 })
      await expect(updateMcpProject(
        db(), bob.id, acme, { projectId, archived: true }, logger,
      )).rejects.toMatchObject({ status: 403 })
      expect(await updateMcpProject(
        db(), bob.id, acme, { projectId, memoryEnabled: false }, logger,
      )).toMatchObject({ memory: { enabled: false } })
      expect((await row())!.memoryStatus).toBe('idle')
      expect(await updateMcpProject(
        db(), bob.id, acme, { projectId, pinned: true }, logger,
      )).toMatchObject({ pinned: true })
      expect((await row())!.pinnedAt).toBeNull()
    })

    it('needs the version of the instructions', async () => {
      await shareWith(bob, 'edit')

      const update = (instructionsVersion?: number) => {
        return updateMcpProjectInstructions(db(), bob.id, acme, {
          projectId, instructions: 'From a tool', instructionsVersion,
        })
      }

      await expect(update()).rejects.toMatchObject({ status: 400 })
      await expect(update(7)).rejects.toMatchObject({ status: 409 })
      expect(await update(0)).toMatchObject({ instructionsVersion: 1 })
      expect(decodePublicId(projectId)).toBeGreaterThan(0)
    })
  })
})
