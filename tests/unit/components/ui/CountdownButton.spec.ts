import { mountSuspended } from '@nuxt/test-utils/runtime'
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import UiCountdownButton from '../../../../app/components/ui/CountdownButton.vue'

async function mountButton(props: Record<string, unknown> = {}) {
  return mountSuspended(UiCountdownButton, {
    props: {
      text: 'Delete',
      actionText: 'Deleting your key',
      ...props,
    },
    attrs: { 'data-testid': 'countdown' },
  })
}

describe('ui/CountdownButton', () => {
  beforeEach(() => {
    vi.useFakeTimers()
  })

  afterEach(() => {
    vi.useRealTimers()
  })

  it('confirms only after the full countdown', async () => {
    const wrapper = await mountButton()
    const button = wrapper.get('button')

    await button.trigger('click')

    expect(wrapper.emitted('start')).toHaveLength(1)
    expect(button.attributes('data-countdown-state')).toBe('counting')
    expect(button.text()).toContain('Cancel')
    expect(button.text()).toContain('5')

    await vi.advanceTimersByTimeAsync(4000)

    expect(wrapper.emitted('confirm')).toBeUndefined()
    expect(button.text()).toContain('1')

    await vi.advanceTimersByTimeAsync(1000)

    expect(wrapper.emitted('confirm')).toHaveLength(1)
    expect(button.attributes('data-countdown-state')).toBe('idle')
    expect(button.text()).toContain('Delete')
  })

  it('cancels when the same button is pressed again', async () => {
    const wrapper = await mountButton()
    const button = wrapper.get('button')

    await button.trigger('click')
    await vi.advanceTimersByTimeAsync(2000)
    await button.trigger('click')
    await vi.advanceTimersByTimeAsync(10000)

    expect(wrapper.emitted('cancel')).toHaveLength(1)
    expect(wrapper.emitted('confirm')).toBeUndefined()
    expect(button.attributes('data-countdown-state')).toBe('idle')
  })

  it('cancels on Escape and ignores Escape when idle', async () => {
    const wrapper = await mountButton()
    const button = wrapper.get('button')

    await button.trigger('keydown', { key: 'Escape' })

    expect(wrapper.emitted('cancel')).toBeUndefined()

    await button.trigger('click')
    await button.trigger('keydown', { key: 'Escape' })
    await vi.advanceTimersByTimeAsync(10000)

    expect(wrapper.emitted('cancel')).toHaveLength(1)
    expect(wrapper.emitted('confirm')).toBeUndefined()
  })

  it('announces the action and labels the active button', async () => {
    const wrapper = await mountButton({ seconds: 3 })
    const button = wrapper.get('button')

    await button.trigger('click')

    expect(button.attributes('aria-label'))
      .toBe('Deleting your key in 3. Press again to cancel.')
    expect(wrapper.get('[role="status"]').text())
      .toContain('Deleting your key in 3 seconds')
  })

  it('does nothing while disabled', async () => {
    const wrapper = await mountButton({ disabled: true })

    await wrapper.get('[data-testid="countdown"]').trigger('click')
    await vi.advanceTimersByTimeAsync(10000)

    expect(wrapper.emitted('start')).toBeUndefined()
    expect(wrapper.emitted('confirm')).toBeUndefined()
  })

  it('stops the countdown when it becomes disabled', async () => {
    const wrapper = await mountButton()

    await wrapper.get('button').trigger('click')
    await wrapper.setProps({ disabled: true })
    await vi.advanceTimersByTimeAsync(10000)

    expect(wrapper.emitted('confirm')).toBeUndefined()
  })

  it('keeps the label case as written', async () => {
    const wrapper = await mountButton({ text: 'Delete photo' })

    expect(wrapper.find('.capitalize').exists()).toBe(false)
  })

  it('passes test ids through to the button', async () => {
    const wrapper = await mountButton()

    expect(wrapper.find('[data-testid="countdown"]').exists()).toBe(true)
  })
})
