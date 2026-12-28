import { reactive } from 'vue'
import { mockNuxtImport } from '@nuxt/test-utils/runtime'
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import type { ThemePreference } from '~/types/favicon.d'
import { useThemeToggle } from '../../../app/composables/theme-toggle'

const mocks = vi.hoisted(() => ({
  isIos: false,
  reloadNuxtApp: vi.fn(),
  requestPersistence: vi.fn(),
  isPreferencesAllowed: true,
}))

const colorModeState = reactive<{
  preference: ThemePreference
  value: 'light' | 'dark'
  forced: boolean
}>({
  preference: 'light',
  value: 'light',
  forced: false,
})

mockNuxtImport('useColorMode', () => {
  return () => colorModeState
})

mockNuxtImport('useDevice', () => {
  return () => ({ isIos: mocks.isIos })
})

mockNuxtImport('reloadNuxtApp', () => mocks.reloadNuxtApp)
mockNuxtImport('requestPersistence', () => mocks.requestPersistence)

mockNuxtImport('useCookieConsent', () => {
  return () => ({
    isAllowed: (categoryId: string) => {
      return categoryId === 'preferences' && mocks.isPreferencesAllowed
    },
  })
})

describe('useThemeToggle', () => {
  beforeEach(() => {
    vi.useRealTimers()
    mocks.isIos = false
    mocks.isPreferencesAllowed = true
    colorModeState.preference = 'light'
    colorModeState.value = 'light'
    colorModeState.forced = false
    mocks.reloadNuxtApp.mockClear()
    mocks.requestPersistence.mockClear()

    const { pending } = useThemeToggle()

    pending.value = false
  })

  afterEach(() => {
    vi.restoreAllMocks()
    vi.useRealTimers()
  })

  it('sets a chosen preference and skips the one that is on', () => {
    const { setPreference } = useThemeToggle()

    setPreference('light')
    expect(mocks.requestPersistence).not.toHaveBeenCalled()

    setPreference('dark')
    expect(colorModeState.preference).toBe('dark')
    expect(mocks.requestPersistence).toHaveBeenCalledOnce()
  })

  it('changes nothing where the space has one mode', () => {
    const { canChangeMode, setPreference, toggle } = useThemeToggle()

    expect(canChangeMode.value).toBe(true)

    colorModeState.forced = true
    toggle()
    setPreference('dark')

    expect(canChangeMode.value).toBe(false)
    expect(colorModeState.preference).toBe('light')
    expect(mocks.requestPersistence).not.toHaveBeenCalled()
  })

  it('cycles the preference light -> dark -> system -> light', () => {
    const { currentPreference, toggle } = useThemeToggle()

    expect(currentPreference.value).toBe('light')

    toggle()
    expect(currentPreference.value).toBe('dark')

    toggle()
    expect(currentPreference.value).toBe('system')

    toggle()
    expect(currentPreference.value).toBe('light')
  })

  it('toggle() asks to remember preferences', () => {
    const { toggle } = useThemeToggle()

    toggle()

    expect(mocks.requestPersistence).toHaveBeenCalledTimes(1)
  })

  it('reloads the standalone app 500ms after toggling on iOS', async () => {
    vi.useFakeTimers()
    mocks.isIos = true

    const { toggle, pending } = useThemeToggle()

    toggle()

    expect(pending.value).toBe(true)
    expect(mocks.reloadNuxtApp).not.toHaveBeenCalled()

    await vi.advanceTimersByTimeAsync(500)

    expect(mocks.reloadNuxtApp).toHaveBeenCalledWith({ force: true })
  })

  it('does not reload where the bar follows the page', async () => {
    vi.useFakeTimers()
    mocks.isIos = true
    vi.spyOn(navigator, 'userAgent', 'get').mockReturnValue(
      'Mozilla/5.0 (iPhone; CPU iPhone OS 18_7 like Mac OS X) '
      + 'AppleWebKit/605.1.15 (KHTML, like Gecko) Version/26.5 '
      + 'Mobile/15E148 Safari/604.1',
    )

    const { toggle, pending } = useThemeToggle()

    toggle()
    await vi.advanceTimersByTimeAsync(500)

    expect(pending.value).toBe(false)
    expect(mocks.reloadNuxtApp).not.toHaveBeenCalled()
  })

  it('skips the iOS reload while preferences are not allowed', async () => {
    vi.useFakeTimers()
    mocks.isIos = true
    mocks.isPreferencesAllowed = false

    const { toggle, pending } = useThemeToggle()

    toggle()

    expect(pending.value).toBe(false)
    expect(mocks.requestPersistence).toHaveBeenCalledTimes(1)

    await vi.advanceTimersByTimeAsync(500)

    expect(mocks.reloadNuxtApp).not.toHaveBeenCalled()
  })

  it('reads consent lazily at toggle time, not at composable setup', async () => {
    vi.useFakeTimers()
    mocks.isIos = true
    mocks.isPreferencesAllowed = false

    const { toggle, pending } = useThemeToggle()

    mocks.isPreferencesAllowed = true
    toggle()

    expect(pending.value).toBe(true)

    await vi.advanceTimersByTimeAsync(500)

    expect(mocks.reloadNuxtApp).toHaveBeenCalledWith({ force: true })
  })

  it('never reloads or flags pending on non-iOS devices', async () => {
    vi.useFakeTimers()
    mocks.isIos = false

    const { toggle, pending } = useThemeToggle()

    toggle()

    expect(pending.value).toBe(false)

    await vi.advanceTimersByTimeAsync(500)

    expect(mocks.reloadNuxtApp).not.toHaveBeenCalled()
  })
})
