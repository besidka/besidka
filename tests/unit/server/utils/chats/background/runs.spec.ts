import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import * as schema from '~~/server/db/schema'
import { serializeGenerationLease } from '~~/server/utils/chats/generation-lease'
import { generationInProgressKvKey } from '~~/server/utils/chats/generation-in-progress'
import { createFakeKnowledgeKv } from '../../../../../setup/helpers/knowledge-api'
import type { FakeKnowledgeKv } from '../../../../../setup/helpers/knowledge-api'
import {
  createMemoryExtractionTestDb,
  seedChat,
  seedMessage,
  seedUser,
} from '../../../../../setup/helpers/memory-extraction-db'
import type {
  MemoryExtractionTestDb,
} from '../../../../../setup/helpers/memory-extraction-db'

vi.mock('~~/server/utils/custom-db-types', async () => {
  const { publicIdMockFactory } = await import(
    '../../../../../setup/helpers/public-id-mock'
  )

  return await publicIdMockFactory()
})

const {
  claimBackgroundRunForPage,
  endBackgroundRun,
  findActiveBackgroundRun,
  findVisibleBackgroundRun,
  hasBackgroundRunCapacity,
  insertBackgroundRun,
  stopBackgroundRuns,
} = await import('~~/server/utils/chats/background/runs')
const { resolvePageAccess } = await import(
  '~~/server/utils/chats/background/page-access',
)
const { executeBackgroundStep } = await import(
  '~~/server/utils/chats/background/step',
)
const { BACKGROUND_RUN_STALE_MS, sweepBackgroundRuns } = await import(
  '~~/server/utils/chats/background/sweep',
)

const DAY_MS = 24 * 60 * 60 * 1000

