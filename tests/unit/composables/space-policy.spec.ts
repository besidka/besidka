import type { ClientFeaturesPayload, ClientSpace } from '#shared/types/features.d'
import type { RouteLocationNormalizedLoaded } from 'vue-router'
import { useFeatures, useRouter } from '#imports'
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
    expect(policy.isFeatureGroupOff('voice')).toBe(false)
    expect(policy.isModelAllowed({ modelId: 'claude-haiku-5-5' })).toBe(true)
    expect(policy.isModelAllowed({ modelId: 'claude-opus-5-6' })).toBe(false)
    expect(policy.offNotice.value)
      .toBe('Acme turned off connectors, Google, and skills.')
  })

  it('keeps its own choices apart from what the site blocked', () => {
    function readNotice(blockedFeatures: ClientSpace['blockedFeatures']) {
      useFeatures().features.value = {
        spaces: [{ ...space, blockedFeatures }],
      } as unknown as ClientFeaturesPayload

      return useSpacePolicy().offNotice.value
    }

    expect(readNotice(['google', 'skills'])).toBe(
      'Acme turned off connectors. Acme cannot use Google and skills.',
    )
    expect(useSpacePolicy().isFeatureGroupBlocked('google')).toBe(true)
    expect(useSpacePolicy().isFeatureGroupBlocked('connectors')).toBe(false)
    expect(readNotice(['connectors', 'google', 'skills']))
      .toBe('Acme cannot use connectors, Google, and skills.')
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
    expect(policy.offNotice.value).toBeNull()
    expect(policy.isFeatureGroupOff('google')).toBe(false)
    expect(policy.isModelAllowed({ modelId: 'claude-opus-5-6' })).toBe(true)
  })
})
