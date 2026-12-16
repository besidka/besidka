import { mockNuxtImport, mountSuspended } from '@nuxt/test-utils/runtime'
import { enableAutoUnmount, flushPromises } from '@vue/test-utils'
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import { ref } from 'vue'
import RunCodePermission from '../../../../../app/components/Profile/CodeExecution/RunCodePermission.vue'

import {
  RUN_CODE_REQUEST_MODE_DESCRIPTIONS,
  RUN_CODE_REQUEST_TITLE,
} from '../../../../../shared/utils/run-code-request'

const mocks = vi.hoisted(() => ({
  fetch: vi.fn(),
  error: vi.fn(),
}))

const data = ref<{ mode: 'blocked' | 'ask' | 'allow' } | null>(null)

mockNuxtImport('$fetch', () => mocks.fetch)
mockNuxtImport('useErrorMessage', () => mocks.error)
mockNuxtImport('useLazyFetch', () => {
  return () => ({ data })
})

type Wrapper = Awaited<ReturnType<typeof mountSuspended>>

function checkedMode(wrapper: Wrapper) {
  return wrapper.get('[role="radio"][aria-checked="true"]')
    .attributes('data-mode')
}

enableAutoUnmount(afterEach)

describe('Profile/CodeExecution/RunCodePermission', () => {
  beforeEach(() => {
    mocks.fetch.mockReset()
    mocks.error.mockReset()
    data.value = { mode: 'ask' }
  })

  it('renders nothing until the mode is loaded', async () => {
    data.value = null

    const wrapper = await mountSuspended(RunCodePermission)

    expect(wrapper.find('[data-testid="labs-run-code-permission"]').exists())
      .toBe(false)
  })

  it('shows the stored mode with its description', async () => {
    const wrapper = await mountSuspended(RunCodePermission)

    expect(wrapper.text()).toContain(RUN_CODE_REQUEST_TITLE)

    expect(checkedMode(wrapper)).toBe('ask')
    expect(wrapper.get(
      '[data-testid="labs-run-code-permission-description"]',
    ).text()).toBe(RUN_CODE_REQUEST_MODE_DESCRIPTIONS.ask)
  })

  it('lays out like the memory permissions: text left, control right',
    async () => {
      const wrapper = await mountSuspended(RunCodePermission)
      const root = wrapper.get('[data-testid="labs-run-code-permission"]')

      expect(root.classes()).toEqual(expect.arrayContaining([
        'flex',
        'items-start',
        'justify-between',
        'gap-3',
      ]))
      expect(root.element.children[0]?.classList.contains('min-w-0'))
        .toBe(true)
    })

  it('names the modes like every tool permission', async () => {
    const wrapper = await mountSuspended(RunCodePermission)
    const labels = wrapper.findAll('[role="radio"]').map((option) => {
      return [option.attributes('data-mode'), option.attributes('aria-label')]
    })

    expect(Object.fromEntries(labels)).toEqual({
      blocked: 'Blocked',
      ask: 'Needs approval',
      allow: 'Always allow',
    })
  })

  it('saves a new mode and shows what the server stored', async () => {
    mocks.fetch.mockResolvedValue({ mode: 'allow' })

    const wrapper = await mountSuspended(RunCodePermission)

    await wrapper.get('[data-testid="tool-permission-option-allow"]')
      .trigger('click')
    await flushPromises()

    expect(mocks.fetch).toHaveBeenCalledWith(
      '/api/v1/code-execution/run-code-permission',
      { method: 'PUT', body: { mode: 'allow' } },
    )
    expect(checkedMode(wrapper)).toBe('allow')
  })

  it('keeps the stored mode and reports a failed save', async () => {
    mocks.fetch.mockRejectedValue(new Error('Too many permission changes'))

    const wrapper = await mountSuspended(RunCodePermission)

    await wrapper.get('[data-testid="tool-permission-option-blocked"]')
      .trigger('click')
    await flushPromises()

    expect(mocks.error).toHaveBeenCalled()
    expect(checkedMode(wrapper)).toBe('ask')
  })
})
