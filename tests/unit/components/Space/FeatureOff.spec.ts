import { mockNuxtImport, mountSuspended } from '@nuxt/test-utils/runtime'
import { describe, expect, it } from 'vitest'
import { shallowRef } from 'vue'
import FeatureOff from '../../../../app/components/Space/FeatureOff.vue'

const space = shallowRef<{ name: string } | null>(null)

mockNuxtImport('useSpacePolicy', () => () => ({ space }))

describe('Space/FeatureOff', () => {
  it('names the organization and what it turned off', async () => {
    space.value = { name: 'Acme' }

    const wrapper = await mountSuspended(FeatureOff, {
      props: { group: 'artifacts' },
    })

    expect(wrapper.text()).toContain('Acme turned off artifacts')
    expect(wrapper.attributes('role')).toBe('status')
  })

  it('shows nothing in the personal space', async () => {
    space.value = null

    const wrapper = await mountSuspended(FeatureOff, {
      props: { group: 'artifacts' },
    })

    expect(wrapper.find('[data-testid="space-feature-off"]').exists())
      .toBe(false)
  })
})
