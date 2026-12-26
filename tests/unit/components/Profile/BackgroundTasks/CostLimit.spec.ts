import { mockNuxtImport, mountSuspended } from '@nuxt/test-utils/runtime'
import { enableAutoUnmount, flushPromises } from '@vue/test-utils'
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import { shallowRef } from 'vue'
import CostLimit from '../../../../../app/components/Profile/BackgroundTasks/CostLimit.vue'

const mocks = vi.hoisted(() => ({
  save: vi.fn(),
  error: vi.fn(),
}))

const backgroundTasks = shallowRef({ costLimitUsd: 2 })
const isSettingsLoaded = shallowRef<boolean>(true)

mockNuxtImport('useErrorMessage', () => mocks.error)
mockNuxtImport('useUserSetting', () => {
  return () => ({
    backgroundTasks,
    isSettingsLoaded,
    setBackgroundCostLimit: mocks.save,
    settingsError: shallowRef('Offline'),
  })
})

enableAutoUnmount(afterEach)

describe('Profile/BackgroundTasks/CostLimit', () => {
  beforeEach(() => {
    mocks.save.mockReset().mockResolvedValue(true)
    mocks.error.mockReset()
    isSettingsLoaded.value = true
  })

  function options(wrapper: Awaited<ReturnType<typeof mountSuspended>>) {
    return wrapper.findAll('input[type="radio"]')
      .map(input => input.element as HTMLInputElement)
  }

  it('shows the limits with the saved one chosen', async () => {
    const wrapper = await mountSuspended(CostLimit)
    const inputs = options(wrapper)

    expect(inputs.map(input => input.getAttribute('aria-label')))
      .toEqual(['$0.50', '$1', '$2', '$5', '$10'])
    expect(inputs.find(input => input.checked)?.value).toBe('2')
  })

  it('saves another limit and tells about a failure', async () => {
    const wrapper = await mountSuspended(CostLimit)

    await wrapper.get('[data-testid="labs-background-cost-limit-5"]')
      .trigger('change')
    await flushPromises()

    expect(mocks.save).toHaveBeenCalledWith(5)
    expect(mocks.error).not.toHaveBeenCalled()

    mocks.save.mockResolvedValue(false)
    await wrapper.get('[data-testid="labs-background-cost-limit-1"]')
      .trigger('change')
    await flushPromises()

    expect(mocks.error).toHaveBeenCalledWith('Offline')
  })

  it('waits for the settings', async () => {
    isSettingsLoaded.value = false

    const wrapper = await mountSuspended(CostLimit)

    expect(options(wrapper).every(input => input.disabled)).toBe(true)
  })
})
