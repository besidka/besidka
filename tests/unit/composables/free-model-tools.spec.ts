import type { ClientFeaturesPayload } from '#shared/types/features.d'
import type { GatewayModel } from '#shared/types/gateways.d'
import type { OrganizationFeatureGroupKey } from '#shared/utils/organization-features'
import { mockNuxtImport } from '@nuxt/test-utils/runtime'
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import { computed, shallowRef } from 'vue'
import { useFeatures } from '#imports'
import { toAllowedModelKey } from '#shared/utils/allowed-models'
import { useFreeModelTools } from '../../../app/composables/free-model-tools'

const MODEL = 'claude-haiku-5-5'
const GATEWAY_MODEL = 'anthropic/claude-haiku-5.5'

type Selection
  = | { source: 'direct', modelId: string }
    | { source: 'gateway', gatewayId: string, modelId: string }

const state = vi.hoisted(() => ({ keys: [] as string[] }))
const inactiveFlags = shallowRef<string[]>([])
const selection = shallowRef<Selection>({ source: 'direct', modelId: MODEL })
const gatewayModel = shallowRef<GatewayModel | null>(null)

mockNuxtImport('useFeature', () => (flag: string) => {
  return computed(() => ({ active: !inactiveFlags.value.includes(flag) }))
})
mockNuxtImport('useSelectedModelInfo', () => () => ({
  selection,
  gatewayModel,
}))
mockNuxtImport('useUserKeys', () => () => ({
  hasKeyForProvider: (id: string) => state.keys.includes(id),
}))

function setOffTools(offTools: OrganizationFeatureGroupKey[]) {
  const gatewayKey = toAllowedModelKey({
    gatewayId: 'openrouter', modelId: GATEWAY_MODEL,
  })

  useFeatures().features.value = {
    freeModels: { chat: [MODEL, gatewayKey] },
    freeModelOffTools: { [MODEL]: offTools, [gatewayKey]: ['skills'] },
    spaces: [],
  } as unknown as ClientFeaturesPayload
}

describe('useFreeModelTools', () => {
  beforeEach(() => {
    state.keys = []
    inactiveFlags.value = []
    selection.value = { source: 'direct', modelId: MODEL }
    gatewayModel.value = null
    setOffTools(['connectors', 'web-search', 'high-reasoning', 'research'])
  })

  afterEach(() => {
    useFeatures().features.value = null
  })

  it('follows the offer of the picked model', () => {
    const tools = useFreeModelTools()

    expect(tools.isOffWithFreeModel('connectors')).toBe(true)
    expect(tools.isOffWithFreeModel('skills')).toBe(false)
    expect([...tools.offTools.value]).toEqual(['high-reasoning'])
    expect(tools.missingToolLabels.value).toEqual([
      'connectors', 'its built-in web search', 'high reasoning',
      'deep research',
    ])

    selection.value = {
      source: 'gateway', gatewayId: 'openrouter', modelId: GATEWAY_MODEL,
    }

    expect(tools.isOffWithFreeModel('connectors')).toBe(false)
    expect(tools.missingToolLabels.value).toEqual(['skills'])
  })

  it.each([
    ['has an own key', () => {
      state.keys = ['anthropic']
    }],
    ['picks a model that is not free', () => {
      selection.value = { source: 'direct', modelId: 'claude-sonnet-5-6' }
    }],
  ])('changes nothing when the person %s', (_name, prepare) => {
    prepare()

    const tools = useFreeModelTools()

    expect(tools.isOffWithFreeModel('connectors')).toBe(false)
    expect([...tools.offTools.value]).toEqual([])
    expect(tools.missingToolLabels.value).toEqual([])
  })

  it('names nothing that the person would not have anyway', () => {
    inactiveFlags.value = ['connectors', 'research', 'research.custom']
    setOffTools(['connectors', 'image-generation', 'skills'])

    expect(useFreeModelTools().missingToolLabels.value).toEqual(['skills'])
  })
})
