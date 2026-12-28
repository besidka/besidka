import { mockNuxtImport, mountSuspended } from '@nuxt/test-utils/runtime'
import { describe, expect, it } from 'vitest'
import { shallowRef } from 'vue'
import FeatureOff from '../../../../app/components/Space/FeatureOff.vue'

const space = shallowRef<{ name: string } | null>(null)
const isBlocked = shallowRef<boolean>(false)

mockNuxtImport('useSpacePolicy', () => () => ({
  space,
  isFeatureGroupBlocked: () => isBlocked.value,
}))

describe('Space/FeatureOff', () => {
  it('names the organization and what it turned off', async () => {
    space.value = { name: 'Acme' }

    const wrapper = await mountSuspended(FeatureOff, {
      props: { group: 'artifacts' },
    })

    expect(wrapper.text()).toContain('Acme turned off artifacts')
    expect(wrapper.attributes('role')).toBe('status')
  })

  it('says when the site admin turned it off', async () => {
    space.value = { name: 'Acme' }
    isBlocked.value = true

    const wrapper = await mountSuspended(FeatureOff, {
      props: { group: 'dictation' },
    })

    expect(wrapper.text()).toContain('Acme cannot use dictation')
    expect(wrapper.text()).toContain('The site admin turned it off')
    expect(wrapper.text()).not.toContain('An owner or admin')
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
