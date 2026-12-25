import { mockNuxtImport, mountSuspended } from '@nuxt/test-utils/runtime'
import { enableAutoUnmount, flushPromises } from '@vue/test-utils'
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import StepUpModal from '../../../../app/components/Admin/StepUpModal.vue'

const mocks = vi.hoisted(() => ({
  verifyTotp: vi.fn(),
  signOut: vi.fn(),
  resolveAdminStepUp: vi.fn(),
  useErrorMessage: vi.fn(),
}))

mockNuxtImport('useAuth', () => () => ({
  errorCodes: { INVALID_CODE: { code: 'INVALID_CODE' } },
  client: { twoFactor: { verifyTotp: mocks.verifyTotp } },
  signOut: mocks.signOut,
}))
mockNuxtImport('resolveAdminStepUp', () => mocks.resolveAdminStepUp)
mockNuxtImport('useErrorMessage', () => mocks.useErrorMessage)

enableAutoUnmount(afterEach)

async function mountModal() {
  return await mountSuspended(StepUpModal, { attachTo: document.body })
}

describe('Admin step-up modal', () => {
  beforeEach(() => {
    vi.clearAllMocks()
    mocks.verifyTotp.mockResolvedValue({ data: {}, error: null })
  })

  it('sends a complete code at once and confirms', async () => {
    const wrapper = await mountModal()

    expect(wrapper.text()).toContain('asked again for 10 minutes')
    await wrapper.get('input').setValue('123456')
    await flushPromises()

    expect(mocks.verifyTotp).toHaveBeenCalledExactlyOnceWith({
      code: '123456',
    })
    expect(mocks.resolveAdminStepUp).toHaveBeenCalledExactlyOnceWith(true)
  })

  it('stays open and clears the field after a wrong code', async () => {
    mocks.verifyTotp.mockResolvedValue({
      data: null,
      error: { code: 'INVALID_CODE', message: 'Invalid code' },
    })

    const wrapper = await mountModal()

    await wrapper.get('input').setValue('111111')
    await flushPromises()

    expect(mocks.useErrorMessage).toHaveBeenCalledWith(
      'Wrong code',
      'Check your authenticator app and try again.',
    )
    expect(wrapper.get('input').element.value).toBe('')
    expect(mocks.resolveAdminStepUp).not.toHaveBeenCalled()
  })

  it('offers a new sign-in when the session has no guesses left', async () => {
    mocks.verifyTotp.mockResolvedValue({
      data: null,
      error: { code: 'ADMIN_STEP_UP_ATTEMPTS_EXHAUSTED' },
    })

    const wrapper = await mountModal()

    await wrapper.get('input').setValue('111111')
    await flushPromises()

    expect(wrapper.find('input').exists()).toBe(false)
    expect(wrapper.text()).toContain('too many wrong codes')
    await wrapper.get('[data-testid="admin-step-up-sign-in-again"]')
      .trigger('click')
    expect(mocks.signOut).toHaveBeenCalledWith({ redirectTo: '/signin' })
  })

  it('cancels without sending anything', async () => {
    const wrapper = await mountModal()

    await wrapper.get('[data-testid="admin-step-up-cancel"]').trigger('click')

    expect(mocks.verifyTotp).not.toHaveBeenCalled()
    expect(mocks.resolveAdminStepUp).toHaveBeenCalledWith(false)
  })
})
