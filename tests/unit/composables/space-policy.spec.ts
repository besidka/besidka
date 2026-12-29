import type { ClientFeaturesPayload, ClientSpace } from '#shared/types/features.d'
import type { RouteLocationNormalizedLoaded } from 'vue-router'
import { useFeatures, useGatewayCatalogCache, useRouter } from '#imports'
import { beforeEach, describe, expect, it } from 'vitest'
import { useSpaceId } from '../../../app/composables/space'
import { useSpacePolicy } from '../../../app/composables/space-policy'

const space: ClientSpace = {
  id: '3',
  name: 'Acme',
  slug: 'acme',
  logoUrl: null,
  role: 'member',
  activeFeatures: { connectors: false },
  offFeatures: ['connectors', 'google', 'skills'],
  blockedFeatures: [],
  allowedModels: ['claude-haiku-5-5'],
  hiddenProviders: ['vercel-gateway'],
  highestPrice: null,
}

function openPage(path: string): void {
  useRouter().currentRoute.value = { path } as RouteLocationNormalizedLoaded
}

describe('useSpacePolicy', () => {
  beforeEach(() => {
    openPage('/chats/new')
    useSpaceId().value = '3'
    useFeatures().features.value = {
      spaces: [space],
    } as unknown as ClientFeaturesPayload
  })

  it('says what the organization of the space turned off', () => {
    const policy = useSpacePolicy()

    expect(policy.isFeatureGroupOff('google')).toBe(true)
    expect(policy.isFeatureGroupOff('dictation')).toBe(false)
    expect(policy.isModelAllowed({ modelId: 'claude-haiku-5-5' })).toBe(true)
    expect(policy.isModelAllowed({ modelId: 'claude-opus-5-6' })).toBe(false)
    expect(policy.isProviderHidden('vercel')).toBe(true)
    expect(policy.isProviderHidden('anthropic')).toBe(false)
  })

  it('keeps its own choices apart from what the site blocked', () => {
    useFeatures().features.value = {
      spaces: [{ ...space, blockedFeatures: ['google', 'skills'] }],
    } as unknown as ClientFeaturesPayload

    expect(useSpacePolicy().isFeatureGroupBlocked('google')).toBe(true)
    expect(useSpacePolicy().isFeatureGroupBlocked('connectors')).toBe(false)
  })

  it('knows which gateways have a model that members can choose', () => {
    const allowGateways = (allowedModels: string[] | null) => {
      useFeatures().features.value = {
        spaces: [{ ...space, allowedModels }],
      } as unknown as ClientFeaturesPayload

      return (['vercel', 'openrouter', 'cloudflare'] as const)
        .filter(useSpacePolicy().isGatewayAllowed)
    }
    const listed = ['openrouter', 'vercel'].map((gatewayId) => {
      return JSON.stringify({ source: 'gateway', gatewayId, modelId: 'v/m' })
    })

    expect(allowGateways(null)).toEqual(['openrouter', 'cloudflare'])
    expect(allowGateways(listed)).toEqual(['openrouter'])
    expect(allowGateways(['claude-haiku-5-5'])).toEqual([])
  })

  it('looks up the price of a gateway model in the loaded list', () => {
    const gatewayId = 'openrouter' as const

    useFeatures().features.value = {
      spaces: [{ ...space, allowedModels: null, highestPrice: '$$' }],
    } as unknown as ClientFeaturesPayload

    const policy = useSpacePolicy()
    const isAllowed = (modelId: string) => {
      return policy.isModelAllowed({ gatewayId, modelId })
    }

    expect(policy.isModelAllowed({ modelId: 'claude-fable-5-2' })).toBe(false)
    expect(policy.isModelAllowed({ modelId: 'deepseek-flash' })).toBe(true)
    expect(isAllowed('vendor/pricey')).toBe(true)

    useGatewayCatalogCache().value = {
      openrouter: [
        { id: 'vendor/pricey', name: 'Pricey', pricing: { input: '0.00001' } },
        { id: 'vendor/cheap', name: 'Cheap', pricing: { input: '0.0000001' } },
        { id: 'vendor/unknown', name: 'Unknown' },
        {
          id: 'vendor/pricey:batch',
          name: 'Pricey (batch)',
          pricing: { input: '0.0000001' },
        },
      ],
    } as never

    expect(isAllowed('vendor/pricey')).toBe(false)
    expect(isAllowed('vendor/pricey:batch')).toBe(false)
    expect(isAllowed('vendor/cheap')).toBe(true)
    expect(isAllowed('vendor/unknown')).toBe(false)
    expect(isAllowed('vendor/gone')).toBe(false)
    useGatewayCatalogCache().value = {}
  })

  it('hides the models that do only what is off', () => {
    const gatewayId = 'openrouter' as const

    useFeatures().features.value = {
      spaces: [{
        ...space,
        offFeatures: ['image-generation', 'high-reasoning'],
        allowedModels: null,
      }],
    } as unknown as ClientFeaturesPayload

    const policy = useSpacePolicy()
    const isAllowed = (modelId: string) => {
      return policy.isModelAllowed({ gatewayId, modelId })
    }

    expect([...policy.offTools.value])
      .toEqual(['image-generation', 'high-reasoning'])
    expect(policy.isModelAllowed({ modelId: 'gpt-image-2' })).toBe(false)
    expect(policy.isModelAllowed({ modelId: 'claude-haiku-5-5' })).toBe(true)
    expect(isAllowed('vendor/painter')).toBe(true)

    useGatewayCatalogCache().value = {
      openrouter: [
        {
          id: 'vendor/painter', name: 'Painter', supportsImageGeneration: true,
        },
        { id: 'vendor/writer', name: 'Writer' },
        {
          id: 'vendor/thinker',
          name: 'Thinker',
          reasoning: { efforts: ['high', 'max'] },
        },
      ],
    } as never

    expect(isAllowed('vendor/thinker')).toBe(false)
    expect(isAllowed('vendor/painter')).toBe(false)
    expect(isAllowed('vendor/writer')).toBe(true)
    expect(isAllowed('vendor/gone')).toBe(false)
    useGatewayCatalogCache().value = {}
  })

  it.each([
    ['the personal space', null, '/chats/new'],
    ['the profile', '3', '/profile/connectors'],
    ['the pages of an organization', '3', '/organizations/acme/features'],
  ])('limits nothing in %s', (_name, spaceId, path) => {
    useSpaceId().value = spaceId
    openPage(path)

    const policy = useSpacePolicy()

    expect(policy.space.value).toBeNull()
    expect(policy.modelLimits.value).toBeNull()
    expect(policy.offTools.value.size).toBe(0)
    expect(policy.isFeatureGroupOff('google')).toBe(false)
    expect(policy.isModelAllowed({ modelId: 'claude-opus-5-6' })).toBe(true)
  })
})
