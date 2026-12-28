import { mockNuxtImport } from '@nuxt/test-utils/runtime'
import { beforeEach, describe, expect, it } from 'vitest'
import { shallowRef } from 'vue'

const features = shallowRef<{ spaces: unknown[] } | null>(null)

mockNuxtImport('useFeatures', () => () => ({ features }))

function spaceOf(offFeatures: string[] = [], blockedFeatures: string[] = []) {
  return { id: '7', name: 'Acme', offFeatures, blockedFeatures }
}

describe('useMemorySpace', () => {
  beforeEach(() => {
    features.value = { spaces: [spaceOf()] }
    useSpaceId().value = null
  })

  it('is the personal memory outside of an organization', () => {
    const space = useMemorySpace()

    expect(space.organization.value).toBeNull()
    expect(space.isOff.value).toBe(false)
    expect(space.offText.value).toBeNull()
    expect(space.keyText.value).toBe('your own API key')
    expect(space.exportUrl.value).toBe('/api/v1/memory/export')
  })

  it('names the organization in the address of an export', () => {
    useSpaceId().value = '7'

    const space = useMemorySpace()

    expect(space.organization.value?.name).toBe('Acme')
    expect(space.keyText.value).toBe('the API keys of this space')
    expect(space.exportUrl.value).toBe('/api/v1/memory/export?space=7')
  })

  it('says who turned memory off', () => {
    useSpaceId().value = '7'
    features.value = { spaces: [spaceOf(['memory'])] }

    const space = useMemorySpace()

    expect(space.isOff.value).toBe(true)
    expect(space.offText.value).toContain('Acme turned off memory')

    features.value = { spaces: [spaceOf(['memory'], ['memory'])] }
    expect(space.offText.value).toContain('Acme cannot use memory')
  })
})
