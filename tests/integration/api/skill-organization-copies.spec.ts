import { and, eq } from 'drizzle-orm'
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import * as schema from '~~/server/db/schema'
import {
  createMemoryExtractionTestDb,
  type MemoryExtractionTestDb,
  seedChat,
  seedUser,
} from '../../setup/helpers/memory-extraction-db'
import {
  createFakeSkillBucket,
  type FakeSkillBucket,
  seedSkillWithFiles,
} from '../../setup/helpers/skills-db'

vi.mock('cloudflare:workers', () => ({ env: {} }))

vi.mock('~~/server/api/v1/storage/index.get', () => ({
  invalidateStorageCache: vi.fn(async () => undefined),
}))

vi.mock('~~/server/utils/skills/jev/store', () => ({
  deleteSkillJevMarks: vi.fn(async () => undefined),
  purgeUserSkillJevMarks: vi.fn(async () => undefined),
}))

vi.mock('~~/server/utils/organizations/logo-objects', () => ({
  deleteOrganizationLogos: vi.fn(async () => undefined),
}))

vi.mock('~~/server/utils/custom-db-types', async () => {
  const { skillPublicIdMockFactory } = await import(
    '../../setup/helpers/skills-public-id-mock'
  )

  return await skillPublicIdMockFactory()
})

vi.stubGlobal('defineNitroPlugin', (plugin: unknown) => plugin)

const {
  releaseOrganizationCopiesOfKey,
  removeOrganizationCopies,
  sweepOrganizationCopies,
} = await import('~~/server/utils/skills/organization-copies')
const { prepareSkillScriptsForSend } = await import(
  '~~/server/utils/skills/send-container-options'
)
const { deleteUserSkill, purgeUserSkills } = await import(
  '~~/server/utils/skills/cleanup'
)
const { disableSkillScripts, enableSkillScripts } = await import(
  '~~/server/utils/skills/scripts-toggle'
)
const { endOrganizationAccess } = await import(
  '~~/server/utils/organizations/end-work'
)
const { purgeUserOrganizations } = await import(
  '~~/server/utils/organizations/cleanup'
)
const { deleteKeysOfOrganization } = await import(
  '~~/server/utils/keys/organization-store'
)
const { runOrganizationDataSweep } = await import(
  '~~/server/plugins/organization-data-sweep'
)
const { suspendOrganization } = await import(
  '~~/server/utils/admin/organizations'
)

const ORGANIZATION_KEY = 'sk-ant-organization'
const OWN_KEY = 'sk-ant-own'
const NEW_KEY = 'sk-ant-new'
const SKILL_MD = '---\nname: data-report\ndescription: Reports\n---\n# Body\n'

const COPY_TITLE = expect.stringMatching(
  /^Besidka [0-9a-f]{8}: data-report$/,
)

/** The skills that each key can see at Anthropic, each with its own title. */
class FakeAnthropic {
  readonly workspaces = new Map<string, Map<string, string>>()
  readonly refusedKeys = new Set<string>()
  uploads = 0

  workspaceOf(apiKey: string): Map<string, string> {
    const workspace = this.workspaces.get(apiKey) ?? new Map()

    this.workspaces.set(apiKey, workspace)

    return workspace
  }

  titlesOf(apiKey: string): string[] {
    return [...this.workspaceOf(apiKey).values()].sort()
  }

  upload = async (input: { apiKey: string, displayTitle: string }) => {
    if (this.titlesOf(input.apiKey).includes(input.displayTitle)) {
      throw new Error('The title is taken.')
    }

    this.uploads += 1

    const providerSkillId = `skill_${this.uploads}`

    this.workspaceOf(input.apiKey).set(providerSkillId, input.displayTitle)

    return { providerSkillId, latestVersion: '1759178010' }
  }

  fetch = async (url: string | URL | Request, init?: RequestInit) => {
    const apiKey = (init?.headers as Record<string, string>)['x-api-key']!
    const skillId = String(url).split('/').at(-1)!

    if (this.refusedKeys.has(apiKey)) {
      return Response.json({ error: { type: 'api_error' } }, { status: 500 })
    }

    const workspace = this.workspaceOf(apiKey)

    if (!workspace.has(skillId)) {
      return Response.json(
        { error: { type: 'not_found_error' } },
        { status: 404 },
      )
    }

    if (init?.method === 'DELETE') {
      workspace.delete(skillId)
    }

    return Response.json({ id: skillId })
  }
}

