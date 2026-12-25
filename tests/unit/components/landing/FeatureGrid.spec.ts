import { describe, expect, it } from 'vitest'
import { mountSuspended } from '@nuxt/test-utils/runtime'
import FeatureGrid from '../../../../app/components/landing/FeatureGrid.vue'

const features = [
  { icon: 'lucide:layers', title: 'Multiple AI models', body: 'Body one' },
  { icon: 'lucide:globe', title: 'Web search', body: 'Body two' },
  { icon: 'lucide:telescope', title: 'Deep research', body: 'Body three' },
]

describe('FeatureGrid.vue', () => {
  it.each([
    [undefined, ['sm:grid-cols-3']],
    [2, ['sm:grid-cols-2']],
    [3, ['sm:grid-cols-3']],
    [4, ['sm:grid-cols-2', 'lg:grid-cols-4']],
  ] as const)(
    'renders 1 column below sm and the wide grid at sm+ for columns=%s',
    async (columns, wideClasses) => {
      const wrapper = await mountSuspended(FeatureGrid, {
        props: { features, columns },
      })

      const gridColumns = wrapper.find('div.grid').classes()
        .filter((name) => {
          return name.includes('grid-cols-')
        })

      expect(gridColumns).toEqual(['grid-cols-1', ...wideClasses])
    },
  )

  it('renders one card per feature with title and body', async () => {
    const wrapper = await mountSuspended(FeatureGrid, {
      props: { features },
    })

    const titles = wrapper.findAll('h3').map((heading) => {
      return heading.text()
    })

    expect(titles).toEqual([
      'Multiple AI models',
      'Web search',
      'Deep research',
    ])
  })

  it.each(['cards', 'steps'] as const)(
    'shows every body without a tap in the %s layout',
    async (layout) => {
      const wrapper = await mountSuspended(FeatureGrid, {
        props: { features, layout },
      })

      expect(wrapper.find('details').exists()).toBe(false)
      expect(wrapper.findAll('p').map(body => body.text())).toEqual([
        'Body one',
        'Body two',
        'Body three',
      ])
    },
  )

  it('renders one phone-only disclosure per feature in the rows layout',
    async () => {
      const wrapper = await mountSuspended(FeatureGrid, {
        props: { features, layout: 'rows' },
      })

      const items = wrapper.findAll('[data-testid="feature-item"]')

      expect(items).toHaveLength(features.length)

      items.forEach((item, index) => {
        const disclosure = item.find('details')

        expect(disclosure.attributes('name')).toBe('features')
        expect(disclosure.classes()).toContain('sm:hidden')
        expect(disclosure.find('summary h3').text())
          .toBe(features[index]?.title)
      })
    })

  it('holds each body once, outside of the disclosure', async () => {
    const wrapper = await mountSuspended(FeatureGrid, {
      props: { features, layout: 'rows' },
    })

    expect(wrapper.findAll('details p')).toHaveLength(0)
    expect(wrapper.findAll('p').map(body => body.text())).toEqual([
      'Body one',
      'Body two',
      'Body three',
    ])
  })
})
