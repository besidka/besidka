import { beforeEach, describe, expect, it, vi } from 'vitest'
import {
  runChatBackgroundSweepJob,
} from '~~/server/plugins/chat-background-sweep'

const mocks = vi.hoisted(() => {
  Object.assign(globalThis, {
    defineNitroPlugin: (plugin: unknown) => plugin,
  })

  return { sweep: vi.fn() }
})

vi.mock('~~/server/utils/evlog-drains', () => ({
  shipWideEventToAxiom: vi.fn(),
}))

vi.mock('~~/server/utils/chats/background/sweep', () => ({
  sweepBackgroundRuns: mocks.sweep,
}))

function createLogger() {
  return {
    set: vi.fn(),
    emit: vi.fn((input: { status: number }) => ({ status: input.status })),
  }
}

describe('runChatBackgroundSweepJob', () => {
  const runtime = { vapid: {} as never }
  const controller = { cron: '*/5 * * * *', scheduledTime: 1_000 }

  beforeEach(() => {
    mocks.sweep.mockReset()
  })

  it('logs only the counts', async () => {
    const logger = createLogger()
    const db = {}

    mocks.sweep.mockResolvedValue({
      staleCount: 2,
      settledCount: 1,
      deletedCount: 0,
    })

    await runChatBackgroundSweepJob({
      controller,
      runtime,
      db: db as never,
      createLogger: (() => logger) as never,
      shipWideEvent: vi.fn(async () => undefined) as never,
    })

    expect(mocks.sweep).toHaveBeenCalledWith({ db, runtime, now: 1_000 })
    expect(logger.set).toHaveBeenCalledWith({
      attributes: {
        chatBackgroundSweep: {
          cron: '*/5 * * * *',
          staleCount: 2,
          settledCount: 1,
          deletedCount: 0,
        },
      },
    })
    expect(logger.emit).toHaveBeenCalledWith({ status: 200 })
  })

  it('logs the error and emits 500 when the sweep fails', async () => {
    const logger = createLogger()

    mocks.sweep.mockRejectedValue(new Error('D1 is busy'))

    await runChatBackgroundSweepJob({
      controller,
      runtime,
      db: {} as never,
      createLogger: (() => logger) as never,
      shipWideEvent: vi.fn(async () => undefined) as never,
    })

    expect(logger.set).toHaveBeenCalledWith({
      attributes: { chatBackgroundSweep: { error: 'D1 is busy' } },
    })
    expect(logger.emit).toHaveBeenCalledWith({ status: 500 })
  })
})
