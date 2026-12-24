import { mockNuxtImport, mountSuspended } from '@nuxt/test-utils/runtime'
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import * as messagesComposable from '../../../../app/composables/messages'
import NewPasswordPage from '../../../../app/pages/(auth)/new-password.vue'
import { withRouteDefaults } from '../../../setup/helpers/mock-route'

type ResetResult = {
  data: { status: boolean } | null
  error: { code?: string, message?: string } | null
}

const PASSWORD = 'NewPassword123!'

const mocks = vi.hoisted(() => ({
  resetPassword: vi.fn(),
}))

mockNuxtImport('useAuth', () => {
  return () => ({ resetPassword: mocks.resetPassword })
})

mockNuxtImport('useRoute', () => {
  return () => withRouteDefaults({
    path: '/new-password',
    query: { token: 'reset-token' },
  })
})

async function submitNewPassword(result: ResetResult) {
  mocks.resetPassword.mockResolvedValue(result)

  const wrapper = await mountSuspended(NewPasswordPage)

  await vi.waitFor(() => {
    expect(wrapper.find('form').exists()).toBe(true)
  })
  await wrapper.get('input[placeholder="Enter your new password"]')
    .setValue(PASSWORD)
  await wrapper.get('input[placeholder="Confirm your password"]')
    .setValue(PASSWORD)
  await wrapper.get('form').trigger('submit')
  await vi.waitFor(() => {
    expect(mocks.resetPassword).toHaveBeenCalledWith(
      expect.objectContaining({ newPassword: PASSWORD, token: 'reset-token' }),
    )
  })

  return wrapper
}

describe('new-password page', () => {
  beforeEach(() => {
    vi.stubGlobal('definePageMeta', vi.fn())
    vi.stubGlobal('useSeoMeta', vi.fn())
    mocks.resetPassword.mockReset()
  })

  afterEach(() => {
    vi.unstubAllGlobals()
    vi.restoreAllMocks()
  })

  it('shows the invalid link state when the token is used or expired',
    async () => {
      const useErrorMessage = vi.spyOn(messagesComposable, 'useErrorMessage')
      const wrapper = await submitNewPassword({
        data: null,
        error: { code: 'INVALID_TOKEN', message: 'Invalid token' },
      })

      await vi.waitFor(() => {
        expect(wrapper.text()).toContain('Invalid reset link')
      })
      expect(wrapper.find('form').exists()).toBe(false)
      expect(useErrorMessage).toHaveBeenCalledWith('Invalid token')
    })

  it('keeps the form after any other error', async () => {
    const useErrorMessage = vi.spyOn(messagesComposable, 'useErrorMessage')
    const wrapper = await submitNewPassword({
      data: null,
      error: { code: 'PASSWORD_TOO_SHORT', message: 'Password too short' },
    })

    await vi.waitFor(() => {
      expect(useErrorMessage).toHaveBeenCalledWith('Password too short')
    })
    expect(wrapper.find('form').exists()).toBe(true)
  })
})
