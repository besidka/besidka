import { beforeEach, describe, expect, it, vi } from 'vitest'
import {
  runOrganizationTelemetryJob,
} from '~~/server/plugins/organization-telemetry-sender'

const mocks = vi.hoisted(() => {
  Object.assign(globalThis, {
    defineNitroPlugin: (plugin: unknown) => plugin,
  })

  return { send: vi.fn(), ship: vi.fn(async () => undefined) }
})

vi.mock('~~/server/utils/evlog-drains', () => ({
  shipWideEventToAxiom: vi.fn(),
}))
vi.mock('~~/server/utils/organizations/telemetry/send', () => ({
  sendDueTelemetry: mocks.send,
}))

async function run() {
  const logger = {
    set: vi.fn(),
    emit: vi.fn((input: { status: number }) => ({ status: input.status })),
  }

  await runOrganizationTelemetryJob({
    controller: { cron: '* * * * *', scheduledTime: 1 },
    createLogger: (() => logger) as never,
    shipWideEvent: mocks.ship as never,
    db: {} as never,
  })

  return logger
}

describe('the job that sends the telemetry of organizations', () => {
  beforeEach(() => {
    vi.clearAllMocks()
  })

  it('writes nothing when nothing waited', async () => {
    mocks.send.mockResolvedValue({ deliveries: [], failures: [] })

    expect((await run()).emit).not.toHaveBeenCalled()
    expect(mocks.ship).not.toHaveBeenCalled()
  })

  it('writes numbers, and a dead service is no error of Besidka', async () => {
    const deliveries = [
      { organizationId: 1, events: 5, error: null },
      { organizationId: 2, events: 0, error: 'timeout' },
    ]

    mocks.send.mockResolvedValue({ deliveries, failures: [] })

    const logger = await run()

    expect(logger.set).toHaveBeenCalledWith({
      attributes: {
        organizationTelemetry: {
          organizations: 2, events: 5, failed: 1, deliveries,
        },
      },
    })
    expect(logger.emit).toHaveBeenCalledWith({ status: 200 })
  })

  it.each([
    ['one organization', () => {
      return Promise.resolve({ deliveries: [], failures: [new Error('D1')] })
    }],
    ['everything', () => Promise.reject(new Error('D1'))],
  ])('reports a failure of %s as a 500', async (_name, result) => {
    mocks.send.mockImplementation(result)

    expect((await run()).emit).toHaveBeenCalledWith({ status: 500 })
  })
})
