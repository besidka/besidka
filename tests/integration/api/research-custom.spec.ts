import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import { createEmptyResearchUsage } from '~~/server/utils/research/custom/budget'
import * as schema from '~~/server/db/schema'
import { createResearchStepToken } from '~~/server/utils/research/custom/token'
import {
  createMemoryExtractionTestDb,
  type MemoryExtractionTestDb,
  seedChat,
  seedKey,
  seedUser,
} from '../../setup/helpers/memory-extraction-db'
import {
  createMemoryBucket,
  createResearchJob,
} from '../../setup/helpers/research-run'

const mocks = vi.hoisted(() => ({
  requireFeature: vi.fn(async () => undefined),
  execute: vi.fn(),
  emitEvent: vi.fn(async () => undefined),
  createWorkflow: vi.fn(async (_options: unknown) => undefined),
  workflowEnv: {} as Record<string, unknown>,
  catalog: [] as unknown[],
}))

vi.mock('cloudflare:workers', () => ({ env: mocks.workflowEnv }))

vi.mock('~~/server/utils/custom-db-types', async () => {
  const { publicIdMockFactory } = await import(
    '../../setup/helpers/public-id-mock'
  )

  return await publicIdMockFactory()
})

vi.mock('~~/server/utils/features/guards', async importOriginal => ({
  ...await importOriginal<Record<string, unknown>>(),
  requireFeature: mocks.requireFeature,
}))

vi.mock('~~/server/utils/gateways/catalog', async importOriginal => ({
  ...await importOriginal<Record<string, unknown>>(),
  getCachedGatewayCatalog: async () => mocks.catalog,
}))

vi.mock('~~/server/utils/research/custom/execute', async importOriginal => ({
  ...await importOriginal<Record<string, unknown>>(),
  executeCustomResearchStep: mocks.execute,
}))

vi.mock('~~/server/utils/scheduled-job-logger', () => ({
  emitScheduledJobEvent: mocks.emitEvent,
}))

vi.mock('~~/server/utils/files/file-governance', () => ({
  validateMessageFilePolicy: async () => undefined,
}))

vi.mock('~~/server/utils/request-public-origin', () => ({
  resolveRequestOrigin: () => 'https://preview.example',
}))

vi.mock('~~/server/utils/logging/request-logger', () => ({
  useRequestLogger: () => ({ set: vi.fn() }),
}))

const GATEWAY_MODEL = {
  id: 'vendor/thinker',
  name: 'Thinker',
  toolCall: true,
  contextLength: 200_000,
  modalities: { input: ['text'], output: ['text'] },
  pricing: { input: '0.000001', output: '0.000005' },
}

const CUSTOM = {
  gateway: 'openrouter',
  preset: 'quick',
  searchProvider: 'exa',
  costCapUsd: 5,
}

type Handler = (event: unknown) => Promise<any>

async function load(module: Promise<{ default: unknown }>): Promise<Handler> {
  return (await module).default as Handler
}

