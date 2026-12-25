import { beforeEach, describe, expect, it, vi } from 'vitest'
import type { ResearchProgress } from '#shared/types/research-custom.d'
import {
  buildResearchRunLog,
  logResearchRun,
} from '~~/server/utils/research/run-log'

const mocks = vi.hoisted(() => ({
  createRequestLogger: vi.fn(),
  emitEvent: vi.fn(async () => undefined),
  set: vi.fn(),
}))

vi.mock('evlog', () => ({
  createRequestLogger: mocks.createRequestLogger,
}))

vi.mock('~~/server/utils/scheduled-job-logger', () => ({
  emitScheduledJobEvent: mocks.emitEvent,
}))

type RunRow = Parameters<typeof buildResearchRunLog>[0]

const STARTED_AT = new Date('2026-12-25T10:00:00Z')
const NOW = STARTED_AT.getTime() + 90_000

const PROGRESS: ResearchProgress = {
  phase: 'writing',
  searchCalls: 24,
  pageReads: 39,
  sources: 120,
  segmentsDone: 6,
  segmentsPlanned: 6,
  inputTokens: 5000,
  outputTokens: 700,
  cachedInputTokens: 0,
  tokenCostUsd: 0.5,
  searchCostUsd: 0.25,
  hasUnknownCost: false,
}

function createRow(overrides: Partial<RunRow> = {}): RunRow {
  return {
    id: 'job-1',
    userId: 7,
    provider: 'anthropic',
    gatewayId: null,
    modelId: 'claude-haiku-5-5',
    level: 'standard',
    engine: 'custom',
    searchProvider: 'exa',
    budget: null,
    providerJobId: null,
    startedAt: STARTED_AT,
    ...overrides,
  }
}

describe('buildResearchRunLog', () => {
  it('describes a finished custom run', () => {
    expect(buildResearchRunLog(createRow(), {
      outcome: 'completed',
      progress: PROGRESS,
      sourcesCited: 31,
    }, NOW)).toEqual({
      outcome: 'completed',
      engine: 'custom',
      provider: 'anthropic',
      model: 'claude-haiku-5-5',
      level: 'standard',
      searchProvider: 'exa',
      durationMs: 90_000,
      sourcesFound: 120,
      sourcesCited: 31,
      searches: 24,
      pageReads: 39,
      costUsd: 0.75,
      isCostPartial: false,
      isMock: false,
    })
  })

  it('names the gateway of a run', () => {
    expect(buildResearchRunLog(createRow({
      provider: 'openrouter',
      gatewayId: 'openrouter',
    }), { outcome: 'canceled' }, NOW)).toMatchObject({
      outcome: 'canceled',
      provider: 'openrouter',
      gateway: 'openrouter',
    })
  })

  it('describes a run of the research agent of a provider', () => {
    expect(buildResearchRunLog(createRow({
      provider: 'google',
      modelId: 'deep-research',
      level: 'quick',
      engine: null,
      searchProvider: null,
      providerJobId: 'mock_1',
    }), {
      outcome: 'completed',
      sourcesCited: 12,
      costUsd: 2,
    }, NOW)).toEqual({
      outcome: 'completed',
      engine: 'provider',
      provider: 'google',
      model: 'deep-research',
      level: 'quick',
      searchProvider: 'native',
      durationMs: 90_000,
      sourcesCited: 12,
      costUsd: 2,
      isMock: true,
    })
  })

  it('leaves out what is not known, never 0', () => {
    const log = buildResearchRunLog(createRow({ startedAt: null }), {
      outcome: 'failed',
      progress: {
        ...PROGRESS,
        tokenCostUsd: 0,
        searchCostUsd: 0,
        hasUnknownCost: true,
      },
      errorCode: 'research-start-failed',
    }, NOW)

    expect(log).toMatchObject({
      errorCode: 'research-start-failed',
      isCostPartial: true,
    })
    expect(log).not.toHaveProperty('costUsd')
    expect(log).not.toHaveProperty('durationMs')
    expect(log).not.toHaveProperty('sourcesCited')
  })
})

describe('logResearchRun', () => {
  beforeEach(() => {
    vi.clearAllMocks()
    mocks.createRequestLogger.mockReturnValue({ set: mocks.set })
  })

  it('writes one event that is not a web search of a chat', async () => {
    await logResearchRun(createRow(), {
      outcome: 'completed',
      progress: PROGRESS,
    })

    expect(mocks.set).toHaveBeenCalledOnce()
    expect(mocks.set).toHaveBeenCalledWith({
      userId: 7,
      operation: 'research-run',
      research: { phase: 'end', jobId: 'job-1', status: 'completed' },
      attributes: {
        researchRun: expect.objectContaining({ searches: 24 }),
      },
    })
    expect(mocks.emitEvent).toHaveBeenCalledOnce()
  })
  it('never holds a request while the event is on its way', async () => {
    const waitUntil = vi.fn()

    mocks.emitEvent.mockReturnValueOnce(new Promise(() => {}))

    await logResearchRun(createRow(), { outcome: 'canceled' }, waitUntil)

    expect(waitUntil).toHaveBeenCalledOnce()
  })

  it('takes waitUntil from the request when the caller has none', async () => {
    const waitUntil = vi.fn()

    vi.stubGlobal('useEvent', () => ({
      context: { cloudflare: { context: { waitUntil } } },
    }))
    mocks.emitEvent.mockReturnValueOnce(new Promise(() => {}))

    await logResearchRun(createRow(), { outcome: 'canceled' })

    expect(waitUntil).toHaveBeenCalledOnce()
    vi.unstubAllGlobals()
  })

  it('waits for the event outside of a request', async () => {
    let isShipped = false

    mocks.emitEvent.mockImplementationOnce(async () => {
      await Promise.resolve()
      isShipped = true
    })

    await logResearchRun(createRow(), { outcome: 'canceled' })

    expect(isShipped).toBe(true)
  })
})
