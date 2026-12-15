import { describe, expect, it, vi } from 'vitest'

import {
  runKeyProviderStatsJob,
} from '~~/server/plugins/key-provider-stats'

vi.hoisted(() => {
  Object.assign(globalThis, {
    defineNitroPlugin: (plugin: unknown) => plugin,
  })
})

vi.mock('~~/server/utils/evlog-drains', () => ({
  shipWideEventToAxiom: vi.fn(),
}))

function createLogger() {
  const logger = {
    set: vi.fn(),
    emit: vi.fn((input: { status: number }) => {
      return { status: input.status }
    }),
  }

  return logger
}

function createDb(
  rows: Array<{ provider: string, keys: number }>,
  users: number,
) {
  return {
    select: vi.fn(() => {
      return {
        from: vi.fn(() => {
          return {
            where: vi.fn(() => {
              const usersQuery = Promise.resolve([{ users }])

              return Object.assign(usersQuery, {
                groupBy: vi.fn(async () => {
                  return rows
                }),
              })
            }),
          }
        }),
      }
    }),
  }
}

describe('runKeyProviderStatsJob', () => {
  it('logs aggregate counts only and ships the event', async () => {
    const logger = createLogger()
    const shipWideEvent = vi.fn(async () => {
      return undefined
    })

    await runKeyProviderStatsJob({
      controller: { cron: '0 * * * *', scheduledTime: Date.UTC(2026, 11, 15) },
      createLogger: (() => logger) as never,
      shipWideEvent: shipWideEvent as never,
      db: createDb([
        { provider: 'anthropic', keys: 27 },
        { provider: 'google', keys: 35 },
      ], 50) as never,
    })

    expect(logger.set).toHaveBeenCalledWith({
      attributes: {
        keyProviderStats: {
          cron: '0 * * * *',
          providers: JSON.stringify([
            { provider: 'google', keys: 35 },
            { provider: 'anthropic', keys: 27 },
          ]),
          total: 62,
          users: 50,
        },
      },
    })
    expect(logger.emit).toHaveBeenCalledWith({ status: 200 })
    expect(shipWideEvent).toHaveBeenCalledTimes(1)
  })

  it('uses an injected count without loading the module', async () => {
    const logger = createLogger()
    const runCount = vi.fn(async () => {
      return { providers: [{ provider: 'xai', keys: 5 }], users: 5 }
    })

    await runKeyProviderStatsJob({
      controller: { cron: '0 * * * *', scheduledTime: 0 },
      createLogger: (() => logger) as never,
      shipWideEvent: vi.fn(async () => undefined) as never,
      db: {} as never,
      runCount: runCount as never,
    })

    expect(runCount).toHaveBeenCalledWith({})
    expect(logger.set).toHaveBeenCalledWith({
      attributes: {
        keyProviderStats: {
          cron: '0 * * * *',
          providers: '[{"provider":"xai","keys":5}]',
          total: 5,
          users: 5,
        },
      },
    })
  })

  it('logs the error and emits 500 when the query fails', async () => {
    const logger = createLogger()

    await runKeyProviderStatsJob({
      controller: { cron: '0 * * * *', scheduledTime: 0 },
      createLogger: (() => logger) as never,
      shipWideEvent: vi.fn(async () => undefined) as never,
      db: {
        select: vi.fn(() => {
          throw new Error('D1 down')
        }),
      } as never,
    })

    expect(logger.set).toHaveBeenCalledWith({
      attributes: {
        keyProviderStats: { error: 'D1 down' },
      },
    })
    expect(logger.emit).toHaveBeenCalledWith({ status: 500 })
  })
})
