import { describe, expect, it } from 'vitest'
import { mountSuspended } from '@nuxt/test-utils/runtime'
import HomeFeatures from '../../../../app/components/content/HomeFeatures.vue'
import FeatureGrid from '../../../../app/components/landing/FeatureGrid.vue'

const homeData = {
  steps: [{ icon: 'lucide:key', title: 'Step', body: 'Step body' }],
  features: [{ icon: 'lucide:globe', title: 'Feature', body: 'Feature body' }],
  benefits: [{ icon: 'lucide:shuffle', title: 'Benefit', body: 'Benefit body' }],
}

describe('HomeFeatures.vue', () => {
  it.each([
    ['steps', 'steps'],
    ['features', 'rows'],
    ['benefits', 'cards'],
  ] as const)(
    'shows the %s set in the %s phone layout',
    async (set, layout) => {
      const wrapper = await mountSuspended(HomeFeatures, {
        props: { set },
        global: { provide: { 'home:data': homeData } },
      })
      const grid = wrapper.findComponent(FeatureGrid)

      expect(grid.props('layout')).toBe(layout)
      expect(grid.props('features')).toEqual(homeData[set])
    },
  )
})