describe('background runs', () => {
  let testDb: MemoryExtractionTestDb
  let kv: FakeKnowledgeKv
  let userId: number
  let chatId: string
  const runtime = { vapid: {} as never }
  const logger = { set: vi.fn() }

  function insert(overrides: Record<string, unknown> = {}) {
    return insertBackgroundRun(testDb.db, {
      chatId,
      userId,
      sourceRunId: 'page-run',
      messageId: 'assistant-1',
      origin: 'disconnect',
      status: 'waiting',
      round: 1,
      costLimitUsd: 2,
      startCostUsd: 0,
      ...overrides,
    } as Parameters<typeof insertBackgroundRun>[1])
  }

  async function readRun(id: string) {
    const run = await testDb.db.query.chatBackgroundRuns.findFirst({
      where: { id },
    })

    return run!
  }

  async function storeReply(parts: unknown[]) {
    await seedMessage(testDb.db, chatId, 'assistant', parts, new Date(), {
      publicId: 'assistant-1',
    })
  }

  function mark(round: number) {
    return {
      type: 'data-tool-budget',
      data: {
        round,
        maxRounds: 10,
        reason: 'paused',
        model: 'gpt-5-mini',
        gateway: null,
        reasoning: 'off',
        connectorIds: [],
      },
    }
  }

  beforeEach(async () => {
    testDb = createMemoryExtractionTestDb()
    kv = createFakeKnowledgeKv()
    vi.stubGlobal('useKV', () => kv)
    vi.stubGlobal('isPushConfigured', () => false)
    userId = await seedUser(testDb.db)
    chatId = (await seedChat(testDb.db, userId)).id
  })

  afterEach(() => {
    vi.unstubAllGlobals()
    testDb.close()
  })

  it('takes one active run for a chat and three for a user', async () => {
    expect(await insert()).toBeTruthy()
    expect(await insert({ sourceRunId: 'other-run' })).toBeNull()

    for (const sourceRunId of ['run-2', 'run-3']) {
      expect(await hasBackgroundRunCapacity(testDb.db, userId)).toBe(true)
      await insert({
        sourceRunId,
        chatId: (await seedChat(testDb.db, userId)).id,
      })
    }

    expect(await hasBackgroundRunCapacity(testDb.db, userId)).toBe(false)
  })

  it('never hands a stopped run over, whichever came first', async () => {
    await stopBackgroundRuns(testDb.db, {
      chatId,
      userId,
      pageRunId: 'page-run',
    })

    expect(await insert()).toBeNull()

    const id = await insert({ sourceRunId: 'page-run-2' })
    const stopped = await stopBackgroundRuns(testDb.db, {
      chatId,
      userId,
      pageRunId: 'page-run-2',
    })

    expect(stopped.map(run => run.id)).toEqual([id])
    expect(await readRun(id!)).toMatchObject({ status: 'stopped' })
  })

  it('stops nothing of another user', async () => {
    const id = await insert()

    expect(await stopBackgroundRuns(testDb.db, {
      chatId,
      userId: await seedUser(testDb.db),
    })).toEqual([])
    expect(await readRun(id!)).toMatchObject({ status: 'waiting' })
  })

  it('shows the page the last run, and no row that only records a Stop',
    async () => {
      const id = await insert()

      await endBackgroundRun(testDb.db, id!, {
        status: 'paused',
        reason: 'cost-limit',
      })
      await stopBackgroundRuns(testDb.db, {
        chatId,
        userId,
        pageRunId: 'later-run',
      })

      expect(await findVisibleBackgroundRun(testDb.db, chatId)).toEqual({
        id,
        status: 'paused',
        reason: 'cost-limit',
        messageId: 'assistant-1',
        round: 1,
        costLimitUsd: 2,
        error: null,
      })
    })

  describe('a request of the page', () => {
    function access(
      request: Parameters<typeof resolvePageAccess>[0]['request'],
    ) {
      return resolvePageAccess({
        db: testDb.db,
        chat: {
          id: chatId,
          messages: [{ id: 'row-1', publicId: 'user-1', role: 'user' }],
        },
        request,
        logger,
      })
    }

    it('is free when nothing runs', async () => {
      expect(await access({ kind: 'continuation' })).toBe('go')
      expect(await access({ kind: 'send', messageId: 'new' })).toBe('go')
    })

    it('takes a waiting step once, and waits for a running one', async () => {
      const id = await insert()

      expect(await access({ kind: 'continuation' })).toBe('go')
      expect(await readRun(id!)).toMatchObject({ status: 'claimed' })
      expect(await claimBackgroundRunForPage(testDb.db, {
        id: id!,
        status: 'waiting',
      })).toBe(false)

      await insert({ sourceRunId: 'run-2', status: 'handover' })

      expect(await access({ kind: 'continuation' })).toBe('wait')
    })

    it('waits with a resend and refuses another message', async () => {
      await insert()

      expect(await access({ kind: 'send', messageId: 'user-1' })).toBe('wait')
      await expect(access({ kind: 'send', messageId: 'new' }))
        .rejects.toMatchObject({ status: 409 })
    })
  })

  describe('a round', () => {
    function createLocalFetch(isFailed = false) {
      return vi.fn(async (_path: string, init: Record<string, unknown>) => {
        const { _platform } = init.context as {
          _platform: { chatBackgroundRound: { outcome?: unknown } }
        }

        _platform.chatBackgroundRound.outcome = { isFailed }

        return new Response('data: [DONE]\n\n')
      })
    }

    async function execute(
      id: string,
      step: string,
      localFetch: ReturnType<typeof createLocalFetch>,
    ) {
      return await executeBackgroundStep({
        db: testDb.db,
        run: await readRun(id),
        step,
        localFetch,
        platform: {},
        runtime,
      })
    }

    it('runs once through the chat route as the owner of the chat',
      async () => {
        await storeReply([{ type: 'text', text: 'Working.' }, mark(1)])

        const id = await insert({ appOrigin: 'https://besidka.com' })
        const run = await readRun(id!)
        const localFetch = createLocalFetch()

        expect(await execute(id!, 'round-2', localFetch)).toBe('done')

        const [path, init] = localFetch.mock.calls[0]!

        expect(path).toMatch(/^\/api\/v1\/chats\/[0-9A-Z]{26}$/)
        expect(init).toMatchObject({
          method: 'POST',
          host: 'besidka.com',
          context: {
            _platform: { authSession: { user: { id: String(userId) } } },
          },
        })
        expect(JSON.parse(init.body as string)).toMatchObject({
          continue: { messageId: 'assistant-1', round: 2 },
        })
        expect(await readRun(id!)).toMatchObject({
          status: 'waiting',
          round: 2,
          roundsRun: 1,
        })
        expect(await executeBackgroundStep({
          db: testDb.db,
          run,
          step: 'round-2',
          localFetch,
          platform: {},
          runtime,
        })).toBe('skipped')
        expect(localFetch).toHaveBeenCalledTimes(1)
      })

    it('runs nothing for a wrong step, an approval or a stopped run',
      async () => {
        await storeReply([mark(1)])

        const id = await insert()
        const run = await readRun(id!)
        const localFetch = createLocalFetch()

        expect(await execute(id!, 'round-3', localFetch)).toBe('skipped')
        expect(await execute(id!, 'other', localFetch)).toBe('skipped')

        await stopBackgroundRuns(testDb.db, { chatId, userId })

        expect(await executeBackgroundStep({
          db: testDb.db,
          run,
          step: 'round-2',
          localFetch,
          platform: {},
          runtime,
        })).toBe('skipped')
        expect(localFetch).not.toHaveBeenCalled()
      })

    it('ends the run when the round did not finish', async () => {
      await storeReply([mark(1)])

      const id = await insert()

      expect(await execute(id!, 'round-2', createLocalFetch(true)))
        .toBe('failed')
      expect(await readRun(id!)).toMatchObject({
        status: 'failed',
        reason: 'error',
      })
    })
  })

  describe('the sweep', () => {
    function sweep(now: number) {
      return sweepBackgroundRuns({ db: testDb.db, runtime, now })
    }

    it('settles a run that nobody drives, by what is stored', async () => {
      await storeReply([{ type: 'text', text: 'Done.' }])

      const id = await insert()

      expect(await sweep(Date.now())).toMatchObject({ staleCount: 0 })
      expect(await sweep(Date.now() + BACKGROUND_RUN_STALE_MS + 2_000))
        .toMatchObject({ staleCount: 1, settledCount: 1 })
      expect(await readRun(id!)).toMatchObject({ status: 'completed' })
    })

    it('ends a run with work left as interrupted, and starts none',
      async () => {
        await storeReply([mark(1)])

        const id = await insert()

        await sweep(Date.now() + BACKGROUND_RUN_STALE_MS + 2_000)

        expect(await readRun(id!)).toMatchObject({
          status: 'failed',
          reason: 'interrupted',
        })
      })

    it('leaves a round that is still alive', async () => {
      const id = await insert({ status: 'running', round: 2 })

      await storeReply([mark(1)])
      await kv.put(
        generationInProgressKvKey(chatId, 'assistant-1'),
        serializeGenerationLease({ runId: 'run-9', renewedAt: Date.now() }),
      )
      await sweep(Date.now() + BACKGROUND_RUN_STALE_MS + 2_000)

      expect(await readRun(id!)).toMatchObject({ status: 'running' })
    })

    it('deletes ended runs after 30 days', async () => {
      const id = await insert()

      await endBackgroundRun(testDb.db, id!, { status: 'completed' })
      await sweep(Date.now() + 29 * DAY_MS)
      expect(await readRun(id!)).toBeDefined()

      expect(await sweep(Date.now() + 31 * DAY_MS))
        .toMatchObject({ deletedCount: 1 })
      expect(await testDb.db.select().from(schema.chatBackgroundRuns))
        .toEqual([])
    })
  })

  it('finds no active run after the end', async () => {
    const id = await insert()

    await endBackgroundRun(testDb.db, id!, { status: 'completed' })

    expect(await findActiveBackgroundRun(testDb.db, chatId)).toBeNull()
  })
})
