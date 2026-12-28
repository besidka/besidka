import { mockNuxtImport } from '@nuxt/test-utils/runtime'
import { beforeEach, describe, expect, it, vi } from 'vitest'
import { ref } from 'vue'
import type { ColorThemeChoice } from '#shared/utils/color-themes'
import { useColorTheme } from '../../../app/composables/color-theme'

const STORAGE_KEY = 'besidka:color-theme'
const BESIDKA: ColorThemeChoice = { accent: 'pink', neutral: 'stone' }
const SKY: ColorThemeChoice = { accent: 'sky', neutral: 'gray' }
const OCEAN: ColorThemeChoice = { accent: 'blue', neutral: 'slate' }

const mocks = vi.hoisted(() => ({
  fetch: vi.fn(),
  errorMessage: vi.fn(),
  isPreferencesAllowed: true,
}))
const features = ref<{ colorTheme: ColorThemeChoice | null } | null>(null)

mockNuxtImport('$fetch', () => mocks.fetch)
mockNuxtImport('useErrorMessage', () => mocks.errorMessage)
mockNuxtImport('useFeatures', () => () => ({ features }))
mockNuxtImport('usePreferenceStorage', () => () => ({
  getItem: (key: string) => localStorage.getItem(key),
  setItem: (key: string, value: string) => {
    if (mocks.isPreferencesAllowed) {
      localStorage.setItem(key, value)
    }
  },
  removeItem: (key: string) => localStorage.removeItem(key),
}))

describe('useColorTheme', () => {
  beforeEach(() => {
    vi.clearAllMocks()
    localStorage.clear()
    mocks.fetch.mockResolvedValue({})
    mocks.isPreferencesAllowed = true
    features.value = { colorTheme: BESIDKA }
    useColorTheme().applyColorTheme(BESIDKA)
  })

  it('shows a choice at once and saves it in the account', async () => {
    const { colorTheme, setColorTheme } = useColorTheme()
    const saving = setColorTheme(SKY)

    expect(colorTheme.value).toEqual(SKY)
    expect(features.value?.colorTheme).toEqual(SKY)
    expect(localStorage.getItem(STORAGE_KEY)).toBe('sky gray')

    await saving

    expect(mocks.fetch).toHaveBeenCalledWith('/api/v1/profiles/settings', {
      method: 'PATCH',
      body: { colorTheme: SKY },
    })
  })

  it('goes back to the last colors when saving fails', async () => {
    const { colorTheme, setColorTheme } = useColorTheme()

    mocks.fetch.mockRejectedValueOnce(new Error('offline'))
    await setColorTheme(SKY)

    expect(colorTheme.value).toEqual(BESIDKA)
    expect(features.value?.colorTheme).toEqual(BESIDKA)
    expect(localStorage.getItem(STORAGE_KEY)).toBeNull()
    expect(mocks.errorMessage).toHaveBeenCalledOnce()
  })

  it('keeps the newest choice when an older one fails late', async () => {
    const { colorTheme, setColorTheme } = useColorTheme()
    let failFirst: (reason: Error) => void = () => {}

    mocks.fetch.mockImplementationOnce(() => new Promise((resolve, reject) => {
      failFirst = reject
    }))

    const first = setColorTheme(SKY)

    await setColorTheme(OCEAN)
    failFirst(new Error('offline'))
    await first

    expect(colorTheme.value).toEqual(OCEAN)
    expect(mocks.errorMessage).not.toHaveBeenCalled()
  })

  it('does not save the colors that are already on', async () => {
    await useColorTheme().setColorTheme({ ...BESIDKA })

    expect(mocks.fetch).not.toHaveBeenCalled()
  })

  it('writes no copy for the Besidka colors or without consent', () => {
    const { rememberColorTheme } = useColorTheme()

    rememberColorTheme(SKY)
    rememberColorTheme(BESIDKA)
    expect(localStorage.getItem(STORAGE_KEY)).toBeNull()

    mocks.isPreferencesAllowed = false
    rememberColorTheme(SKY)
    expect(localStorage.getItem(STORAGE_KEY)).toBeNull()
  })
})
