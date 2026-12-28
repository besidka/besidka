import { mockNuxtImport } from '@nuxt/test-utils/runtime'
import { beforeEach, describe, expect, it, vi } from 'vitest'
import { ref } from 'vue'
import type { ColorThemeChoice } from '#shared/utils/color-themes'
import { useColorTheme } from '../../../app/composables/color-theme'

const STORAGE_KEY = 'besidka:color-theme'
const BESIDKA: ColorThemeChoice = { accent: 'pink', neutral: 'stone' }
const SKY: ColorThemeChoice = { accent: 'sky', neutral: 'gray' }
const OCEAN: ColorThemeChoice = { accent: 'blue', neutral: 'slate' }
const LAGOON: ColorThemeChoice = { accent: 'cyan', neutral: 'mist' }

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

  it('goes back to the last saved colors when two quick picks fail',
    async () => {
      const { colorTheme, setColorTheme } = useColorTheme()

      mocks.fetch.mockRejectedValue(new Error('offline'))
      await Promise.all([setColorTheme(SKY), setColorTheme(OCEAN)])

      expect(colorTheme.value).toEqual(BESIDKA)
      expect(features.value?.colorTheme).toEqual(BESIDKA)
      expect(localStorage.getItem(STORAGE_KEY)).toBeNull()
      expect(mocks.errorMessage).toHaveBeenCalledOnce()
    })

  it('goes back to the first pick when only the second one fails',
    async () => {
      const { colorTheme, setColorTheme } = useColorTheme()
      const first = setColorTheme(SKY)

      await vi.waitFor(() => expect(mocks.fetch).toHaveBeenCalledOnce())
      mocks.fetch.mockRejectedValueOnce(new Error('offline'))
      await Promise.all([first, setColorTheme(OCEAN)])

      expect(colorTheme.value).toEqual(SKY)
      expect(localStorage.getItem(STORAGE_KEY)).toBe('sky gray')
    })

  it('saves one after another and sends only the last waiting choice',
    async () => {
      const { colorTheme, setColorTheme } = useColorTheme()
      let answerFirst: () => void = () => {}

      mocks.fetch.mockImplementationOnce(() => new Promise<void>((resolve) => {
        answerFirst = resolve
      }))

      const first = setColorTheme(SKY)

      await vi.waitFor(() => expect(mocks.fetch).toHaveBeenCalledOnce())

      const second = setColorTheme(LAGOON)
      const third = setColorTheme(OCEAN)

      await Promise.resolve()
      expect(mocks.fetch).toHaveBeenCalledOnce()

      answerFirst()
      await Promise.all([first, second, third])

      expect(colorTheme.value).toEqual(OCEAN)
      expect(mocks.fetch.mock.calls.map(call => call[1].body.colorTheme))
        .toEqual([SKY, OCEAN])
    })

  it('does not bring colors back after a sign-out', async () => {
    const { colorTheme, applyColorTheme, setColorTheme } = useColorTheme()
    let failSave: (reason: Error) => void = () => {}

    mocks.fetch.mockImplementationOnce(() => new Promise((resolve, reject) => {
      failSave = reject
    }))

    const saving = setColorTheme(SKY)

    await vi.waitFor(() => expect(mocks.fetch).toHaveBeenCalledOnce())
    applyColorTheme(null)
    failSave(new Error('signed out'))
    await saving

    expect(colorTheme.value).toBeNull()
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
