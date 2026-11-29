import { mockNuxtImport, mountSuspended } from '@nuxt/test-utils/runtime'
import { enableAutoUnmount, flushPromises } from '@vue/test-utils'
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import RedirectNote from '../../../../../app/components/Profile/Google/RedirectNote.vue'

enableAutoUnmount(afterEach)

const { successMock, errorMock } = vi.hoisted(() => ({
  successMock: vi.fn(),
  errorMock: vi.fn(),
}))

mockNuxtImport('useSuccessMessage', () => successMock)
mockNuxtImport('useErrorMessage', () => errorMock)

const REDIRECT_URI = 'https://pr-12-besidka.example/api/v1/google/byo/callback'

describe('Profile/Google/RedirectNote', () => {
  beforeEach(() => {
    successMock.mockReset()
    errorMock.mockReset()
  })

  afterEach(() => {
    vi.unstubAllGlobals()
  })

  it('says why Google must know the address and shows it', async () => {
    const wrapper = await mountSuspended(RedirectNote, {
      props: { redirectUri: REDIRECT_URI },
    })

    expect(wrapper.get('[data-testid="google-redirect-note-text"]').text()
      .replace(/\s+/g, ' ')).toBe(
      'Google must know this address. If Google shows '
      + 'redirect_uri_mismatch, add it to your own Google client\'s '
      + 'Authorized redirect URIs.',
    )
    expect(wrapper.get('[data-testid="google-redirect-note-uri"]').text())
      .toBe(REDIRECT_URI)
    expect(wrapper.get('[data-testid="google-redirect-note-uri"]').classes())
      .toContain('break-all')
  })

  it('copies the address and confirms it', async () => {
    const writeText = vi.fn(async () => {})

    vi.stubGlobal('navigator', { ...navigator, clipboard: { writeText } })

    const wrapper = await mountSuspended(RedirectNote, {
      props: { redirectUri: REDIRECT_URI },
    })

    await wrapper.get('[data-testid="google-redirect-note-copy"]')
      .trigger('click')
    await flushPromises()

    expect(writeText).toHaveBeenCalledWith(REDIRECT_URI)
    expect(successMock).toHaveBeenCalledWith('Redirect URI copied')
  })

  it('reports a copy that failed', async () => {
    const writeText = vi.fn(async () => {
      throw new Error('Clipboard blocked')
    })

    vi.stubGlobal('navigator', { ...navigator, clipboard: { writeText } })

    const wrapper = await mountSuspended(RedirectNote, {
      props: { redirectUri: REDIRECT_URI },
    })

    await wrapper.get('[data-testid="google-redirect-note-copy"]')
      .trigger('click')
    await flushPromises()

    expect(successMock).not.toHaveBeenCalled()
    expect(errorMock).toHaveBeenCalledWith(
      'The redirect URI could not be copied',
      'Clipboard blocked',
    )
  })
})
