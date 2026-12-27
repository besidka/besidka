import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import * as schema from '~~/server/db/schema'
import { createEmptyResearchUsage } from '~~/server/utils/research/custom/budget'
import {
  createMemoryExtractionTestDb,
  type MemoryExtractionTestDb,
  seedChat,
  seedUser,
} from '../../../../../setup/helpers/memory-extraction-db'
import {
  createMemoryBucket,
  createResearchJob,
} from '../../../../../setup/helpers/research-run'

const mocks = vi.hoisted(() => ({
  isActive: true,
  terminate: vi.fn(async () => undefined),
  cancelHosted: vi.fn(async () => undefined),
  workflowEnv: {} as Record<string, unknown>,
}))

vi.mock('cloudflare:workers', () => ({ env: mocks.workflowEnv }))

vi.mock('~~/server/utils/custom-db-types', async () => {
  const { publicIdMockFactory } = await import(
    '../../../../../setup/helpers/public-id-mock'
  )

  return await publicIdMockFactory()
})

vi.mock('~~/server/utils/features/evaluate', async importOriginal => ({
  ...await importOriginal<Record<string, unknown>>(),
  getFeatureEvaluationConfig: () => ({}),
  loadFeatureRules: async () => ({}),
  loadUserFeatureState: async () => ({}),
  evaluateFeature: async () => ({}),
  isFeatureActive: (feature: string) => {
    return feature === 'research.mcp' && mocks.isActive
  },
}))

vi.mock('~~/server/utils/research/adapters', () => ({
  getResearchAdapter: () => ({ cancel: mocks.cancelHosted }),
}))

vi.mock('~~/server/utils/keys/resolver', async importOriginal => ({
  ...await importOriginal<typeof import('~~/server/utils/keys/resolver')>(),
  readApiKeyToEndWork: async () => 'provider-key',
}))

const {
  cancelMcpResearchJob,
  getMcpResearchJob,
  listMcpResearchJobs,
} = await import('~~/server/utils/mcp/private/research')

type JobValues = Partial<typeof schema.researchJobs.$inferInsert>

