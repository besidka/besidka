import { eq } from 'drizzle-orm'
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import type { ResearchProgress } from '#shared/types/research-custom.d'
import * as schema from '~~/server/db/schema'
import { cancelCustomResearchRuns } from '~~/server/utils/research/custom/end'
import { openResearchEvidence } from '~~/server/utils/research/custom/execute'
import {
  finishCustomResearch,
} from '~~/server/utils/research/custom/finish'
import {
  readCustomResearchLiveView,
} from '~~/server/utils/research/custom/live-view'
import {
  runResearchLocally,
} from '~~/server/utils/research/custom/local-runner'
import {
  settleCustomResearch,
  sweepResearchEvidence,
} from '~~/server/utils/research/custom/settle'
import { toResearchSourceKey } from '~~/server/utils/research/custom/urls'
import {
  createMemoryExtractionTestDb,
  type MemoryExtractionTestDb,
  seedChat,
  seedUser,
} from '../../../../setup/helpers/memory-extraction-db'
import {
  createMemoryBucket,
  createResearchJob,
} from '../../../../setup/helpers/research-run'

const mocks = vi.hoisted(() => ({
  isActiveForUser: vi.fn(async () => true),
  terminate: vi.fn(async () => undefined),
  logResearchRun: vi.fn(async () => undefined),
  workflowEnv: {} as Record<string, unknown>,
}))

vi.mock('cloudflare:workers', () => ({ env: mocks.workflowEnv }))

vi.mock('~~/server/utils/research/run-log', () => ({
  logResearchRun: mocks.logResearchRun,
}))

vi.mock('~~/server/utils/custom-db-types', async () => {
  const { publicIdMockFactory } = await import(
    '../../../../setup/helpers/public-id-mock'
  )

  return await publicIdMockFactory()
})

vi.mock('~~/server/utils/features/background', () => ({
  createBackgroundFeatureCheck: () => ({
    isKillSwitched: false,
    isActiveForUser: mocks.isActiveForUser,
  }),
}))

const VAPID = { subject: 'mailto:a@b.c', publicKey: 'p', privateKey: 'k' }

const PROGRESS: ResearchProgress = {
  phase: 'writing',
  searchCalls: 3,
  pageReads: 2,
  sources: 20,
  segmentsDone: 2,
  segmentsPlanned: 2,
  inputTokens: 5000,
  outputTokens: 700,
  cachedInputTokens: 0,
  reasoningTokens: 0,
  tokenCostUsd: 0.02,
  searchCostUsd: 0.03,
  hasUnknownCost: false,
}

const REPORT = {
  text: '# Report\n\nA fact [1](https://example.com/1).',
  sources: [{
    sourceId: 'source-1',
    url: 'https://example.com/1',
    title: 'One',
  }],
  isTruncated: false,
  isNotesOnly: false,
}