describe('skill copies in the workspace of an organization', () => {
  const logger = { set: vi.fn() }
  let testDb: MemoryExtractionTestDb
  let bucket: FakeSkillBucket
  let anthropic: FakeAnthropic
  let organizationId: number

  beforeEach(async () => {
    vi.clearAllMocks()
    testDb = createMemoryExtractionTestDb()
    bucket = createFakeSkillBucket()
    anthropic = new FakeAnthropic()
    vi.stubGlobal('useDb', () => testDb.db)
    vi.stubGlobal('useKV', () => ({}))
    vi.stubGlobal('useFileStorage', () => bucket)
    vi.stubGlobal('fetch', anthropic.fetch)
    vi.stubGlobal('useDecryptText', async (value: string) => {
      return value.replace('encrypted:', '')
    })
    organizationId = await seedOrganization('acme')
  })

  afterEach(() => {
    testDb.close()
    vi.unstubAllGlobals()
  })

  async function seedOrganization(slug: string, apiKey = ORGANIZATION_KEY) {
    const [organization] = await testDb.db.insert(schema.organizations)
      .values({ name: slug, slug })
      .returning()

    await testDb.db.insert(schema.organizationKeys).values({
      organizationId: organization!.id,
      provider: 'anthropic',
      apiKey: `encrypted:${apiKey}`,
    })

    return organization!.id
  }

  async function seedMember(name = 'data-report', spaceId = organizationId) {
    const userId = await seedUser(testDb.db, null)

    await testDb.db.insert(schema.organizationMembers)
      .values({ organizationId: spaceId, userId, role: 'member' })

    const { skillId } = await seedSkillWithFiles(testDb.db, bucket, {
      userId,
      files: {
        'SKILL.md': SKILL_MD.replace('data-report', name),
        'scripts/run.py': 'print(1)\n',
      },
      skill: { name, allowScripts: true, enabled: true },
    })

    return { userId, skillId }
  }

  type Member = Awaited<ReturnType<typeof seedMember>>

  async function send(
    member: Member,
    input: {
      keyOrganizationId?: number | null
      apiKey?: string
      candidateSkillIds?: string[]
      uploader?: typeof anthropic.upload
    } = {},
  ) {
    const { keyOrganizationId = organizationId } = input
    const run = await prepareSkillScriptsForSend({
      db: testDb.db,
      getBucket: () => bucket,
      userId: member.userId,
      chatPublicId: (await seedChat(testDb.db, member.userId)).id,
      candidateSkillIds: input.candidateSkillIds ?? [member.skillId],
      isFeatureActive: true,
      isApprovalsActive: true,
      isToolCallingAllowed: true,
      isDirectAnthropic: true,
      isCodeExecutionActive: true,
      apiKey: input.apiKey ?? ORGANIZATION_KEY,
      keyOrganizationId,
      logger,
      uploader: input.uploader ?? anthropic.upload,
      fetcher: anthropic.fetch as typeof fetch,
    })
    const attachment = await run.attach({ isApproved: true })

    return {
      gate: run.gate,
      failed: attachment.failed,
      ids: attachment.container?.skills.map((skill) => {
        return skill.providerReference.anthropic
      }) ?? [],
    }
  }

  function readCopies() {
    return testDb.db.select().from(schema.skillOrganizationCopies)
  }

  async function leave(member: Member) {
    await testDb.db.delete(schema.organizationMembers).where(and(
      eq(schema.organizationMembers.userId, member.userId),
      eq(schema.organizationMembers.organizationId, organizationId),
    ))
  }

  describe('a send in the organization', () => {
    it('uploads once and keeps the copy apart from the own one', async () => {
      const member = await seedMember()
      const first = await send(member)
      const second = await send(member)
      const personal = await send(member, {
        keyOrganizationId: null,
        apiKey: OWN_KEY,
      })

      expect(first.ids).toEqual(['skill_1'])
      expect(second.ids).toEqual(['skill_1'])
      expect(personal.ids).toEqual(['skill_2'])
      expect(anthropic.titlesOf(ORGANIZATION_KEY))
        .toEqual([COPY_TITLE])
      expect(anthropic.titlesOf(OWN_KEY)).toEqual([COPY_TITLE])
      expect(await readCopies()).toMatchObject([{
        userId: member.userId,
        organizationId,
        providerSkillId: 'skill_1',
        providerUploadedName: 'data-report',
        releasedAt: null,
      }])
    })

    it('gives a member nothing of the skills of another member', async () => {
      const ana = await seedMember('data-report')
      const ben = await seedMember('data-report')

      expect((await send(ana)).ids).toEqual(['skill_1'])
      expect((await send(ben)).ids).toEqual(['skill_2'])
      expect((await send(ben, { candidateSkillIds: [ana.skillId] })).ids)
        .toEqual([])
      expect((await send(ana)).ids).toEqual(['skill_1'])
    })

    it('says whose key it is and asks again after the own key', async () => {
      const member = await seedMember()
      const personal = await send(member, {
        keyOrganizationId: null,
        apiKey: OWN_KEY,
      })
      const { gate } = await send(member)

      expect(gate.definitionHash).not.toBe(personal.gate.definitionHash)
      expect([...gate.approvalEntries.values()][0]!.summary)
        .toContain('on the key of your organization')
    })

    it('replaces the copy of an older version', async () => {
      const member = await seedMember()

      await send(member)
      await testDb.db.update(schema.skillOrganizationCopies)
        .set({ providerSkillVersion: '0:1759178010' })

      expect((await send(member)).ids).toEqual(['skill_2'])
      expect(anthropic.workspaceOf(ORGANIZATION_KEY).size).toBe(1)
      expect(await readCopies()).toHaveLength(1)
    })

    it('uploads again a copy that somebody deleted in the Console', async () => {
      const member = await seedMember()

      await send(member)
      anthropic.workspaceOf(ORGANIZATION_KEY).clear()

      expect((await send(member)).ids).toEqual(['skill_2'])
      expect(await readCopies()).toHaveLength(1)
    })

    it.each([
      ['the member leaves', async (member: Member) => await leave(member)],
      ['the skill is deleted', async (member: Member) => {
        await testDb.db.delete(schema.skills)
          .where(eq(schema.skills.id, member.skillId))
      }],
      ['scripts are switched off', async (member: Member) => {
        await testDb.db.update(schema.skills).set({ allowScripts: false })
          .where(eq(schema.skills.id, member.skillId))
      }],
      ['the key is replaced', async () => {
        await testDb.db.update(schema.organizationKeys)
          .set({ apiKey: `encrypted:${NEW_KEY}` })
      }],
    ])('keeps no copy when %s during the upload', async (_name, change) => {
      const member = await seedMember()
      const result = await send(member, {
        uploader: async (input) => {
          const uploaded = await anthropic.upload(input)

          await change(member)

          return uploaded
        },
      })

      expect(result).toMatchObject({ failed: true, ids: [] })
      expect(anthropic.workspaceOf(ORGANIZATION_KEY).size).toBe(0)
      expect(await readCopies()).toEqual([])
    })
  })

  describe('what deletes a copy', () => {
    it('deletes it when the member leaves, and only theirs', async () => {
      const ana = await seedMember()
      const ben = await seedMember()

      await send(ana)
      await send(ben)
      await leave(ana)
      await endOrganizationAccess(
        testDb.db,
        { organizationId, userId: ana.userId },
        logger,
      )

      expect([...anthropic.workspaceOf(ORGANIZATION_KEY).keys()])
        .toEqual(['skill_2'])
      expect(await readCopies())
        .toMatchObject([{ userId: ben.userId }])
    })

    it('deletes every copy of a skill with the skill', async () => {
      const member = await seedMember()
      const other = await seedOrganization('umbrella', NEW_KEY)

      await testDb.db.insert(schema.organizationMembers).values({
        organizationId: other, userId: member.userId, role: 'member',
      })
      await send(member)
      await send(member, { keyOrganizationId: other, apiKey: NEW_KEY })

      const result = await deleteUserSkill(
        testDb.db,
        { ...member, logger },
        bucket,
      )

      expect(result).toMatchObject({
        skillDeleted: true,
        organizationCopiesLeft: 0,
      })
      expect(anthropic.titlesOf(ORGANIZATION_KEY)).toEqual([])
      expect(anthropic.titlesOf(NEW_KEY)).toEqual([])
      expect(await readCopies()).toEqual([])
    })

    it('deletes it when scripts are switched off, without an own key',
      async () => {
        const member = await seedMember()

        await send(member)

        const result = await disableSkillScripts({
          db: testDb.db, ...member, logger,
        })

        expect(result).toMatchObject({
          providerCopy: 'none',
          organizationCopiesLeft: 0,
        })
        expect(anthropic.titlesOf(ORGANIZATION_KEY)).toEqual([])
        await expect(enableSkillScripts({
          db: testDb.db,
          ...member,
          isDisclosureAccepted: true,
          isRenameConfirmed: false,
          logger,
        })).resolves.toMatchObject({ allowScripts: true })
      })

    it('deletes everything of a deleted organization, nothing of a '
      + 'suspended one', async () => {
      const member = await seedMember()

      await send(member)
      await suspendOrganization(
        { actor: { userId: member.userId, kind: 'ui' }, logger },
        testDb.db,
        organizationId,
      )
      expect(anthropic.workspaceOf(ORGANIZATION_KEY).size).toBe(1)

      await endOrganizationAccess(testDb.db, { organizationId }, logger)
      expect(anthropic.workspaceOf(ORGANIZATION_KEY).size).toBe(0)
      expect(await readCopies()).toEqual([])
    })
  })

  describe('a change of the key', () => {
    function changeKey(newApiKey: string | null, oldApiKey = ORGANIZATION_KEY) {
      return releaseOrganizationCopiesOfKey({
        db: testDb.db,
        organizationId,
        oldApiKey,
        newApiKey,
        logger,
      })
    }

    it('keeps a copy that the new key sees', async () => {
      await send(await seedMember())
      anthropic.workspaces.set(NEW_KEY, anthropic.workspaceOf(ORGANIZATION_KEY))

      expect(await changeKey(NEW_KEY)).toBe(0)
      expect(await changeKey(ORGANIZATION_KEY)).toBe(0)
      expect(await readCopies()).toHaveLength(1)
    })

    it.each([['another workspace', NEW_KEY], ['no key', null]])(
      'deletes the copies with the old key after a change to %s',
      async (_name, newKey) => {
        await send(await seedMember())

        expect(await changeKey(newKey)).toBe(0)
        expect(anthropic.titlesOf(ORGANIZATION_KEY)).toEqual([])
        expect(await readCopies()).toEqual([])
      },
    )

    it('counts the copies that the old key cannot delete any more', async () => {
      await send(await seedMember())
      await send(await seedMember())
      anthropic.refusedKeys.add(ORGANIZATION_KEY)

      expect(await changeKey(null)).toBe(2)
      expect(await readCopies()).toEqual([])
    })

    it('keeps the record while it cannot tell what the new key sees',
      async () => {
        await send(await seedMember())
        anthropic.refusedKeys.add(ORGANIZATION_KEY).add(NEW_KEY)

        expect(await changeKey(NEW_KEY)).toBe(0)
        expect(await readCopies()).toHaveLength(1)
      })
  })

  describe('a copy that Anthropic did not delete', () => {
    async function leaveWithFailure() {
      const member = await seedMember()

      await send(member)
      anthropic.refusedKeys.add(ORGANIZATION_KEY)
      expect(await removeOrganizationCopies({
        db: testDb.db, owner: { userId: member.userId }, logger,
      })).toEqual({ deleted: 0, left: 1 })

      return member
    }

    it('is not used again and goes with the next hourly run', async () => {
      const member = await leaveWithFailure()

      anthropic.refusedKeys.clear()
      expect((await send(member)).ids).toEqual(['skill_2'])
      expect(await sweepOrganizationCopies({ db: testDb.db, logger }))
        .toEqual({ deleted: 1, left: 0, expired: 0 })
      expect([...anthropic.workspaceOf(ORGANIZATION_KEY).keys()])
        .toEqual(['skill_2'])
      expect(await readCopies()).toHaveLength(1)
    })

    it('stays in the queue without the person after an account deletion',
      async () => {
        const member = await leaveWithFailure()

        await purgeUserSkills(testDb.db, member.userId, logger, bucket)
        expect(await readCopies()).toMatchObject([{ userId: null }])

        anthropic.refusedKeys.clear()
        await sweepOrganizationCopies({ db: testDb.db, logger })
        expect(anthropic.titlesOf(ORGANIZATION_KEY)).toEqual([])
        expect(await readCopies()).toEqual([])
      })

    it('is given up after a week, or without a key', async () => {
      await leaveWithFailure()

      const inSixDays = new Date(Date.now() + 6 * 24 * 60 * 60 * 1000)
      const inEightDays = new Date(Date.now() + 8 * 24 * 60 * 60 * 1000)

      expect(await sweepOrganizationCopies({
        db: testDb.db, logger, now: inSixDays,
      })).toEqual({ deleted: 0, left: 1, expired: 0 })
      expect(await sweepOrganizationCopies({
        db: testDb.db, logger, now: inEightDays,
      })).toEqual({ deleted: 0, left: 1, expired: 1 })

      await leaveWithFailure()
      await testDb.db.delete(schema.organizationKeys)
      expect(await sweepOrganizationCopies({ db: testDb.db, logger }))
        .toEqual({ deleted: 0, left: 0, expired: 0 })
      expect(await readCopies()).toEqual([])
    })

    describe('after its organization is deleted', () => {
      async function deleteAsOwner() {
        await endOrganizationAccess(testDb.db, { organizationId }, logger)
        await testDb.db.batch([
          testDb.db.delete(schema.organizations)
            .where(eq(schema.organizations.id, organizationId)),
          testDb.db.delete(schema.organizationMembers).where(eq(
            schema.organizationMembers.organizationId,
            organizationId,
          )),
          ...deleteKeysOfOrganization(testDb.db, organizationId),
        ])
      }

      async function deleteAccountOfOnlyMember({ userId }: Member) {
        await endOrganizationAccess(testDb.db, { userId }, logger)
        await purgeUserOrganizations(testDb.db, userId)
        await purgeUserSkills(testDb.db, userId, logger, bucket)
      }

      async function seedOwner() {
        const owner = await seedMember()

        await testDb.db.update(schema.organizationMembers)
          .set({ role: 'owner' })
        await testDb.db.insert(schema.organizationKeys).values({
          organizationId, provider: 'openai', apiKey: 'encrypted:sk-openai',
        })
        await send(owner)

        return owner
      }

      async function readKeyProviders() {
        const keys = await testDb.db.select().from(schema.organizationKeys)

        return keys.map(key => key.provider)
      }

      async function sweep() {
        await runOrganizationDataSweep({
          controller: { cron: '0 * * * *', scheduledTime: Date.now() },
          db: testDb.db,
          createLogger: (() => ({
            ...logger, emit: vi.fn(), getContext: () => ({}),
          })) as any,
          shipWideEvent: vi.fn(async () => undefined) as any,
        })
      }

      it.each([
        ['by its owner', deleteAsOwner],
        ['with the account of its only member', deleteAccountOfOnlyMember],
      ])('%s, it goes with the next run, and then the key', async (
        _name,
        deleteOrganization,
      ) => {
        const owner = await seedOwner()

        anthropic.refusedKeys.add(ORGANIZATION_KEY)
        await deleteOrganization(owner)
        expect(await testDb.db.select().from(schema.organizations)).toEqual([])
        expect(await readKeyProviders()).toEqual(['anthropic'])

        await sweep()
        expect(await readCopies()).toHaveLength(1)
        expect(await readKeyProviders()).toEqual(['anthropic'])

        anthropic.refusedKeys.clear()
        await sweep()
        expect(anthropic.titlesOf(ORGANIZATION_KEY)).toEqual([])
        expect(await readCopies()).toEqual([])
        expect(await readKeyProviders()).toEqual([])
      })

      it('the key goes after a week, also when the copy does not', async () => {
        await seedOwner()
        anthropic.refusedKeys.add(ORGANIZATION_KEY)
        await deleteAsOwner()
        await testDb.db.update(schema.skillOrganizationCopies).set({
          releasedAt: new Date(Date.now() - 8 * 24 * 60 * 60 * 1000),
        })

        await sweep()
        expect(await readCopies()).toEqual([])
        expect(await readKeyProviders()).toEqual([])
      })

      it('no key stays when Anthropic deleted every copy', async () => {
        await seedOwner()
        await deleteAsOwner()
        expect(await readKeyProviders()).toEqual([])
      })
    })

    it('finds a copy whose member or skill is gone', async () => {
      const ana = await seedMember()
      const ben = await seedMember()
      const eve = await seedMember()

      for (const member of [ana, ben, eve]) {
        await send(member)
      }

      await leave(ana)
      await testDb.db.delete(schema.skills)
        .where(eq(schema.skills.id, ben.skillId))

      expect(await sweepOrganizationCopies({ db: testDb.db, logger }))
        .toEqual({ deleted: 2, left: 0, expired: 0 })
      expect(await readCopies()).toMatchObject([{ userId: eve.userId }])
    })
  })

  it('needs an Anthropic key somewhere to allow scripts', async () => {
    const member = await seedMember()

    await testDb.db.delete(schema.organizationKeys)

    await expect(enableSkillScripts({
      db: testDb.db,
      ...member,
      isDisclosureAccepted: true,
      isRenameConfirmed: false,
      logger,
    })).rejects.toMatchObject({ message: 'Add your Anthropic API key first' })
  })
})
