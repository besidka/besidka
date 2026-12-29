import { mountSuspended } from '@nuxt/test-utils/runtime'
import { describe, expect, it } from 'vitest'
import FreeModels
  from '../../../../../app/components/Profile/Keys/FreeModels.vue'

const MODELS = [
  { key: 'a', name: 'Model A', isUsedUp: false, endsOn: '2099-01-31' },
  { key: 'b', name: 'Model B', isUsedUp: true, endsOn: null },
]

describe('Profile/Keys/FreeModels', () => {
  it('lists what works without a key and until when', async () => {
    const wrapper = await mountSuspended(FreeModels, {
      props: { models: MODELS, status: 'missing' },
    })

    expect(wrapper.text()).toContain('Free without a key')
    expect(wrapper.findAll('[data-testid="key-free-model"]')
      .map(row => row.text())).toEqual([
      'Model AUntil January 31, 2099', 'Model BUsed up today',
    ])
  })

  it('says that the limit of today is reached for all of them', async () => {
    const wrapper = await mountSuspended(FreeModels, {
      props: { models: [MODELS[1]!], status: 'missing' },
    })

    expect(wrapper.get('[data-testid="key-free-models-note"]').text())
      .toBe('The free use of today is over. A key works right away.')
  })

  it('says that a saved key pays now', async () => {
    const wrapper = await mountSuspended(FreeModels, {
      props: { models: MODELS, status: 'saved' },
    })

    expect(wrapper.text()).toContain('Your key pays now')
    expect(wrapper.get('[data-testid="key-free-models-note"]').text())
      .toBe('Without a key here, Besidka pays for Model A and Model B.')
    expect(wrapper.find('[data-testid="key-free-model"]').exists()).toBe(false)
  })

  it.each([
    [MODELS, 'unknown' as const],
    [[], 'missing' as const],
  ])('shows nothing without an answer', async (models, status) => {
    const wrapper = await mountSuspended(FreeModels, {
      props: { models, status },
    })

    expect(wrapper.find('[data-testid="key-free-models"]').exists())
      .toBe(false)
  })
})
