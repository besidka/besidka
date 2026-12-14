import { describe, expect, it, vi } from 'vitest'

import {
  runVoiceInputLanguageSweepJob,
} from '~~/server/plugins/voice-input-language-sweep'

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

describe('runVoiceInputLanguageSweepJob', () => {
  it('logs only the number of days and events', async () => {
    const logger = createLogger()
    const shipTotals = vi.fn(async () => {
      return { days: ['2026-12-13'], events: 4 }
    })
    const shipWideEvent = vi.fn(async () => {
      return undefined
    })

    await runVoiceInputLanguageSweepJob({
      controller: { cron: '0 * * * *', scheduledTime: Date.UTC(2026, 11, 14) },
      createLogger: (() => logger) as never,
      shipTotals: shipTotals as never,
      shipWideEvent: shipWideEvent as never,
    })

    expect(shipTotals).toHaveBeenCalledWith({
      now: new Date(Date.UTC(2026, 11, 14)),
    })
    expect(logger.set).toHaveBeenCalledWith({
      attributes: {
        voiceInputLanguageSweep: { cron: '0 * * * *', days: 1, events: 4 },
      },
    })
    expect(logger.emit).toHaveBeenCalledWith({ status: 200 })
    expect(shipWideEvent).toHaveBeenCalledTimes(1)
  })

  it('logs the error and emits 500 when shipping fails', async () => {
    const logger = createLogger()

    await runVoiceInputLanguageSweepJob({
      controller: { cron: '0 * * * *', scheduledTime: 0 },
      createLogger: (() => logger) as never,
      shipTotals: vi.fn(async () => {
        throw new Error('Axiom down')
      }) as never,
      shipWideEvent: vi.fn(async () => undefined) as never,
    })

    expect(logger.set).toHaveBeenCalledWith({
      attributes: {
        voiceInputLanguageSweep: { error: 'Axiom down' },
      },
    })
    expect(logger.emit).toHaveBeenCalledWith({ status: 500 })
  })
})
