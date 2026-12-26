import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import { createResearchStepToken } from '~~/server/utils/research/custom/token'
import {
  createMemoryExtractionTestDb,
  type MemoryExtractionTestDb,
  seedChat,
  seedMessage,
  seedUser,
} from '../../setup/helpers/memory-extraction-db'
import { createFakeKnowledgeKv } from '../../setup/helpers/knowledge-api'

const mocks = vi.hoisted(() => ({
  emitEvent: vi.fn(async () => undefined),
  evaluateFeature: vi.fn(),
  localFetch: vi.fn(),
}))

vi.mock('cloudflare:workers', () => ({ env: {} }))

vi.mock('~~/server/utils/custom-db-types', async () => {
  const { publicIdMockFactory } = await import(
    '../../setup/helpers/public-id-mock'
  )

  return await publicIdMockFactory()
})

vi.mock('~~/server/utils/features/context', () => ({
  evaluateFeatureForEvent: mocks.evaluateFeature,
}))

vi.mock('~~/server/utils/scheduled-job-logger', () => ({
  emitScheduledJobEvent: mocks.emitEvent,
}))

vi.mock('~~/server/utils/logging/request-logger', () => ({
  useRequestLogger: () => ({ set: vi.fn() }),
}))

const { insertBackgroundRun } = await import(
  '~~/server/utils/chats/background/runs',
)

type Handler = (event: unknown) => Promise<any>
type RunValues = Partial<Parameters<typeof insertBackgroundRun>[1]>

