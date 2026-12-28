import { beforeEach, describe, expect, it, vi } from 'vitest'
import { personalKeyScope } from '~~/server/utils/keys/resolver'
import {
  resolveNativeResearchModel,
  resolveResearchModel,
} from '~~/server/utils/research/custom/model'

const mocks = vi.hoisted(() => ({
  loadScopeOffTools: vi.fn(),
  instantiateMemoryModel: vi.fn(),
  useQwenResponses: vi.fn(),
}))

vi.mock('~~/server/utils/organizations/policy', async (importOriginal) => {
  return {
    ...await importOriginal<
      typeof import('~~/server/utils/organizations/policy')
    >(),
    loadScopeOffTools: mocks.loadScopeOffTools,
  }
})
vi.mock('~~/server/utils/memory/resolve-model', () => ({
  instantiateMemoryModel: mocks.instantiateMemoryModel,
}))
vi.mock('~~/server/utils/providers/qwen', () => ({
  useQwenResponses: mocks.useQwenResponses,
}))

const scope = personalKeyScope(1)

describe('the level of a research run', () => {
  beforeEach(() => {
    mocks.instantiateMemoryModel.mockReset()
    mocks.instantiateMemoryModel.mockResolvedValue({})
    mocks.useQwenResponses.mockReset()
    mocks.useQwenResponses.mockResolvedValue({})
  })

  it.each([
    ['High while it is on', 'high', [], 'high', 'high'],
    ['Medium after High was turned off',
      'high', ['high-reasoning'], 'medium', 'medium'],
    ['the lowest one without a level',
      undefined, ['high-reasoning'], undefined, 'off'],
  ] as const)('is %s', async (
    _name, reasoning, off, requested, reasoningLevel,
  ) => {
    mocks.loadScopeOffTools.mockResolvedValue(new Set(off))

    const model = await resolveResearchModel(
      { providerId: 'anthropic', gatewayId: null, modelId: 'claude-haiku-5-5' },
      scope,
      undefined,
      { reasoning },
    )

    expect(model.reasoningLevel).toBe(reasoningLevel)
    expect(mocks.instantiateMemoryModel).toHaveBeenCalledWith(
      expect.anything(), scope, undefined, { reasoning: requested },
    )
  })

  it('follows the switch in the search of Qwen too', async () => {
    mocks.loadScopeOffTools.mockResolvedValue(new Set(['high-reasoning']))

    await resolveNativeResearchModel(
      { providerId: 'qwen', gatewayId: null, modelId: 'qwen3.8-max' },
      scope,
      'high',
    )

    expect(mocks.useQwenResponses)
      .toHaveBeenCalledWith(scope, 'qwen3.8-max', 'medium')
  })
})
