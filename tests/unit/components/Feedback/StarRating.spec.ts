import { mountSuspended } from '@nuxt/test-utils/runtime'
import { describe, expect, it } from 'vitest'
import StarRating from '../../../../app/components/Feedback/StarRating.vue'

describe('Feedback/StarRating', () => {
  it('labels every star and shows no rating at first', async () => {
    const wrapper = await mountSuspended(StarRating, {
      props: { modelValue: null },
    })

    expect(wrapper.get('[data-testid="feedback-rating-1"]')
      .attributes('aria-label')).toBe('1 star: Bad')
    expect(wrapper.get('[data-testid="feedback-rating-5"]')
      .attributes('aria-label')).toBe('5 stars: Great')
    expect(wrapper.get('[data-testid="feedback-rating-label"]').text())
      .toBe('No rating')
    expect(wrapper.find('[data-testid="feedback-rating-clear"]').exists())
      .toBe(false)
  })

  it('emits the picked star and offers Clear with a touch area', async () => {
    const wrapper = await mountSuspended(StarRating, {
      props: {
        'modelValue': null,
        'onUpdate:modelValue': (value: number | null) => {
          wrapper.setProps({ modelValue: value })
        },
      },
    })

    await wrapper.get('[data-testid="feedback-rating-4"]').setValue(true)

    expect(wrapper.emitted('update:modelValue')?.[0]).toEqual([4])
    expect(wrapper.get('[data-testid="feedback-rating-label"]').text())
      .toBe('4 of 5: Good')

    const clear = wrapper.get('[data-testid="feedback-rating-clear"]')

    expect(clear.classes()).toContain('hitslop')

    await clear.trigger('click')

    expect(wrapper.emitted('update:modelValue')?.at(-1)).toEqual([null])
  })

  it('links the error to the fieldset', async () => {
    const wrapper = await mountSuspended(StarRating, {
      props: {
        modelValue: null,
        error: 'Pick a rating or write a message.',
        errorId: 'rating-error',
      },
    })
    const fieldset = wrapper.get('fieldset')

    expect(fieldset.attributes('aria-invalid')).toBe('true')
    expect(fieldset.attributes('aria-describedby')).toBe('rating-error')
    expect(wrapper.get('#rating-error').text())
      .toBe('Pick a rating or write a message.')
  })
})
