import { mountSuspended } from '@nuxt/test-utils/runtime'
import { enableAutoUnmount } from '@vue/test-utils'
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import CountdownMenuButton from '../../../../app/components/ui/CountdownMenuButton.vue'

enableAutoUnmount(afterEach)

const props = { text: 'Delete version 2', actionText: 'Deleting version 2' }

describe('ui/CountdownMenuButton', () => {
  beforeEach(() => {
    vi.useFakeTimers()
  })

  afterEach(() => {
    vi.useRealTimers()
  })

  it('confirms after five seconds and announces the action', async () => {
    const wrapper = await mountSuspended(CountdownMenuButton, { props })
    const button = wrapper.get('button')

    await button.trigger('click')

    expect(button.text()).toContain('Cancel')
    expect(button.attributes('aria-label')).toContain('Deleting version 2 in 5')
    expect(wrapper.emitted('start')).toHaveLength(1)
    expect(wrapper.emitted('announce')?.[0]?.[0])
      .toContain('Deleting version 2 in 5 seconds')

    await vi.advanceTimersByTimeAsync(5000)

    expect(wrapper.emitted('confirm')).toHaveLength(1)
    expect(button.text()).toBe('Delete version 2')
  })

  it.each(['click', 'keydown.esc'])('cancels on %s', async (trigger) => {
    const wrapper = await mountSuspended(CountdownMenuButton, { props })
    const button = wrapper.get('button')

    await button.trigger('click')
    await button.trigger(trigger)
    await vi.advanceTimersByTimeAsync(6000)

    expect(wrapper.emitted('confirm')).toBeUndefined()
    expect(button.attributes('data-countdown-state')).toBe('idle')
  })

  it('stops the countdown when it goes away', async () => {
    const wrapper = await mountSuspended(CountdownMenuButton, { props })

    await wrapper.get('button').trigger('click')
    wrapper.unmount()
    await vi.advanceTimersByTimeAsync(6000)

    expect(wrapper.emitted('confirm')).toBeUndefined()
  })
})
