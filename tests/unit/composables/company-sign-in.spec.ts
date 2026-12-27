import { mockNuxtImport } from '@nuxt/test-utils/runtime'
import { beforeEach, describe, expect, it, vi } from 'vitest'
import { ref } from 'vue'
import {
  startCompanySignIn,
  useCompanySignInOffer,
} from '../../../app/composables/company-sign-in'
import * as messagesComposable from '../../../app/composables/messages'

const mocks = vi.hoisted(() => ({
  request: vi.fn(),
  navigateTo: vi.fn(),
  isEmbedded: vi.fn(() => false),
  lastLoginMethod: null as string | null,
  features: null as Record<string, unknown> | null,
}))

mockNuxtImport('navigateTo', () => mocks.navigateTo)
mockNuxtImport('isLikelyEmbeddedBrowser', () => mocks.isEmbedded)
mockNuxtImport('useAuth', () => () => ({
  client: { $fetch: mocks.request },
  lastLoginMethod: ref(mocks.lastLoginMethod),
}))
mockNuxtImport('useFeatures', () => () => ({
  features: ref(mocks.features),
}))

describe('startCompanySignIn', () => {
  beforeEach(() => {
    vi.clearAllMocks()
    mocks.isEmbedded.mockReturnValue(false)
  })

  it('opens the page of the identity provider', async () => {
    mocks.request.mockResolvedValue({
      data: { url: 'https://id.acme.example/authorize' }, error: null,
    })

    await startCompanySignIn({ email: 'ada@acme.example' })

    expect(mocks.request).toHaveBeenCalledWith('/sign-in/sso', {
      method: 'POST', body: { email: 'ada@acme.example' },
    })
    expect(mocks.navigateTo).toHaveBeenCalledWith(
      'https://id.acme.example/authorize',
      { external: true },
    )
  })

  it('tells why it did not start', async () => {
    const showError = vi.spyOn(messagesComposable, 'useErrorMessage')

    mocks.request.mockResolvedValue({
      data: null, error: { code: 'company_sign_in_unavailable' },
    })
    await startCompanySignIn({ email: 'ada@acme.example' })

    expect(showError.mock.calls[0]?.[0])
      .toBe('Company sign-in is not available for you')
    expect(mocks.navigateTo).not.toHaveBeenCalled()
  })

  it('does not start in the browser of another app', async () => {
    mocks.isEmbedded.mockReturnValue(true)
    await startCompanySignIn({ email: 'ada@acme.example' })

    expect(mocks.request).not.toHaveBeenCalled()
  })
})

describe('useCompanySignInOffer', () => {
  it.each([
    [null, null, false],
    [{ isCompanySignInOpen: false }, 'google', false],
    [{ isCompanySignInOpen: true }, null, true],
    [{ isCompanySignInOpen: false }, 'company', true],
  ])('with %j and %s is %s', (features, lastLoginMethod, isOffered) => {
    mocks.features = features
    mocks.lastLoginMethod = lastLoginMethod

    expect(useCompanySignInOffer().value).toBe(isOffered)
  })
})
