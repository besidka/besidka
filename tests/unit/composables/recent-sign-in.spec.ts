import { mockNuxtImport } from '@nuxt/test-utils/runtime'
import { flushPromises } from '@vue/test-utils'
import { beforeEach, describe, expect, it, vi } from 'vitest'
import { ref } from 'vue'
import { useRecentSignIn } from '../../../app/composables/recent-sign-in'

const mocks = vi.hoisted(() => ({
  confirm: vi.fn(),
  signOut: vi.fn(),
}))

const session = ref<{ createdAt: Date | string } | null>(null)

mockNuxtImport('useConfirm', () => mocks.confirm)
mockNuxtImport('useAuth', () => {
  return () => ({ session, signOut: mocks.signOut })
})

const RETURN_PATH = '/chats/connectors?panel=google-gmail'

function refusal(code: string) {
  return Object.assign(new Error('Refused'), {
    data: { message: 'Sign in again to continue', data: { code } },
  })
}

describe('useRecentSignIn', () => {
  beforeEach(() => {
    mocks.confirm.mockReset()
    mocks.signOut.mockReset()
  })

  it('ignores every other error', () => {
    const { promptOnRefusal } = useRecentSignIn()

    expect(promptOnRefusal(refusal('something_else'), RETURN_PATH)).toBe(false)
    expect(promptOnRefusal(new Error('Network'), RETURN_PATH)).toBe(false)
    expect(mocks.confirm).not.toHaveBeenCalled()
  })

  it('signs out and comes back to the same place when the user agrees',
    async () => {
      mocks.confirm.mockResolvedValue({ label: 'Sign in again', index: 0 })

      const { promptOnRefusal } = useRecentSignIn()

      expect(promptOnRefusal(refusal('recent_sign_in_required'), RETURN_PATH))
        .toBe(true)

      await flushPromises()

      expect(mocks.signOut).toHaveBeenCalledWith({
        redirectTo: `/signin?next=${encodeURIComponent(RETURN_PATH)}`,
      })
    })

  it('says that the form will be cleared only for a step with a form',
    async () => {
      mocks.confirm.mockResolvedValue(null)

      const { promptOnRefusal } = useRecentSignIn()

      promptOnRefusal(refusal('recent_sign_in_required'), RETURN_PATH)
      await flushPromises()
      promptOnRefusal(
        refusal('recent_sign_in_required'),
        RETURN_PATH,
        { clearsForm: true },
      )
      await flushPromises()

      const [plain, form] = mocks.confirm.mock.calls.map((call) => {
        return call[0].subtitle
      })

      expect(plain).not.toContain('cleared')
      expect(form).toContain('This form will be cleared')
    })

  it('stays signed in when the user cancels', async () => {
    mocks.confirm.mockResolvedValue(null)

    useRecentSignIn()
      .promptOnRefusal(refusal('recent_sign_in_required'), RETURN_PATH)
    await flushPromises()

    expect(mocks.signOut).not.toHaveBeenCalled()
  })

  it('opens one dialog for several refused steps in a row, and a new one '
    + 'later', async () => {
    let answer: (value: null) => void = () => {}

    mocks.confirm.mockImplementation(() => {
      return new Promise((resolve) => {
        answer = resolve
      })
    })

    const { promptOnRefusal } = useRecentSignIn()
    const error = refusal('recent_sign_in_required')

    expect(promptOnRefusal(error, RETURN_PATH)).toBe(true)
    expect(promptOnRefusal(error, RETURN_PATH)).toBe(true)
    expect(mocks.confirm).toHaveBeenCalledTimes(1)

    answer(null)
    await flushPromises()
    promptOnRefusal(error, RETURN_PATH)

    expect(mocks.confirm).toHaveBeenCalledTimes(2)

    answer(null)
    await flushPromises()
  })

  it('tells a recent sign-in from an older one', () => {
    const { hasRecentSignIn } = useRecentSignIn()

    session.value = null

    expect(hasRecentSignIn()).toBe(false)

    session.value = { createdAt: new Date(Date.now() - 9 * 60 * 1000) }

    expect(hasRecentSignIn()).toBe(true)

    session.value = {
      createdAt: new Date(Date.now() - 11 * 60 * 1000).toISOString(),
    }

    expect(hasRecentSignIn()).toBe(false)
  })
})