describe('research jobs over MCP', () => {
  let testDb: MemoryExtractionTestDb
  let userId: number
  let strangerId: number
  let logger: { set: ReturnType<typeof vi.fn> }

  function context(id = userId) {
    return { db: testDb.db, kv: {} as never, userId: id, logger }
  }

  async function seedJob(values: JobValues = {}, owner = userId) {
    const chat = await seedChat(testDb.db, owner)
    const [job] = await testDb.db.insert(schema.researchJobs).values({
      chatId: chat.id,
      userId: owner,
      userMessageId: 'message-1',
      provider: 'openrouter',
      gatewayId: 'openrouter',
      level: 'quick',
      modelId: 'vendor/thinker',
      status: 'running',
      engine: 'custom',
      searchProvider: 'exa',
      budget: createResearchJob().budget,
      costCapUsd: 1,
      startedAt: new Date('2026-12-25T10:00:00.000Z'),
      workflowInstanceId: 'workflow-1',
      ...values,
    }).returning({ id: schema.researchJobs.id })

    return { jobId: job!.id, chat }
  }

  async function seedRunningStep(jobId: string) {
    await testDb.db.insert(schema.researchSteps).values({
      jobId,
      name: 'segment-1',
      status: 'running',
      sources: 20,
      usage: {
        ...createEmptyResearchUsage(),
        searchCalls: 4,
        tokenCostUsd: 0.01,
        searchCostUsd: 0.04,
      },
      trace: [{ kind: 'search', label: 'a private topic' }] as never,
    })
  }

  beforeEach(async () => {
    vi.clearAllMocks()
    mocks.isActive = true
    mocks.workflowEnv.RESEARCH_WORKFLOW = {
      get: async () => ({ terminate: mocks.terminate }),
    }
    testDb = createMemoryExtractionTestDb()
    logger = { set: vi.fn() }
    userId = await seedUser(testDb.db)
    strangerId = await seedUser(testDb.db, 'stranger@example.com')
    vi.stubGlobal('useFileStorage', () => createMemoryBucket().bucket)
  })

  afterEach(() => {
    testDb.close()
    vi.unstubAllGlobals()
  })

  it('refuses every tool while the feature is off', async () => {
    const { jobId } = await seedJob()

    mocks.isActive = false

    for (const call of [
      () => listMcpResearchJobs(context(), {}),
      () => getMcpResearchJob(context(), { jobId }),
      () => cancelMcpResearchJob(context(), { jobId }),
    ]) {
      await expect(call()).rejects.toMatchObject({
        status: 404,
        why: 'feature_unavailable',
      })
    }

    expect(await testDb.db.query.researchJobs.findFirst())
      .toMatchObject({ status: 'running' })
  })

  it('lists only the jobs of the user, newest first, in pages', async () => {
    const first = await seedJob({ status: 'completed' })
    const second = await seedJob()

    await seedJob({}, strangerId)

    const page = await listMcpResearchJobs(context(), { limit: 1 })

    expect(page.jobs).toEqual([expect.objectContaining({
      jobId: second.jobId,
      chatSlug: second.chat.slug,
      engine: 'custom',
      preset: createResearchJob().budget.preset,
      level: null,
      gatewayId: 'openrouter',
      status: 'running',
      startedAt: '2026-12-25T10:00:00.000Z',
      completedAt: null,
    })])
    expect(page.nextCursor).toBe(second.jobId)

    const next = await listMcpResearchJobs(context(), {
      limit: 5,
      cursor: page.nextCursor!,
    })

    expect(next.jobs.map(job => job.jobId)).toEqual([first.jobId])
    expect(next.nextCursor).toBeNull()
  })

  it('filters by state and by chat', async () => {
    const completed = await seedJob({ status: 'completed' })
    const running = await seedJob()
    const byStatus = await listMcpResearchJobs(context(), {
      status: 'completed',
    })
    const byChat = await listMcpResearchJobs(context(), {
      chatSlug: running.chat.slug,
    })

    expect(byStatus.jobs.map(job => job.jobId)).toEqual([completed.jobId])
    expect(byChat.jobs.map(job => job.jobId)).toEqual([running.jobId])
    await expect(listMcpResearchJobs(context(), { cursor: '!' }))
      .rejects.toMatchObject({ status: 400 })
  })

  it('shows live counters and nothing that was searched for', async () => {
    const { jobId } = await seedJob()

    await seedRunningStep(jobId)

    const job = await getMcpResearchJob(context(), { jobId })

    expect(job).toMatchObject({
      jobId,
      searchProvider: 'exa',
      costCapUsd: 1,
      caps: createResearchJob().budget.caps,
      sources: 20,
      progress: { sources: 20, searches: 4 },
      error: null,
      resultMessageId: null,
    })
    expect(job.costUsd).toBeCloseTo(0.05)
    expect(JSON.stringify(job)).not.toContain('private topic')
  })

  it('never shows an unknown cost as free', async () => {
    const progress = {
      phase: 'writing',
      sources: 12,
      searchCalls: 4,
      pageReads: 0,
      segmentsDone: 2,
      segmentsPlanned: 2,
      tokenCostUsd: 0,
      searchCostUsd: 0,
      hasUnknownCost: true,
    } as typeof schema.researchJobs.$inferInsert.progress
    const { jobId } = await seedJob({ status: 'completed', progress })

    await seedJob({
      status: 'completed',
      progress: { ...progress!, searchCostUsd: 0.04 },
    })

    const { jobs } = await listMcpResearchJobs(context(), {})

    expect(jobs).toEqual([
      expect.objectContaining({ costUsd: 0.04, hasUnknownCost: true }),
      expect.objectContaining({ costUsd: null, hasUnknownCost: true }),
    ])
    expect(await getMcpResearchJob(context(), { jobId })).toMatchObject({
      costUsd: null,
      hasUnknownCost: true,
      progress: { costUsd: null, hasUnknownCost: true },
    })
  })

  it('shows the error of a failed hosted run', async () => {
    const { jobId } = await seedJob({
      engine: null,
      gatewayId: null,
      searchProvider: null,
      budget: null,
      costCapUsd: null,
      provider: 'openai',
      level: 'max',
      status: 'failed',
      error: {
        code: 'research-timeout',
        message: 'It took too long.',
        why: 'The limit is an hour.',
      },
    })

    expect(await getMcpResearchJob(context(), { jobId })).toMatchObject({
      engine: 'provider',
      preset: null,
      level: 'max',
      caps: null,
      progress: null,
      error: { message: 'It took too long.', why: 'The limit is an hour.' },
    })
  })

  it('answers the same to a foreign and an unknown job', async () => {
    const { jobId } = await seedJob({}, strangerId)

    for (const id of [jobId, '999999', 'nope!']) {
      const refusal = {
        status: 404,
        message: 'Research job not found. Call list_research_jobs to find one.',
      }

      await expect(getMcpResearchJob(context(), { jobId: id }))
        .rejects.toMatchObject(refusal)
      await expect(cancelMcpResearchJob(context(), { jobId: id }))
        .rejects.toMatchObject(refusal)
    }

    expect(await testDb.db.query.researchJobs.findFirst())
      .toMatchObject({ status: 'running' })
  })

  it('cancels a running job once and keeps what it spent', async () => {
    const { jobId } = await seedJob()

    await seedRunningStep(jobId)

    expect(await cancelMcpResearchJob(context(), { jobId })).toMatchObject({
      cancelled: true,
      job: { status: 'cancelled', sources: 20 },
    })
    expect(mocks.terminate).toHaveBeenCalledTimes(1)
    expect(await cancelMcpResearchJob(context(), { jobId })).toMatchObject({
      cancelled: false,
      job: { status: 'cancelled', sources: 20 },
    })
    expect(mocks.terminate).toHaveBeenCalledTimes(1)
  })

  it('tells the provider when it cancels a hosted run', async () => {
    const { jobId } = await seedJob({
      engine: null,
      gatewayId: null,
      searchProvider: null,
      budget: null,
      provider: 'openai',
      providerJobId: 'resp_1',
      workflowInstanceId: null,
    })

    expect(await cancelMcpResearchJob(context(), { jobId }))
      .toMatchObject({ cancelled: true, job: { status: 'cancelled' } })
    expect(mocks.cancelHosted).toHaveBeenCalledWith('resp_1', 'provider-key')
    expect(mocks.terminate).not.toHaveBeenCalled()
  })
})