describe('custom research API', () => {
  let testDb: MemoryExtractionTestDb
  let storage: ReturnType<typeof createMemoryBucket>
  let userId: number
  let chat: { id: string, slug: string }

  beforeEach(async () => {
    vi.clearAllMocks()
    mocks.requireFeature.mockResolvedValue(undefined)
    mocks.createWorkflow.mockResolvedValue(undefined)
    mocks.catalog = [GATEWAY_MODEL]
    mocks.workflowEnv.RESEARCH_WORKFLOW = {
      create: mocks.createWorkflow,
      get: vi.fn(async () => ({ terminate: vi.fn() })),
    }
    testDb = createMemoryExtractionTestDb()
    storage = createMemoryBucket()
    userId = await seedUser(testDb.db)
    chat = await seedChat(testDb.db, userId)
    vi.stubGlobal('useDb', () => testDb.db)
    vi.stubGlobal('useKV', () => ({}))
    vi.stubGlobal('buildVapidSubject', () => 'mailto:owner@example.com')
    Object.assign(useRuntimeConfig().public, {
      braveSearchCostPerThousandRequestsUsd: '5',
      anthropicWebSearchCostPerThousandSearchesUsd: '10',
      exaSearchCostPerThousandRequestsUsd: '7',
      exaContentsCostPerThousandPagesUsd: '1',
    })
    vi.stubGlobal('useFileStorage', () => storage.bucket)
    vi.stubGlobal('useUserSession', async () => ({
      user: { id: String(userId) },
    }))
    vi.stubGlobal('defineEventHandler', (handler: unknown) => handler)
    vi.stubGlobal('getRouterParams', (event: { params: unknown }) => {
      return event.params
    })
    vi.stubGlobal('readValidatedBody', async (
      event: { body: unknown },
      parse: (body: unknown) => unknown,
    ) => parse(event.body))
  })

  afterEach(() => {
    testDb.close()
    vi.unstubAllGlobals()
  })

  async function seedKeys() {
    await seedKey(testDb.db, userId, 'openrouter')
    await seedKey(testDb.db, userId, 'exa')
  }

  async function seedJob(
    values: Partial<typeof schema.researchJobs.$inferInsert> = {},
  ): Promise<string> {
    const [job] = await testDb.db.insert(schema.researchJobs).values({
      chatId: chat.id,
      userId,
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
      startedAt: new Date(),
      ...values,
    }).returning({ id: schema.researchJobs.id })

    return job!.id
  }

  async function seedMessage(text: string) {
    await testDb.db.insert(schema.messages).values({
      chatId: chat.id,
      role: 'user',
      parts: [{ type: 'text', text }],
      tools: [],
      reasoning: 'off',
    })
  }

  async function readJobs() {
    return await testDb.db.query.researchJobs.findMany()
  }

  describe('POST /internal/research/step', () => {
    async function callStep(body: Record<string, unknown>) {
      const handler = await load(
        import('../../../server/api/v1/internal/research/step/index.post'),
      )

      return await handler({ body, context: {} })
    }

    it('runs a step for the token of an active job', async () => {
      const { token, hash } = await createResearchStepToken()
      const jobId = await seedJob({ stepTokenHash: hash })

      mocks.execute.mockResolvedValueOnce({
        state: 'run',
        steps: [{ name: 'plan', timeoutSeconds: 60 }],
      })

      expect(await callStep({ version: 1, jobId, token, step: 'advance' }))
        .toEqual({
          state: 'run',
          steps: [{ name: 'plan', timeoutSeconds: 60 }],
        })

      mocks.execute.mockResolvedValueOnce({ state: 'done' })

      const response: Response = await callStep({
        version: 1, jobId, token, step: 'plan',
      })

      expect(await response.json()).toEqual({ state: 'done' })
      expect(mocks.emitEvent).toHaveBeenCalledWith(expect.anything(), 200)
    })

    it('answers failed when a step breaks', async () => {
      const { token, hash } = await createResearchStepToken()
      const jobId = await seedJob({ stepTokenHash: hash })

      mocks.execute.mockRejectedValueOnce(new Error('boom'))

      const response: Response = await callStep({
        version: 1, jobId, token, step: 'plan',
      })

      expect(await response.json()).toEqual({ state: 'failed' })
      expect(mocks.emitEvent).toHaveBeenCalledWith(expect.anything(), 500)
    })

    it('answers the same 404 to every refused call', async () => {
      const { token, hash } = await createResearchStepToken()
      const other = await createResearchStepToken()
      const endedJobId = await seedJob({
        stepTokenHash: hash,
        status: 'cancelled',
      })
      const jobId = await seedJob({ stepTokenHash: hash })
      const hostedChat = await seedChat(testDb.db, userId)
      const hostedJobId = await seedJob({
        chatId: hostedChat.id,
        engine: 'hosted',
        stepTokenHash: hash,
      })
      const valid = { version: 1, jobId, token, step: 'plan' }

      for (const body of [
        { ...valid, token: other.token },
        { ...valid, token: hash },
        { ...valid, token: '' },
        { ...valid, jobId: endedJobId },
        { ...valid, jobId: hostedJobId },
        { ...valid, jobId: 'pub-999' },
        { ...valid, version: 2 },
        {},
      ]) {
        await expect(callStep(body)).rejects.toMatchObject({
          message: 'Not found',
          status: 404,
        })
      }

      expect(mocks.execute).not.toHaveBeenCalled()
    })
  })

  describe('POST /chats/[slug]/research/stop', () => {
    async function callStop(slug = chat.slug) {
      const handler = await load(
        import('../../../server/api/v1/chats/[slug]/research/stop.post'),
      )

      return await handler({ params: { slug } })
    }

    it('asks an active run for its report', async () => {
      const jobId = await seedJob()

      expect((await callStop()).job.custom.isStopping).toBe(true)

      const [job] = await readJobs()

      expect(job).toMatchObject({ id: jobId, status: 'running' })
      expect(job!.stopRequestedAt).toBeInstanceOf(Date)
    })

    it('changes nothing after the run has ended', async () => {
      await seedJob({ status: 'completed' })
      await callStop()

      expect((await readJobs())[0]!.stopRequestedAt).toBeNull()
    })

    it('does not find runs of other people or hosted runs', async () => {
      const otherUserId = await seedUser(testDb.db)
      const otherChat = await seedChat(testDb.db, otherUserId)

      await seedJob({ chatId: otherChat.id, userId: otherUserId })
      await seedJob({ engine: 'hosted' })

      await expect(callStop(otherChat.slug))
        .rejects.toMatchObject({ status: 404 })
      await expect(callStop()).rejects.toMatchObject({ status: 404 })
    })
  })

  describe('POST /chats/research/estimate', () => {
    async function callEstimate(changes: Record<string, unknown> = {}) {
      const handler = await load(
        import('../../../server/api/v1/chats/research/estimate.post'),
      )

      return await handler({
        body: {
          model: 'vendor/thinker',
          topic: 'Heat pumps',
          gateway: 'openrouter',
          preset: 'quick',
          searchProvider: null,
          ...changes,
        },
      })
    }

    it('estimates the price and starts nothing', async () => {
      await seedKeys()

      const response = await callEstimate()

      expect(response).toMatchObject({
        preset: 'quick',
        searchProvider: 'exa',
        availableSearchProviders: ['exa'],
        caps: { sources: 60 },
      })
      expect(response.estimate.highUsd)
        .toBeGreaterThan(response.estimate.lowUsd)
      expect(response.suggestedCostCapUsd)
        .toBeGreaterThanOrEqual(response.minCostCapUsd)
      expect(await readJobs()).toEqual([])
    })

    it('counts the chat before the request', async () => {
      await seedKeys()
      await seedMessage('Tell me about home batteries. '.repeat(40))

      const alone = await callEstimate()
      const inChat = await callEstimate({ chatSlug: chat.slug })

      expect(inChat.estimate.inputTokens.low)
        .toBeGreaterThan(alone.estimate.inputTokens.low)
    })

    it('does not read the chat of another user', async () => {
      await seedKeys()

      const otherChat = await seedChat(testDb.db, await seedUser(testDb.db))

      await expect(callEstimate({ chatSlug: otherChat.slug }))
        .rejects.toMatchObject({ status: 404 })
    })

    it('follows the reasoning of the user', async () => {
      await seedKeys()
      mocks.catalog = [{ ...GATEWAY_MODEL, supportsReasoning: true }]

      const lowest = await callEstimate({ reasoning: 'off' })
      const high = await callEstimate({ reasoning: 'high' })

      expect(high.estimate.highUsd).toBeGreaterThan(lowest.estimate.highUsd)
      expect(high.minCostCapUsd).toBeGreaterThan(lowest.minCostCapUsd)
      expect(high.caps.hardWallClockMs)
        .toBeGreaterThan(lowest.caps.hardWallClockMs)
      expect(await callEstimate()).toEqual(lowest)
      await expect(callEstimate({ reasoning: 'extreme' })).rejects.toThrow()
    })

    it('ignores the reasoning of a model without a choice', async () => {
      await seedKeys()

      expect(await callEstimate({ reasoning: 'high' }))
        .toEqual(await callEstimate())
    })

    it('works with a direct model that calls tools', async () => {
      await seedKey(testDb.db, userId, 'openai')
      await seedKey(testDb.db, userId, 'brave')

      const response = await callEstimate({
        gateway: undefined,
        model: 'gpt-5.4-mini',
      })

      expect(response).toMatchObject({
        searchProvider: 'brave',
        caps: { pageReads: 0 },
      })
      expect(response.estimate.highUsd).toBeGreaterThan(0)
    })

    it('needs no search key for a Claude model', async () => {
      await seedKey(testDb.db, userId, 'anthropic')

      const response = await callEstimate({
        gateway: undefined,
        model: 'claude-haiku-5-5',
      })

      expect(response).toMatchObject({
        searchProvider: 'native',
        availableSearchProviders: ['native'],
        caps: { pageReads: 0 },
      })
      expect(response.estimate.highUsd).toBeGreaterThan(0)
    })

    it('checks the flag of the largest preset', async () => {
      await seedKeys()
      await callEstimate({ preset: 'max' })

      expect(mocks.requireFeature.mock.calls.map(call => call.at(1)))
        .toEqual(['research.custom', 'research.custom.max'])
    })

    it('needs a key of the model and of a search provider', async () => {
      await expect(callEstimate()).rejects.toMatchObject({ status: 401 })

      await seedKey(testDb.db, userId, 'openrouter')

      await expect(callEstimate()).rejects.toMatchObject({
        message: 'Deep research with this model needs a search key.',
      })
    })

    it('refuses a model that cannot call tools', async () => {
      await seedKeys()
      mocks.catalog = [{ ...GATEWAY_MODEL, toolCall: undefined }]

      await expect(callEstimate()).rejects.toMatchObject({
        message: 'This model cannot run custom deep research.',
      })

      mocks.catalog = []

      await expect(callEstimate()).rejects.toMatchObject({
        message: 'This model is not available right now.',
      })
    })
  })

  describe('POST /chats/[slug]/research', () => {
    async function callStart(changes: Record<string, unknown> = {}) {
      const handler = await load(
        import('../../../server/api/v1/chats/[slug]/research/index.post'),
      )

      return await handler({
        params: { slug: chat.slug },
        context: {},
        body: {
          model: 'vendor/thinker',
          userMessage: {
            id: 'message-1',
            parts: [{ type: 'text', text: 'Heat pumps' }],
          },
          custom: { ...CUSTOM, ...changes },
        },
      })
    }

    async function readMessages() {
      return await testDb.db.query.messages.findMany({
        where: { chatId: chat.id },
      })
    }

    it('keeps the reasoning of the user with the run', async () => {
      await seedKeys()
      mocks.catalog = [{ ...GATEWAY_MODEL, supportsReasoning: true }]
      await callStart({ reasoning: 'high' })

      expect((await readJobs())[0]!.budget).toMatchObject({
        reasoning: 'high',
        caps: { hardWallClockMs: 14 * 60_000 },
      })
      expect((await readMessages())[0]!.reasoning).toBe('high')
    })

    it('hands the run to the background Worker', async () => {
      await seedKeys()

      const { job } = await callStart()
      const [row] = await readJobs()
      const [[options]] = mocks.createWorkflow.mock.calls as unknown as [[{
        id: string
        params: { token: string }
      }]]

      expect(job).toMatchObject({
        status: 'running',
        custom: {
          gatewayId: 'openrouter',
          searchProvider: 'exa',
          preset: 'quick',
          costCapUsd: 5,
          isStopping: false,
        },
      })
      expect(row).toMatchObject({
        engine: 'custom',
        workflowInstanceId: options.id,
      })
      expect(options.params).toMatchObject({
        version: 1,
        jobId: row!.id,
        origin: 'https://preview.example',
      })
      expect(row!.stepTokenHash).not.toBe(options.params.token)
      expect(JSON.stringify(job)).not.toContain(row!.stepTokenHash)
      expect(storage.objects.get(`research/${row!.id}/brief.json`))
        .toBe('"Heat pumps"')
      expect(await readMessages()).toHaveLength(1)
    })

    it('keeps the chat before the message for the plan', async () => {
      await seedKeys()
      await seedMessage('Tell me about home batteries')
      await callStart()

      const [row] = await readJobs()

      expect(storage.objects.get(`research/${row!.id}/brief.json`))
        .toBe('"Heat pumps"')
      expect(storage.objects.get(`research/${row!.id}/chat.json`))
        .toBe('"User: Tell me about home batteries"')
    })

    it('writes nothing when the run cannot start', async () => {
      await expect(callStart()).rejects.toMatchObject({ status: 401 })
      await seedKeys()
      await expect(callStart({ costCapUsd: 0.05 })).rejects.toMatchObject({
        message: 'This cost limit is too low.',
      })
      await expect(callStart({ searchProvider: 'brave' })).rejects
        .toMatchObject({ message: 'The search key for this research is gone.' })

      delete mocks.workflowEnv.RESEARCH_WORKFLOW

      await expect(callStart()).rejects.toMatchObject({ status: 503 })
      expect(await readMessages()).toEqual([])
      expect(await readJobs()).toEqual([])
    })

    it('fails the job when the Workflow does not start', async () => {
      await seedKeys()
      mocks.createWorkflow.mockRejectedValueOnce(new Error('no workflow'))

      await expect(callStart()).rejects.toThrow()
      expect((await readJobs())[0]).toMatchObject({
        status: 'failed',
        error: { code: 'research-start-failed' },
      })
      expect(storage.objects.size).toBe(0)
    })

    it('allows one run for each chat', async () => {
      await seedKeys()
      await callStart()

      const messages = await readMessages()

      await expect(callStart()).rejects.toMatchObject({ status: 409 })
      expect(messages).toHaveLength(1)
      expect(await readMessages()).toEqual(messages)
      expect(mocks.createWorkflow).toHaveBeenCalledTimes(1)
    })

    it('refuses a chat with Google data', async () => {
      await seedKeys()
      await testDb.db.update(schema.chats).set({ googleDataAt: new Date() })

      await expect(callStart()).rejects.toMatchObject({ status: 403 })
      expect(await readMessages()).toEqual([])
    })
  })

  describe('POST /api/v1/chats/:slug/research/cancel', () => {
    it('keeps what the run spent before it was canceled', async () => {
      const jobId = await seedJob()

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
      })

      const handler = await load(import(
        '~~/server/api/v1/chats/[slug]/research/cancel.post'
      ))
      const response = await handler({ params: { slug: chat.slug } })

      expect(response.job.status).toBe('cancelled')
      expect(await testDb.db.query.researchJobs.findFirst({
        where: { id: jobId },
      })).toMatchObject({
        status: 'cancelled',
        progress: {
          sources: 20,
          searchCalls: 4,
          tokenCostUsd: 0.01,
          searchCostUsd: 0.04,
        },
      })
    })
  })
})
