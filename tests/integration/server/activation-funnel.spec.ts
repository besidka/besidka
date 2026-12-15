import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import { eq } from 'drizzle-orm'
import * as schema from '~~/server/db/schema'
import {
  recordFirstChatMessageActivation,
  recordFirstSendAttemptActivation,
  recordFirstSendFailedActivation,
  recordKeyCheckFailedActivation,
} from '~~/server/utils/analytics/activation'
import { readActivationFunnel } from '~~/server/utils/analytics/funnel'
import {
  createMemoryExtractionTestDb,
  seedChat,
  seedMessage,
  seedUser,
  textPart,
} from '../../setup/helpers/memory-extraction-db'
import type {
  MemoryExtractionTestDb,
} from '../../setup/helpers/memory-extraction-db'

const NOW = new Date('2026-12-09T12:00:00.000Z')
const DAY_SECONDS = 24 * 60 * 60

function daysAgo(days: number): Date {
  return new Date(NOW.getTime() - days * DAY_SECONDS * 1000)
}

const logger = { set: vi.fn() }

describe('activation funnel', () => {
  let testDb: MemoryExtractionTestDb
  const writeDataPoint = vi.fn()

  async function signUp(at: Date): Promise<number> {
    const userId = await seedUser(testDb.db, null)

    await testDb.db.insert(schema.userActivationEvents).values({
      userId,
      event: 'signup_completed',
      createdAt: at,
    })

    return userId
  }

  async function readEvents(userId: number) {
    return await testDb.db.select({
      event: schema.userActivationEvents.event,
      provider: schema.userActivationEvents.provider,
      detail: schema.userActivationEvents.detail,
    })
      .from(schema.userActivationEvents)
      .where(eq(schema.userActivationEvents.userId, userId))
  }

  beforeEach(() => {
    testDb = createMemoryExtractionTestDb()
    vi.stubGlobal('useDb', () => testDb.db)
    vi.stubGlobal('useAnalytics', () => ({ writeDataPoint }))
    writeDataPoint.mockClear()
    logger.set.mockClear()
  })

  afterEach(() => {
    vi.unstubAllGlobals()
    testDb.close()
  })

  it('records a first send failure with its error code once', async () => {
    const userId = await signUp(daysAgo(1))

    await expect(recordFirstSendFailedActivation(
      userId,
      'anthropic',
      'provider-auth',
      logger,
    )).resolves.toBe('fired')
    await expect(recordFirstSendFailedActivation(
      userId,
      'anthropic',
      'provider-quota-exceeded',
      logger,
    )).resolves.toBe('skipped')

    expect(await readEvents(userId)).toContainEqual({
      event: 'first_send_failed',
      provider: 'anthropic',
      detail: 'provider-auth',
    })
    expect(writeDataPoint).toHaveBeenCalledWith(expect.objectContaining({
      blobs: [
        'first_send_failed',
        'none',
        'none',
        'none',
        'anthropic',
        'provider-auth',
      ],
    }))
  })

  it('does not record a failure after the first reply', async () => {
    const userId = await signUp(daysAgo(1))

    await recordFirstChatMessageActivation(userId, 'google', logger)

    await expect(recordFirstSendFailedActivation(
      userId,
      'google',
      'provider-rate-limit',
      logger,
    )).resolves.toBe('skipped')
  })

  it('skips users without a signup row', async () => {
    const userId = await seedUser(testDb.db, null)

    await expect(recordFirstSendAttemptActivation(userId, 'openai', logger))
      .resolves.toBe('skipped')
  })

  it('counts the cohort that signed up in the window', async () => {
    const replied = await signUp(daysAgo(2))
    const failed = await signUp(daysAgo(3))
    const keyOnly = await signUp(daysAgo(5))
    const outside = await signUp(daysAgo(20))

    for (const userId of [replied, failed, keyOnly, outside]) {
      await testDb.db.insert(schema.userActivationEvents).values({
        userId,
        event: 'first_provider_key_added',
        provider: 'anthropic',
      })
    }

    await recordFirstSendAttemptActivation(replied, 'deepseek', logger)
    await recordFirstChatMessageActivation(replied, 'deepseek', logger)
    await recordFirstSendAttemptActivation(failed, 'anthropic', logger)
    await recordFirstSendFailedActivation(
      failed,
      'anthropic',
      'provider-auth',
      logger,
    )
    await recordKeyCheckFailedActivation(
      keyOnly,
      'anthropic',
      'rejected',
      logger,
    )
    await recordFirstSendAttemptActivation(outside, 'anthropic', logger)

    const funnel = await readActivationFunnel(testDb.db, 7, NOW)

    expect(funnel.steps).toEqual([
      { id: 'signed_up', count: 3 },
      { id: 'key_added', count: 3 },
      { id: 'send_attempted', count: 2 },
      { id: 'replied', count: 1 },
      { id: 'send_failed', count: 1 },
      { id: 'key_check_failed', count: 1 },
    ])
    expect(funnel.failureReasons).toEqual(expect.arrayContaining([
      {
        event: 'first_send_failed',
        provider: 'anthropic',
        reason: 'provider-auth',
        count: 1,
      },
      {
        event: 'key_check_failed',
        provider: 'anthropic',
        reason: 'rejected',
        count: 1,
      },
    ]))

    const wider = await readActivationFunnel(testDb.db, 30, NOW)

    expect(wider.steps[0]).toEqual({ id: 'signed_up', count: 4 })
  })

  it('counts sends made before attempts were recorded', async () => {
    const repliedEarly = await signUp(daysAgo(2))
    const sentOnly = await signUp(daysAgo(3))
    const assistantOnly = await signUp(daysAgo(4))
    await signUp(daysAgo(5))
    const outside = await signUp(daysAgo(20))

    await testDb.db.insert(schema.userActivationEvents).values({
      userId: repliedEarly,
      event: 'first_chat_message',
      provider: 'google',
    })

    const sentChat = await seedChat(testDb.db, sentOnly)

    await seedMessage(
      testDb.db,
      sentChat.id,
      'user',
      [textPart('Hello')],
      daysAgo(3),
    )
    await seedMessage(
      testDb.db,
      sentChat.id,
      'user',
      [textPart('Anyone there?')],
      daysAgo(3),
    )

    const assistantChat = await seedChat(testDb.db, assistantOnly)

    await seedMessage(
      testDb.db,
      assistantChat.id,
      'assistant',
      [textPart('Welcome')],
      daysAgo(4),
    )

    const branchedOnly = await signUp(daysAgo(6))
    const branchedChat = await seedChat(testDb.db, branchedOnly, {
      branchedFromShareSlug: 'shared-chat',
    })

    await seedMessage(
      testDb.db,
      branchedChat.id,
      'user',
      [textPart('Copied from the share')],
      daysAgo(6),
    )

    const outsideChat = await seedChat(testDb.db, outside)

    await seedMessage(
      testDb.db,
      outsideChat.id,
      'user',
      [textPart('Hi')],
      daysAgo(20),
    )

    const funnel = await readActivationFunnel(testDb.db, 7, NOW)
    const steps = Object.fromEntries(funnel.steps.map((step) => {
      return [step.id, step.count]
    }))

    expect(steps.signed_up).toBe(5)
    expect(steps.send_attempted).toBe(2)
    expect(steps.replied).toBe(1)
    expect(steps.send_attempted).toBeGreaterThanOrEqual(steps.replied!)
  })
})
