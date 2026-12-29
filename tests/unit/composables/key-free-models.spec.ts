import type { ClientFeaturesPayload } from '#shared/types/features.d'
import { mockNuxtImport } from '@nuxt/test-utils/runtime'
import { afterEach, beforeEach, describe, expect, it } from 'vitest'
import { ref } from 'vue'
import { useFeatures } from '../../../app/composables/features'
import { useKeyFreeModels } from '../../../app/composables/key-free-models'

const owner = ref<string>('person')
const pageSpace = ref<object | null>(null)

mockNuxtImport('useKeyPlace', () => () => ({ owner: owner.value }))
mockNuxtImport('usePageSpace', () => () => pageSpace)

const SPACE = {
  allowsFreeModels: true,
  allowedModels: null,
  hiddenProviders: [],
  highestPrice: null,
  offFeatures: [],
}

function listKeys(): string[] {
  return useKeyFreeModels('anthropic').value.map(({ key }) => key)
}

describe('useKeyFreeModels', () => {
  beforeEach(() => {
    owner.value = 'person'
    pageSpace.value = null
    useFeatures().features.value = {
      freeModels: { chat: ['claude-haiku-5-5', 'claude-sonnet-5-6'] },
    } as unknown as ClientFeaturesPayload
  })

  afterEach(() => {
    useFeatures().features.value = null
  })

  it('shows the personal space to a person, whatever is open', () => {
    pageSpace.value = { ...SPACE, allowsFreeModels: false }

    expect(listKeys()).toEqual(['claude-haiku-5-5', 'claude-sonnet-5-6'])
  })

  it('follows the settings of the organization on its page', () => {
    owner.value = 'organization'
    expect(listKeys()).toEqual([])

    pageSpace.value = { ...SPACE, allowsFreeModels: false }
    expect(listKeys()).toEqual([])

    pageSpace.value = { ...SPACE, allowedModels: ['claude-sonnet-5-6'] }
    expect(listKeys()).toEqual(['claude-sonnet-5-6'])
  })

  it('has nothing for the keys of the site', () => {
    owner.value = 'site'

    expect(listKeys()).toEqual([])
  })
})
