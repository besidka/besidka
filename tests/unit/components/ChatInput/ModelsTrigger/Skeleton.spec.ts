import { mountSuspended } from '@nuxt/test-utils/runtime'
import { enableAutoUnmount } from '@vue/test-utils'
import { afterEach, describe, expect, it } from 'vitest'
import Skeleton
  from '../../../../../app/components/ChatInput/ModelsTrigger/Skeleton.vue'

enableAutoUnmount(afterEach)

describe('ChatInput/ModelsTrigger/Skeleton', () => {
  it('announces loading once and hides the shapes from assistive tech',
    async () => {
      const wrapper = await mountSuspended(Skeleton)
      const root = wrapper.get('[data-testid="models-picker-skeleton"]')

      expect(root.attributes('aria-busy')).toBe('true')
      expect(root.get('.sr-only').text()).toBe('Loading models…')
      expect(root.findAll(':scope > [aria-hidden="true"]')).toHaveLength(3)
    })

  it('matches the popover frame with a vertical provider rail', async () => {
    const wrapper = await mountSuspended(Skeleton)
    const root = wrapper.get('[data-testid="models-picker-skeleton"]')

    expect(root.classes()).toContain('h-[var(--models-popover-height,60dvh)]')
    expect(root.classes()).toContain('bubble-without-background')
    expect(root.find('.border-r').exists()).toBe(true)
  })

  it('fills the sheet with a horizontal provider row', async () => {
    const wrapper = await mountSuspended(Skeleton, {
      props: { layout: 'sheet' },
    })
    const root = wrapper.get('[data-testid="models-picker-skeleton"]')

    expect(root.classes()).toContain('flex-1')
    expect(root.classes()).not.toContain('h-[var(--models-popover-height,60dvh)]')
    expect(root.find('.border-r').exists()).toBe(false)
    expect(root.find('[class*="h-(--field-sm)"].w-14').exists()).toBe(true)
  })
})