describe('background part of a chat reply API', () => {
  let testDb: MemoryExtractionTestDb
  let userId: number
  let chat: { id: string, slug: string }

  beforeEach(async () => {
    vi.clearAllMocks()
    mocks.evaluateFeature.mockResolvedValue({ active: true })
    testDb = createMemoryExtractionTestDb()
    userId = await seedUser(testDb.db)
    chat = await seedChat(testDb.db, userId)
    vi.stubGlobal('useDb', () => testDb.db)
    vi.stubGlobal('useKV', () => createFakeKnowledgeKv())
    vi.stubGlobal('buildVapidSubject', () => 'mailto:owner@example.com')
    vi.stubGlobal('isPushConfigured', () => false)
    vi.stubGlobal('useNitroApp', () => ({ localFetch: mocks.localFetch }))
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

  async function seedRun(values: RunValues = {}): Promise<string> {
    const id = await insertBackgroundRun(testDb.db, {
      chatId: chat.id,
      userId,
      sourceRunId: crypto.randomUUID(),
      messageId: 'assistant-1',
      origin: 'disconnect',
      status: 'waiting',
      round: 1,
      costLimitUsd: 2,
      startCostUsd: 0,
      ...values,
    })

    return id!
  }

  async function readRun(id: string) {
    return await testDb.db.query.chatBackgroundRuns.findFirst({
      where: { id },
    })
  }

  async function storePausedReply() {
    await seedMessage(testDb.db, chat.id, 'assistant', [
      { type: 'text', text: 'More to go.' },
      {
        type: 'data-tool-budget',
        data: {
          round: 1,
          maxRounds: 10,
          reason: 'paused',
          model: 'gpt-5-mini',
          gateway: null,
          reasoning: 'off',
          connectorIds: [],
        },
      },
    ], new Date(), { publicId: 'assistant-1' })
  }

  describe('POST /internal/chats/background/step', () => {
    async function callStep(
      body: Record<string, unknown>,
      context: Record<string, unknown> = {},
    ) {
      const { default: handler } = await import(
        '../../../server/api/v1/internal/chats/background/step/index.post',
      )

      return await (handler as unknown as Handler)({ body, context })
    }

    it('plans the next round for the token of an active run', async () => {
      const { token, hash } = await createResearchStepToken()
      const jobId = await seedRun({ stepTokenHash: hash })
      const context: Record<string, any> = {}

      await storePausedReply()

      expect(await callStep(
        { version: 1, jobId, token, step: 'advance' },
        context,
      )).toEqual({
        state: 'run',
        steps: [{ name: 'round-2', timeoutSeconds: 720 }],
      })
      expect(context.authSession.user.id).toBe(String(userId))
      expect(mocks.localFetch).not.toHaveBeenCalled()
    })

    it('ends the run when the feature was switched off', async () => {
      const { token, hash } = await createResearchStepToken()
      const jobId = await seedRun({ stepTokenHash: hash })

      await storePausedReply()
      mocks.evaluateFeature.mockResolvedValue({ active: false })

      expect(await callStep({ version: 1, jobId, token, step: 'advance' }))
        .toEqual({ state: 'finished' })
      expect(await readRun(jobId)).toMatchObject({
        status: 'paused',
        reason: 'feature-off',
      })
    })

    it('keeps the run when the flag cannot be read', async () => {
      const { token, hash } = await createResearchStepToken()
      const jobId = await seedRun({ stepTokenHash: hash })

      await storePausedReply()
      mocks.evaluateFeature.mockRejectedValue(new Error('D1 is busy'))

      await expect(callStep({ version: 1, jobId, token, step: 'advance' }))
        .rejects.toThrow('D1 is busy')
      expect(await readRun(jobId)).toMatchObject({ status: 'waiting' })
    })

    it('runs a round and answers failed when it breaks', async () => {
      const { token, hash } = await createResearchStepToken()
      const jobId = await seedRun({ stepTokenHash: hash })

      await storePausedReply()
      mocks.localFetch.mockResolvedValueOnce(
        Response.json({ message: 'No API key' }, { status: 400 }),
      )

      const response: Response = await callStep({
        version: 1, jobId, token, step: 'round-2',
      })

      expect(await response.json()).toEqual({ state: 'failed' })
      expect(mocks.localFetch).toHaveBeenCalledOnce()
      expect(await readRun(jobId)).toMatchObject({
        status: 'failed',
        reason: 'error',
        error: 'No API key',
      })
    })

    it('answers the same 404 to every refused call', async () => {
      const { token, hash } = await createResearchStepToken()
      const other = await createResearchStepToken()
      const otherChat = await seedChat(testDb.db, userId)
      const endedJobId = await seedRun({
        chatId: otherChat.id,
        status: 'stopped',
        stepTokenHash: hash,
      })
      const thirdChat = await seedChat(testDb.db, userId)
      const withoutTokenJobId = await seedRun({ chatId: thirdChat.id })
      const jobId = await seedRun({ stepTokenHash: hash })
      const valid = { version: 1, jobId, token, step: 'round-2' }

      await storePausedReply()

      for (const body of [
        { ...valid, token: other.token },
        { ...valid, token: hash },
        { ...valid, token: '' },
        { ...valid, jobId: endedJobId },
        { ...valid, jobId: withoutTokenJobId },
        { ...valid, jobId: 'pub-999' },
        { ...valid, version: 2 },
        {},
      ]) {
        await expect(callStep(body)).rejects.toMatchObject({
          message: 'Not found',
          status: 404,
        })
      }

      expect(mocks.localFetch).not.toHaveBeenCalled()
    })
  })

  describe('GET /chats/[slug]/background-run', () => {
    async function readBackgroundRun(slug = chat.slug) {
      const { default: handler } = await import(
        '../../../server/api/v1/chats/[slug]/background-run.get',
      )

      return await (handler as unknown as Handler)({
        params: { slug },
        context: { params: { slug } },
      })
    }

    it('shows only what the page needs', async () => {
      expect(await readBackgroundRun()).toEqual({ run: null })

      const id = await seedRun({ stepTokenHash: 'a'.repeat(64) })

      expect(await readBackgroundRun()).toEqual({
        run: {
          id,
          status: 'waiting',
          reason: null,
          messageId: 'assistant-1',
          round: 1,
          costLimitUsd: 2,
          error: null,
        },
      })
    })

    it('does not find the chat of another user', async () => {
      const strangerId = await seedUser(testDb.db)
      const strangerChat = await seedChat(testDb.db, strangerId)

      await expect(readBackgroundRun(strangerChat.slug))
        .rejects.toMatchObject({ status: 404 })
    })
  })
})
