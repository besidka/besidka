import { beforeEach, describe, expect, it, vi } from 'vitest'

const evaluate = vi.hoisted(() => {
  return {
    loadFeatureRules: vi.fn(),
    loadUserFeatureState: vi.fn(),
    evaluateFeature: vi.fn(),
    isFeatureActive: vi.fn(),
    getFeatureEvaluationConfig: vi.fn(() => ({})),
  }
})

vi.mock('~~/server/utils/features/evaluate', () => evaluate)

vi.mock('~~/server/utils/custom-db-types', async () => {
  const { skillPublicIdMockFactory } = await import(
    '../../../../setup/helpers/skills-public-id-mock'
  )

  return await skillPublicIdMockFactory()
})

const { loadUnavailableBesidkaTools } = await import(
  '~~/server/utils/besidka-tools/feature-gate'
)
const { listBesidkaTools } = await import(
  '~~/server/utils/besidka-tools/registry'
)

const db = {} as never
const kv = { get: vi.fn(), put: vi.fn(), delete: vi.fn() } as never

function gatedToolNames(): string[] {
  return listBesidkaTools()
    .filter(tool => tool.feature !== undefined)
    .map(tool => tool.name)
}

describe('loadUnavailableBesidkaTools', () => {
  beforeEach(() => {
    vi.clearAllMocks()
    evaluate.loadFeatureRules.mockResolvedValue({})
    evaluate.loadUserFeatureState.mockResolvedValue({})
    evaluate.evaluateFeature.mockResolvedValue({})
  })

  it('gates send_feedback on the feedback flag', () => {
    const tool = listBesidkaTools().find((entry) => {
      return entry.name === 'send_feedback'
    })

    expect(tool?.feature).toBe('feedback')
  })

  it('hides nothing while every feature is on', async () => {
    evaluate.isFeatureActive.mockReturnValue(true)

    const unavailable = await loadUnavailableBesidkaTools(1, db, { kv })

    expect(unavailable.size).toBe(0)
    expect(evaluate.loadUserFeatureState).toHaveBeenCalledTimes(1)
  })

  it('hides the tools of a feature that is off', async () => {
    evaluate.isFeatureActive.mockReturnValue(false)

    const unavailable = await loadUnavailableBesidkaTools(1, db, { kv })

    expect([...unavailable].sort()).toEqual(gatedToolNames().sort())
    expect(unavailable.has('send_feedback')).toBe(true)
  })

  it('hides every gated tool when the flags cannot be read', async () => {
    const logger = { set: vi.fn() }

    evaluate.loadFeatureRules.mockRejectedValue(new Error('KV down'))

    const unavailable = await loadUnavailableBesidkaTools(1, db, {
      kv,
      logger,
    })

    expect([...unavailable].sort()).toEqual(gatedToolNames().sort())
    expect(logger.set).toHaveBeenCalledWith({
      attributes: {
        besidkaTools: { featureGate: 'failed', error: 'KV down' },
      },
    })
  })
})
