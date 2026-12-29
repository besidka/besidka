import { beforeEach, describe, expect, it, vi } from 'vitest'

const { bookExpiredReservations, deleteOldUsageMarks } = vi.hoisted(() => ({
  bookExpiredReservations: vi.fn(),
  deleteOldUsageMarks: vi.fn(),
}))

vi.mock('~~/server/utils/site/spending', () => ({
  bookExpiredReservations, deleteOldUsageMarks,
}))

const SCHEDULED_TIME = Date.UTC(2027, 0, 10, 12)
const HOURLY_CRON = '0 * * * *'
const db = {} as never

async function run() {
  const set = vi.fn()
  const emit = vi.fn()
  const createLogger = vi.fn().mockReturnValue({ set, emit })
  const { runSiteSpendingSweep } = await import(
    '../../../server/plugins/site-spending-sweep'
  )

  await runSiteSpendingSweep({
    controller: { cron: HOURLY_CRON, scheduledTime: SCHEDULED_TIME },
    createLogger,
    db,
  })

  return { createLogger, set, emit }
}

describe('site spending sweep plugin', () => {
  beforeEach(() => {
    bookExpiredReservations.mockReset()
    deleteOldUsageMarks.mockReset()
    vi.stubGlobal('defineNitroPlugin', (plugin: unknown) => plugin)
  })

  it('books what nobody ended and says how many', async () => {
    bookExpiredReservations.mockResolvedValue(3)

    const { createLogger, emit, set } = await run()

    expect(bookExpiredReservations)
      .toHaveBeenCalledExactlyOnceWith(db, new Date(SCHEDULED_TIME))
    expect(createLogger).toHaveBeenCalledWith({
      method: 'CRON',
      path: '/internal/jobs/site-spending-sweep',
      requestId: `site-spending-sweep-${SCHEDULED_TIME}`,
    })
    expect(set).toHaveBeenCalledWith({
      attributes: { siteSpendingSweep: { cron: HOURLY_CRON, booked: 3 } },
    })
    expect(emit).toHaveBeenCalledWith({ status: 200 })
  })

  it('emits 500 when the database fails, after the marks went', async () => {
    bookExpiredReservations.mockRejectedValue(new Error('d1 down'))

    const { emit, set } = await run()

    expect(deleteOldUsageMarks)
      .toHaveBeenCalledExactlyOnceWith(db, new Date(SCHEDULED_TIME))

    expect(set).toHaveBeenCalledWith({
      attributes: { siteSpendingSweep: { error: 'd1 down' } },
    })
    expect(emit).toHaveBeenCalledWith({ status: 500 })
  })

  it('ignores other crons', async () => {
    const hook = vi.fn()
    const plugin = (await import('../../../server/plugins/site-spending-sweep'))
      .default as unknown as (nitroApp: unknown) => void

    plugin({ hooks: { hook } })
    await hook.mock.calls[0]![1]({
      controller: { cron: '*/5 * * * *', scheduledTime: SCHEDULED_TIME },
    })

    expect(bookExpiredReservations).not.toHaveBeenCalled()
  })
})