describe('the life of a custom research job', () => {
  let testDb: MemoryExtractionTestDb
  let storage: ReturnType<typeof createMemoryBucket>
  let userId: number
  let chatId: string
  let sendPush: ReturnType<typeof vi.fn>

  beforeEach(async () => {
    vi.clearAllMocks()
    mocks.isActiveForUser.mockResolvedValue(true)
    mocks.workflowEnv.RESEARCH_WORKFLOW = {
      create: vi.fn(),
      get: vi.fn(async () => ({ terminate: mocks.terminate })),
    }
    testDb = createMemoryExtractionTestDb()
    storage = createMemoryBucket()
    sendPush = vi.fn(async () => undefined)
    vi.stubGlobal('useFileStorage', () => storage.bucket)
    vi.stubGlobal('useKV', () => ({}))
    vi.stubGlobal('isPushConfigured', () => true)
    vi.stubGlobal('sendPushNotificationToUser', sendPush)
    userId = await seedUser(testDb.db)
    chatId = (await seedChat(testDb.db, userId)).id
  })

  afterEach(() => {
    testDb.close()
    vi.unstubAllGlobals()
  })

  async function seedJob(
    values: Partial<typeof schema.researchJobs.$inferInsert> = {},
  ): Promise<string> {
    const { budget } = createResearchJob()
    const [job] = await testDb.db.insert(schema.researchJobs).values({
      chatId,
      userId,
      userMessageId: 'message-1',
      provider: 'openrouter',
      gatewayId: 'openrouter',
      level: 'quick',
      modelId: 'test/model',
      status: 'running',
      engine: 'custom',
      searchProvider: 'exa',
      budget: { ...budget, mock: true },
      costCapUsd: 1,
      startedAt: new Date(),
      workflowInstanceId: 'instance-1',
      ...values,
    }).returning({ id: schema.researchJobs.id })

    return job!.id
  }

  async function readJob(id: string) {
    return (await testDb.db.query.researchJobs.findFirst({ where: { id } }))!
  }

  async function readMessages() {
    return await testDb.db.query.messages.findMany({
      where: { chatId, role: 'assistant' },
    })
  }

  async function finish(jobId: string) {
    await finishCustomResearch({
      db: testDb.db,
      row: await readJob(jobId),
      outcome: { kind: 'completed', report: REPORT },
      progress: PROGRESS,
      evidence: openResearchEvidence(jobId),
      vapid: VAPID,
      waitUntil: () => undefined,
    })
  }

  it('runs with the search of the model', async () => {
    const jobId = await seedJob({
      provider: 'anthropic',
      gatewayId: null,
      modelId: 'claude-haiku-5-5',
      searchProvider: 'native',
    })

    await openResearchEvidence(jobId).writeBrief('mock: heat pumps')
    await runResearchLocally({
      db: testDb.db,
      jobId,
      vapid: VAPID,
      waitUntil: () => undefined,
    })

    const [message] = await readMessages()

    expect(await readJob(jobId)).toMatchObject({
      status: 'completed',
      progress: { segmentsDone: 3, searchCalls: 3, sources: 6 },
    })
    expect(message!.usage).toMatchObject({
      provider: 'anthropic',
      searchUnits: 3,
      searchProvider: 'anthropic',
    })
  })

  it('runs from the brief to a report in the chat', async () => {
    const jobId = await seedJob()

    await openResearchEvidence(jobId).writeBrief('mock: heat pumps')
    await runResearchLocally({
      db: testDb.db,
      jobId,
      vapid: VAPID,
      waitUntil: () => undefined,
    })

    const job = await readJob(jobId)
    const [message, ...others] = await readMessages()

    expect(others).toEqual([])
    expect(job).toMatchObject({
      status: 'completed',
      error: null,
      resultMessageId: message!.publicId,
      progress: { segmentsDone: 3, segmentsPlanned: 3, searchCalls: 3 },
    })
    expect(job.completedAt).toBeInstanceOf(Date)
    expect(message!.usage).toMatchObject({
      model: 'test/model',
      provider: 'openrouter',
      searchUnits: 3,
      searchProvider: 'exa',
    })
    expect(message!.usage!.totalCost).toBeGreaterThan(0)
    expect(message!.parts.map(part => part.type)).toEqual([
      'text',
      ...Array.from({ length: 3 }, () => 'source-url'),
      'data-research',
      'data-research-trace',
    ])
    expect(storage.objects.size).toBe(0)
    expect(sendPush).toHaveBeenCalledTimes(1)
  }, 20_000)

  it('spends nothing after the feature is turned off', async () => {
    mocks.isActiveForUser.mockResolvedValue(false)

    const jobId = await seedJob()

    await openResearchEvidence(jobId).writeBrief('mock: heat pumps')
    await runResearchLocally({ db: testDb.db, jobId, vapid: VAPID })

    expect((await readJob(jobId)).status).toBe('failed')
    expect(await readMessages()).toEqual([])
    expect(await testDb.db.query.researchSteps.findMany()).toEqual([])
    expect(storage.objects.size).toBe(0)
  })

  it('spends nothing after the consent is withdrawn', async () => {
    await testDb.db
      .update(schema.userSettings)
      .set({ termsAcceptedAt: null, termsVersion: null })
      .where(eq(schema.userSettings.userId, userId))

    const jobId = await seedJob()

    await openResearchEvidence(jobId).writeBrief('mock: heat pumps')
    await runResearchLocally({ db: testDb.db, jobId, vapid: VAPID })

    expect((await readJob(jobId)).status).toBe('failed')
    expect(await testDb.db.query.researchSteps.findMany()).toEqual([])
  })

  it('posts one report when the end is asked for twice', async () => {
    const jobId = await seedJob()

    await finish(jobId)
    await finish(jobId)

    expect(await readMessages()).toHaveLength(1)
    expect(sendPush).toHaveBeenCalledTimes(1)
    expect(mocks.logResearchRun).toHaveBeenCalledTimes(1)
    expect(mocks.logResearchRun).toHaveBeenCalledWith(
      expect.objectContaining({ id: jobId, modelId: 'test/model' }),
      { outcome: 'completed', progress: PROGRESS, sourcesCited: 1 },
      expect.any(Function),
    )
  })

  it('logs a run whose chat could not be updated after the end', async () => {
    const jobId = await seedJob()
    const update = testDb.db.update.bind(testDb.db)

    vi.spyOn(testDb.db, 'update').mockImplementation(((table: never) => {
      if (table === schema.chats) {
        throw new Error('outage')
      }

      return update(table)
    }) as never)

    await expect(finish(jobId)).rejects.toThrow('outage')

    expect((await readJob(jobId)).status).toBe('completed')
    expect(mocks.logResearchRun).toHaveBeenCalledTimes(1)
  })

  it('posts one report when it broke off after the message', async () => {
    const jobId = await seedJob()

    await finish(jobId)
    await testDb.db
      .update(schema.researchJobs)
      .set({ status: 'running', completedAt: null })
      .where(eq(schema.researchJobs.id, jobId))
    await finish(jobId)

    const [message, ...others] = await readMessages()

    expect(others).toEqual([])
    expect(await readJob(jobId)).toMatchObject({
      status: 'completed',
      resultMessageId: message!.publicId,
    })
  })

  it('posts no report for a canceled run', async () => {
    const jobId = await seedJob({ status: 'cancelled' })

    await finish(jobId)

    expect(await readMessages()).toEqual([])
    expect(await readJob(jobId)).toMatchObject({
      status: 'cancelled',
      resultMessageId: null,
    })
    expect(sendPush).not.toHaveBeenCalled()
    expect(mocks.logResearchRun).not.toHaveBeenCalled()
  })

  it('leaves a run alone that still has time', async () => {
    const jobId = await seedJob()

    expect(await settleCustomResearch({
      db: testDb.db,
      row: await readJob(jobId),
      vapid: VAPID,
    })).toBe('still-running')
    expect((await readJob(jobId)).status).toBe('running')
  })

  it('fails a run that never started', async () => {
    const jobId = await seedJob({
      status: 'pending',
      startedAt: null,
      createdAt: new Date(Date.now() - 6 * 60_000),
    })

    expect(await settleCustomResearch({
      db: testDb.db,
      row: await readJob(jobId),
      vapid: VAPID,
    })).toBe('failed')
    expect(await readJob(jobId)).toMatchObject({
      status: 'failed',
      error: { code: 'research-start-failed' },
    })
    expect(mocks.logResearchRun).toHaveBeenCalledTimes(1)
    expect(mocks.logResearchRun).toHaveBeenCalledWith(
      expect.objectContaining({ id: jobId }),
      {
        outcome: 'failed',
        progress: expect.objectContaining({ searchCalls: 0, sources: 0 }),
        errorCode: 'research-start-failed',
      },
      undefined,
    )
  })

  it('delivers the notes of a run whose worker is gone', async () => {
    const jobId = await seedJob({
      startedAt: new Date(Date.now() - 20 * 60_000),
    })
    const evidence = openResearchEvidence(jobId)

    await evidence.writeBrief('mock: heat pumps')
    await evidence.writePlan({
      title: 'Heat pumps',
      parts: [{ title: 'Prices', questions: ['What does one cost?'] }],
    })
    await evidence.writeNotes('segment-1', {
      title: 'Prices',
      notes: '- They cost less [S1]',
      sources: [{ id: 'S1', url: 'https://example.com/1', title: 'One' }],
    })
    await testDb.db.insert(schema.researchSteps).values([
      { jobId, name: 'plan', status: 'done' },
      { jobId, name: 'segment-1', status: 'done' },
    ])

    expect(await settleCustomResearch({
      db: testDb.db,
      row: await readJob(jobId),
      vapid: VAPID,
    })).toBe('finalized')
    expect(await readMessages()).toHaveLength(1)
    expect(storage.objects.size).toBe(0)
  })

  async function seedLostRun(ageMinutes: number): Promise<string> {
    const jobId = await seedJob({
      startedAt: new Date(Date.now() - ageMinutes * 60_000),
    })
    const evidence = openResearchEvidence(jobId)

    await evidence.writePlan({
      title: 'Heat pumps',
      parts: [{ title: 'Prices', questions: ['What does one cost?'] }],
    })
    await evidence.writeNotes('segment-1', {
      title: 'Prices',
      notes: '- They cost less [S1]',
      sources: [{ id: 'S1', url: 'https://example.com/1', title: 'One' }],
    })
    await testDb.db.insert(schema.researchSteps).values([
      { jobId, name: 'plan', status: 'done' },
      { jobId, name: 'segment-1', status: 'done' },
    ])

    return jobId
  }

  async function settleLostRun(jobId: string) {
    return await settleCustomResearch({
      db: testDb.db,
      row: await readJob(jobId),
      vapid: VAPID,
    })
  }

  it('keeps the notes of a lost run when the storage fails once', async () => {
    const jobId = await seedLostRun(20)

    vi.spyOn(storage.bucket, 'get').mockRejectedValueOnce(new Error('outage'))

    expect(await settleLostRun(jobId)).toBe('still-running')
    expect((await readJob(jobId)).status).toBe('running')
    expect(storage.objects.size).toBe(2)

    expect(await settleLostRun(jobId)).toBe('finalized')
    expect(await readMessages()).toHaveLength(1)
  })

  it('gives up a lost run that cannot end for an hour', async () => {
    const jobId = await seedLostRun(61)

    vi.spyOn(storage.bucket, 'get').mockRejectedValue(new Error('outage'))

    expect(await settleLostRun(jobId)).toBe('failed')
    expect(await readJob(jobId)).toMatchObject({
      status: 'failed',
      error: { code: 'research-timeout' },
    })
  })

  it('takes the report back when a cancel arrives in between', async () => {
    const jobId = await seedJob()

    await testDb.db.insert(schema.researchSteps).values([
      { jobId, name: 'segment-1', status: 'done' },
    ])

    const findSteps = testDb.db.query.researchSteps.findMany
      .bind(testDb.db.query.researchSteps)

    vi.spyOn(testDb.db.query.researchSteps, 'findMany')
      .mockImplementationOnce((async (query: never) => {
        await testDb.db
          .update(schema.researchJobs)
          .set({ status: 'cancelled' })
          .where(eq(schema.researchJobs.id, jobId))

        return await findSteps(query)
      }) as never)

    await finish(jobId)

    expect(await readMessages()).toEqual([])
    expect(await readJob(jobId)).toMatchObject({
      status: 'cancelled',
      resultMessageId: null,
    })
    expect(sendPush).not.toHaveBeenCalled()
  })

  it('fails an overdue run that has nothing to deliver', async () => {
    const jobId = await seedJob({
      startedAt: new Date(Date.now() - 20 * 60_000),
    })

    expect(await settleCustomResearch({
      db: testDb.db,
      row: await readJob(jobId),
      vapid: VAPID,
    })).toBe('failed')
    expect((await readJob(jobId)).status).toBe('failed')
    expect(await readMessages()).toEqual([])
  })

  it('cancels only the active runs of the given chats', async () => {
    const otherChat = await seedChat(testDb.db, userId)
    const otherUserId = await seedUser(testDb.db)
    const foreignChat = await seedChat(testDb.db, otherUserId)
    const jobId = await seedJob()
    const otherJobId = await seedJob({ chatId: otherChat.id })
    const foreignJobId = await seedJob({
      chatId: foreignChat.id,
      userId: otherUserId,
    })

    await testDb.db.insert(schema.researchSteps).values([
      {
        jobId,
        name: 'segment-1',
        status: 'running',
        sources: 15,
        usage: {
          inputTokens: 100,
          outputTokens: 20,
          cachedInputTokens: 0,
          searchCalls: 6,
          pageReads: 2,
          tokenCostUsd: 0.2,
          searchCostUsd: 0.05,
          hasUnknownCost: false,
        },
      },
    ])

    await openResearchEvidence(jobId).writeBrief('mine')
    await openResearchEvidence(otherJobId).writeBrief('other chat')

    expect(await cancelCustomResearchRuns(
      testDb.db,
      { userId, chatIds: [chatId, foreignChat.id] },
    )).toBe(1)
    expect(mocks.logResearchRun).toHaveBeenCalledTimes(1)
    expect(mocks.logResearchRun).toHaveBeenCalledWith(
      expect.objectContaining({ id: jobId, searchProvider: 'exa' }),
      {
        outcome: 'canceled',
        progress: expect.objectContaining({
          sources: 15,
          searchCalls: 6,
          pageReads: 2,
          tokenCostUsd: 0.2,
        }),
      },
    )
    expect((await readJob(jobId)).status).toBe('cancelled')
    expect((await readJob(otherJobId)).status).toBe('running')
    expect((await readJob(foreignJobId)).status).toBe('running')
    expect(mocks.terminate).toHaveBeenCalledTimes(1)
    expect([...storage.objects.keys()]).toEqual([
      `research/${otherJobId}/brief.json`,
    ])

    expect(await cancelCustomResearchRuns(testDb.db, { userId })).toBe(1)
    expect((await readJob(otherJobId)).status).toBe('cancelled')
    expect((await readJob(foreignJobId)).status).toBe('running')
  })

  it('shows what the running steps did last', async () => {
    const jobId = await seedJob()
    const trace = Array.from({ length: 5 }, (_value, index) => {
      return { kind: 'search' as const, text: `Query ${index + 1}` }
    })

    await testDb.db.insert(schema.researchSteps).values([
      { jobId, name: 'segment-1', status: 'done', trace },
      { jobId, name: 'segment-2', status: 'running', trace },
      { jobId, name: 'segment-3', status: 'running', trace },
    ])

    const view = await readCustomResearchLiveView(
      testDb.db,
      await readJob(jobId),
    )

    expect(view.recentSteps.map(entry => entry.text)).toEqual([
      'Query 3', 'Query 4', 'Query 5', 'Query 3', 'Query 4', 'Query 5',
    ])
    expect(view.currentStep).toEqual(trace[4])
    expect(view.progress.segmentsDone).toBe(1)
  })
})

describe('toResearchSourceKey', () => {
  it('gives one key to one page with two spellings', () => {
    expect(toResearchSourceKey('https://www.a.com/x%5Fy/%c3%a9/?q=1%2F2'))
      .toBe('a.com/x_y/%C3%A9?q=1%2F2')
    expect(toResearchSourceKey('http://a.com/x_y/é?q=1%2f2'))
      .toBe('a.com/x_y/%C3%A9?q=1%2F2')
  })
})

describe('sweepResearchEvidence', () => {
  it('deletes only what no run can still need', async () => {
    const now = Date.now()
    const deleted: string[] = []

    expect(await sweepResearchEvidence({
      list: async () => ({
        objects: [
          { key: 'research/a/brief.json', uploaded: new Date(now - 9e6) },
          { key: 'research/b/brief.json', uploaded: new Date(now - 60_000) },
        ],
      }),
      delete: async (keys: string[]) => {
        deleted.push(...keys)
      },
    } as never, now)).toBe(1)
    expect(deleted).toEqual(['research/a/brief.json'])
  })
})
