import { and, eq } from 'drizzle-orm'
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import type { ResearchKeyOwners } from '#shared/types/research.d'
import * as schema from '~~/server/db/schema'
import { cancelResearchJob } from '~~/server/utils/research/cancel'
import {
  executeCustomResearchStep,
  openResearchEvidence,
} from '~~/server/utils/research/custom/execute'
import {
  resolveCustomResearchSetup,
} from '~~/server/utils/research/custom/setup'
import { finalizeResearchJob } from '~~/server/utils/research/finalize'
import {
  isGeminiKeyPaidTier,
  listAvailableKeys,
  pinKeyScope,
  readApiKey,
  spaceKeyScope,
} from '~~/server/utils/keys/resolver'
import {
  createMemoryExtractionTestDb,
  type MemoryExtractionTestDb,
  seedChat,
  seedUser,
} from '../../setup/helpers/memory-extraction-db'
import {
  createMemoryBucket,
  createResearchJob,
} from '../../setup/helpers/research-run'

const mocks = vi.hoisted(() => ({
  adapter: {
    start: vi.fn(),
    status: vi.fn(),
    result: vi.fn(),
    cancel: vi.fn(),
  },
}))

vi.mock('cloudflare:workers', () => ({ env: {} }))

vi.mock('~~/server/utils/research/adapters', () => ({
  getResearchAdapter: () => mocks.adapter,
}))

vi.mock('~~/server/utils/research/custom/model', async (importOriginal) => {
  const { createMockResearchModel } = await import(
    '~~/server/utils/research/custom/mock'
  )

  return {
    ...await importOriginal<object>(),
    resolveResearchModel: async () => createMockResearchModel(),
  }
})

vi.mock('~~/server/utils/research/run-log', () => ({
  logResearchRun: vi.fn(async () => undefined),
}))

vi.mock('~~/server/utils/custom-db-types', async () => {
  const { publicIdMockFactory } = await import(
    '../../setup/helpers/public-id-mock'
  )

  return await publicIdMockFactory()
})

vi.mock('~~/server/utils/features/background', () => ({
  createBackgroundFeatureCheck: () => ({
    isKillSwitched: false,
    isActiveForUser: async () => true,
  }),
}))

const VAPID = { subject: 'mailto:a@b.c', publicKey: 'p', privateKey: 'k' }
const logger = { set: vi.fn() }

type Provider = typeof schema.organizationKeys.$inferInsert['provider']

