import { describe, expect, it, vi } from 'vitest'

import {
  runColorThemeStatsJob,
} from '~~/server/plugins/color-theme-stats'

vi.hoisted(() => {
  Object.assign(globalThis, {
    defineNitroPlugin: (plugin: unknown) => plugin,
  })
})

vi.mock('~~/server/utils/evlog-drains', () => ({
  shipWideEventToAxiom: vi.fn(),
}))

function createLogger() {
  return {
    set: vi.fn(),
    emit: vi.fn((input: { status: number }) => {
      return { status: input.status }
    }),
  }
}

describe('runColorThemeStatsJob', () => {
  it('ships the counts with the themes as a JSON string', async () => {
    const logger = createLogger()
    const shipWideEvent = vi.fn(async () => undefined)
    const themes = [
      { theme: 'Sky', kind: 'ready', users: 2, organizations: 1 },
    ]
    const runCount = vi.fn(async () => {
      return { themes, usersWithoutTheme: 7, organizationsWithoutTheme: 3 }
    })

    await runColorThemeStatsJob({
      controller: { cron: '0 * * * *', scheduledTime: 0 },
      createLogger: (() => logger) as never,
      shipWideEvent: shipWideEvent as never,
      db: {} as never,
      runCount: runCount as never,
    })

    expect(logger.set).toHaveBeenCalledWith({
      attributes: {
        colorThemeStats: {
          cron: '0 * * * *',
          themes: JSON.stringify(themes),
          usersWithoutTheme: 7,
          organizationsWithoutTheme: 3,
        },
      },
    })
    expect(logger.emit).toHaveBeenCalledWith({ status: 200 })
    expect(shipWideEvent).toHaveBeenCalledTimes(1)
  })

  it('logs the error and emits 500 when the query fails', async () => {
    const logger = createLogger()

    await runColorThemeStatsJob({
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
      attributes: { colorThemeStats: { error: 'D1 down' } },
    })
    expect(logger.emit).toHaveBeenCalledWith({ status: 500 })
  })
})