/** One person in one organization that allows the members' own keys. */
describe('whose key a research run uses', () => {
  let testDb: MemoryExtractionTestDb
  let decrypt: ReturnType<typeof vi.fn>
  let userId: number
  let organizationId: number
  let chatId: string

  beforeEach(async () => {
    vi.clearAllMocks()
    testDb = createMemoryExtractionTestDb()
    decrypt = vi.fn(async (value: string) => value.replace('encrypted:', ''))
    vi.stubGlobal('useDb', () => testDb.db)
    vi.stubGlobal('useKV', () => ({}))
    vi.stubGlobal('useDecryptText', decrypt)
    vi.stubGlobal('useFileStorage', () => bucket)

    const { bucket } = createMemoryBucket()

    mocks.adapter.status.mockResolvedValue({ status: 'running' })
    mocks.adapter.cancel.mockResolvedValue(undefined)
    userId = await seedUser(testDb.db)

    const [organization] = await testDb.db.insert(schema.organizations)
      .values({ name: 'Acme', slug: 'acme', allowsMemberKeys: true })
      .returning()

    organizationId = organization!.id
    await testDb.db.insert(schema.organizationMembers)
      .values({ organizationId, userId, role: 'member' })
    chatId = (await seedChat(testDb.db, userId)).id
  })

  afterEach(() => {
    testDb.close()
    vi.unstubAllGlobals()
  })

  async function saveOrganizationKey(provider: Provider) {
    await testDb.db.insert(schema.organizationKeys).values({
      organizationId, provider, apiKey: `encrypted:organization-${provider}`,
    })
  }

  async function saveOwnKey(provider: Provider) {
    await testDb.db.insert(schema.keys)
      .values({ userId, provider, apiKey: `encrypted:own-${provider}` })
  }

  async function deleteOrganizationKey(provider: Provider) {
    await testDb.db.delete(schema.organizationKeys).where(and(
      eq(schema.organizationKeys.organizationId, organizationId),
      eq(schema.organizationKeys.provider, provider),
    ))
  }

  async function forbidOwnKeys() {
    await testDb.db.update(schema.organizations)
      .set({ allowsMemberKeys: false })
      .where(eq(schema.organizations.id, organizationId))
  }

  async function seedJob(
    values: Partial<typeof schema.researchJobs.$inferInsert> = {},
  ) {
    const [job] = await testDb.db.insert(schema.researchJobs).values({
      chatId,
      userId,
      organizationId,
      userMessageId: 'message-1',
      provider: 'openai',
      level: 'quick',
      modelId: 'o3-deep-research',
      providerJobId: 'resp_1',
      status: 'running',
      startedAt: new Date(),
      ...values,
    }).returning()

    return job!
  }

  async function readJob(id: string) {
    return (await testDb.db.query.researchJobs.findFirst({ where: { id } }))!
  }

  describe('the scope of a run', () => {
    async function readPinned(
      owners: ResearchKeyOwners,
      provider: Provider = 'openai',
      spaceId: number | null = organizationId,
    ) {
      const scope = pinKeyScope(spaceKeyScope(userId, spaceId), owners)
      const listed = await listAvailableKeys({ scope, providers: [provider] })
      const apiKey = await readApiKey({ scope, provider })

      expect(listed).toHaveLength(apiKey ? 1 : 0)

      return apiKey
    }

    it('never moves to the key of another owner', async () => {
      await saveOwnKey('openai')

      expect(await readPinned({ openai: 'user' })).toBe('own-openai')
      expect(await readPinned({ openai: 'organization' })).toBeNull()

      await saveOrganizationKey('openai')

      expect(await readPinned({ openai: 'user' })).toBe('own-openai')
      expect(await readPinned({ openai: 'organization' }))
        .toBe('organization-openai')
    })

    it('has no key for a provider that the run did not start with',
      async () => {
        await saveOwnKey('exa')
        await saveOrganizationKey('openai')

        expect(await readPinned({ openai: 'organization' }, 'exa')).toBeNull()
        expect(await readPinned({}, 'openai')).toBeNull()
        expect(await readPinned({}, 'exa', null)).toBeNull()
        expect(await readPinned({ exa: 'user' }, 'exa', null)).toBe('own-exa')
        expect(await readPinned({ openai: 'organization' }, 'openai', null))
          .toBeNull()
      })

    it('stops an own key that the organization does not allow any more',
      async () => {
        await saveOwnKey('openai')
        await forbidOwnKeys()

        expect(await readPinned({ openai: 'user' })).toBeNull()
      })

    it('stops for a removed member', async () => {
      await saveOwnKey('openai')
      await saveOrganizationKey('openai')
      await testDb.db.delete(schema.organizationMembers)

      expect(await readPinned({ openai: 'user' })).toBeNull()
      expect(await readPinned({ openai: 'organization' })).toBeNull()
    })

    it('reads the paid tier from the key of the same owner', async () => {
      await saveOwnKey('google')
      await saveOrganizationKey('google')
      await testDb.db.update(schema.organizationKeys)
        .set({ paidTierConfirmedAt: new Date() })

      const scope = spaceKeyScope(userId, organizationId)

      expect(await isGeminiKeyPaidTier({ scope })).toBe(true)
      expect(await isGeminiKeyPaidTier({
        scope: pinKeyScope(scope, { google: 'user' }),
      })).toBe(false)
    })
  })

  describe('a hosted run', () => {
    async function finalize(job: Awaited<ReturnType<typeof seedJob>>) {
      return await finalizeResearchJob({
        db: testDb.db, job, vapid: VAPID, logger,
      })
    }

    it('polls and cancels with the own key after the organization adds one',
      async () => {
        await saveOwnKey('openai')

        const job = await seedJob({ keyOwners: { openai: 'user' } })

        await saveOrganizationKey('openai')
        await finalize(job)
        await cancelResearchJob(testDb.db, await readJob(job.id), logger)

        expect(mocks.adapter.status)
          .toHaveBeenCalledWith('resp_1', 'own-openai')
        expect(mocks.adapter.cancel)
          .toHaveBeenCalledWith('resp_1', 'own-openai')
        expect((await readJob(job.id)).status).toBe('cancelled')
      })

    it('still gets its report after an admin hides the provider', async () => {
      await saveOrganizationKey('openai')

      const job = await seedJob({ keyOwners: { openai: 'organization' } })

      await testDb.db.update(schema.organizations)
        .set({ providerRules: { openai: 'off' } })
      await finalize(job)

      expect(mocks.adapter.status).toHaveBeenCalledOnce()
      expect((await readJob(job.id)).status).not.toBe('failed')
    })

    it('says that the key of the organization is gone', async () => {
      await saveOwnKey('openai')

      const job = await seedJob({ keyOwners: { openai: 'organization' } })

      expect(await finalize(job)).toEqual({ outcome: 'failed' })
      expect(mocks.adapter.status).not.toHaveBeenCalled()
      expect(decrypt).not.toHaveBeenCalled()
      expect((await readJob(job.id)).error).toMatchObject({
        code: 'provider-auth',
        message: 'The organization\'s OpenAI key is gone.',
        keyOwner: 'organization',
        providerId: 'openai',
      })
    })

    it('says that the own key cannot be used any more', async () => {
      await saveOwnKey('openai')
      await saveOrganizationKey('openai')

      const job = await seedJob({ keyOwners: { openai: 'user' } })

      await forbidOwnKeys()
      await finalize(job)

      const { error } = await readJob(job.id)

      expect(mocks.adapter.status).not.toHaveBeenCalled()
      expect(error?.message)
        .toBe('Your own OpenAI key can no longer be used here.')
      expect(error?.keyOwner).toBeUndefined()
    })

    it('does not send the own key to cancel a run of the organization',
      async () => {
        await saveOwnKey('openai')

        const job = await seedJob({ keyOwners: { openai: 'organization' } })

        await cancelResearchJob(testDb.db, job, logger)

        expect(mocks.adapter.cancel).not.toHaveBeenCalled()
        expect((await readJob(job.id)).status).toBe('cancelled')
      })

    it('cancels for a removed member with the key it started on', async () => {
      await saveOwnKey('openai')
      await saveOrganizationKey('openai')

      const job = await seedJob({ keyOwners: { openai: 'organization' } })

      await testDb.db.delete(schema.organizationMembers)
      await cancelResearchJob(testDb.db, job, logger)

      expect(mocks.adapter.cancel)
        .toHaveBeenCalledWith('resp_1', 'organization-openai')
    })

    it('follows the space in a job that does not know its owner', async () => {
      await saveOrganizationKey('openai')
      await finalize(await seedJob())

      expect(mocks.adapter.status)
        .toHaveBeenCalledWith('resp_1', 'organization-openai')
    })
  })

  describe('a custom run', () => {
    async function seedCustomJob(
      keyOwners: ResearchKeyOwners,
      values: Partial<typeof schema.researchJobs.$inferInsert> = {},
    ) {
      const { budget } = createResearchJob()

      return await seedJob({
        provider: 'anthropic',
        modelId: 'claude-haiku-5-5',
        providerJobId: null,
        engine: 'custom',
        searchProvider: 'exa',
        budget: { ...budget, mock: undefined },
        costCapUsd: 1,
        keyOwners,
        ...values,
      })
    }

    async function run(jobId: string, step: string) {
      return await executeCustomResearchStep({
        db: testDb.db,
        row: await readJob(jobId),
        step,
        vapid: VAPID,
        logger,
      })
    }

    async function seedNotes(jobId: string, isSearchDone = false) {
      const evidence = openResearchEvidence(jobId)

      await evidence.writeBrief('heat pumps')
      await evidence.writePlan({
        title: 'Heat pumps',
        parts: [
          { title: 'Prices', questions: ['What does one cost?'] },
          { title: 'Noise', questions: ['How loud is one?'] },
        ],
      })
      await evidence.writeNotes('segment-1', {
        title: 'Prices',
        notes: '- They cost less [S1]',
        sources: [{ id: 'S1', url: 'https://example.com/1', title: 'One' }],
      })
      await testDb.db.insert(schema.researchSteps).values([
        { jobId, name: 'plan', status: 'done' },
        { jobId, name: 'segment-1', status: 'done' },
        ...(isSearchDone
          ? [{ jobId, name: 'segment-2', status: 'failed' as const }]
          : []),
      ])
    }

    it('starts on the keys that the space gives and keeps their owners',
      async () => {
        await saveOrganizationKey('anthropic')
        await saveOwnKey('anthropic')
        await saveOwnKey('exa')

        const { keyOwners } = await resolveCustomResearchSetup({
          db: testDb.db,
          scope: spaceKeyScope(userId, organizationId),
          modelId: 'claude-haiku-5-5',
          options: { preset: 'quick', searchProvider: 'exa' },
          brief: 'heat pumps',
          isMock: false,
        })

        expect(keyOwners).toEqual({ anthropic: 'organization', exa: 'user' })
      })

    it('goes on while its keys are there', async () => {
      await saveOrganizationKey('anthropic')
      await saveOwnKey('exa')

      const job = await seedCustomJob({
        anthropic: 'organization', exa: 'user',
      })

      expect(await run(job.id, 'advance')).toMatchObject({
        state: 'run', steps: [{ name: 'plan' }],
      })
    })

    it('stops before it moves to the own key of the member', async () => {
      await saveOrganizationKey('anthropic')
      await saveOwnKey('anthropic')
      await saveOwnKey('exa')

      const job = await seedCustomJob({
        anthropic: 'organization', exa: 'user',
      })

      await deleteOrganizationKey('anthropic')

      expect(await run(job.id, 'advance')).toEqual({ state: 'finished' })
      expect(decrypt).not.toHaveBeenCalled()
      expect(await readJob(job.id)).toMatchObject({
        status: 'failed',
        error: {
          code: 'provider-auth',
          message: 'The organization\'s Anthropic key is gone.',
          keyOwner: 'organization',
        },
      })
    })

    it('fails a step with the same words', async () => {
      await saveOwnKey('anthropic')
      await saveOwnKey('exa')

      const job = await seedCustomJob({
        anthropic: 'organization', exa: 'user',
      })

      await openResearchEvidence(job.id).writeBrief('heat pumps')

      expect(await run(job.id, 'plan')).toEqual({ state: 'failed' })
      expect(decrypt).not.toHaveBeenCalled()
      expect(await openResearchEvidence(job.id).readFailure('plan'))
        .toMatchObject({
          message: 'The organization\'s Anthropic key is gone.',
          keyOwner: 'organization',
        })
    })

    it('names the owner of the search key, not of the model key', async () => {
      await saveOrganizationKey('anthropic')

      const job = await seedCustomJob({
        anthropic: 'organization', exa: 'user',
      })

      await openResearchEvidence(job.id).writeBrief('heat pumps')

      expect(await run(job.id, 'plan')).toEqual({ state: 'failed' })

      const failure = await openResearchEvidence(job.id).readFailure('plan')

      expect(failure?.message)
        .toBe('Your own Exa key can no longer be used here.')
      expect(failure?.fix).toContain('Start the research again')
      expect(failure?.keyOwner).toBeUndefined()
    })

    it.each([
      ['personal', { anthropic: 'user', exa: 'user' }],
      ['organization', { anthropic: 'organization', exa: 'organization' }],
    ] as const)(
      'writes the report when only the search key is gone: %s',
      async (space, keyOwners) => {
        await (space === 'personal'
          ? saveOwnKey('anthropic')
          : saveOrganizationKey('anthropic'))

        const job = await seedCustomJob(keyOwners, space === 'personal'
          ? { organizationId: null }
          : {})

        await seedNotes(job.id, true)

        expect(await run(job.id, 'advance')).toMatchObject({
          state: 'run', steps: [{ name: 'report' }],
        })
        expect(await run(job.id, 'report')).toEqual({ state: 'done' })
        expect(await run(job.id, 'advance')).toEqual({ state: 'finished' })

        const [message] = await testDb.db.query.messages.findMany({
          where: { chatId, role: 'assistant' },
        })

        expect((await readJob(job.id)).status).toBe('completed')
        expect(JSON.stringify(message!.parts)).toContain('Mock research report')
        expect(JSON.stringify(message!.parts)).not.toMatch(
          /stopNotice|"isNotesOnly":true/,
        )
      },
    )

    it('needs the model key for the report', async () => {
      await saveOwnKey('anthropic')
      await saveOrganizationKey('exa')

      const job = await seedCustomJob({
        anthropic: 'organization', exa: 'organization',
      })

      await seedNotes(job.id, true)

      expect(await run(job.id, 'report')).toEqual({ state: 'failed' })
      expect((await openResearchEvidence(job.id).readFailure('report'))?.message)
        .toBe('The organization\'s Anthropic key is gone.')
      expect(await run(job.id, 'advance')).toEqual({ state: 'finished' })
    })

    it('delivers the notes and says which key is gone', async () => {
      await saveOrganizationKey('anthropic')
      await saveOrganizationKey('exa')

      const job = await seedCustomJob({ anthropic: 'organization', exa: 'user' })

      await seedNotes(job.id)

      expect(await run(job.id, 'advance')).toEqual({ state: 'finished' })
      expect((await readJob(job.id)).status).toBe('completed')

      const [message] = await testDb.db.query.messages.findMany({
        where: { chatId, role: 'assistant' },
      })

      expect(JSON.stringify(message!.parts)).toContain(
        'Your own Exa key can no longer be used here. These are the notes '
        + 'that the research had so far.',
      )
    })
  })
})
