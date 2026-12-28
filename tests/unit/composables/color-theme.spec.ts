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
const features = ref<{
  colorTheme: ColorThemeChoice | null
  hasOwnColorTheme: boolean
} | null>(null)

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
    features.value = { colorTheme: BESIDKA, hasOwnColorTheme: true }
  })

  it('shows a choice at once and saves it in the account', async () => {
    const { ownColorTheme, setColorTheme } = useColorTheme()
    const saving = setColorTheme(SKY)

    expect(ownColorTheme.value).toEqual(SKY)
    expect(features.value?.colorTheme).toEqual(SKY)

    await saving

    expect(mocks.fetch).toHaveBeenCalledWith('/api/v1/profiles/settings', {
      method: 'PATCH',
      body: { colorTheme: SKY },
    })
  })

  it('goes back to the last colors when saving fails', async () => {
    const { ownColorTheme, setColorTheme } = useColorTheme()

    mocks.fetch.mockRejectedValueOnce(new Error('offline'))
    await setColorTheme(SKY)

    expect(ownColorTheme.value).toEqual(BESIDKA)
    expect(features.value?.colorTheme).toEqual(BESIDKA)
    expect(mocks.errorMessage).toHaveBeenCalledOnce()
  })

  it('goes back to the last saved colors when two quick picks fail',
    async () => {
      const { ownColorTheme, setColorTheme } = useColorTheme()

      mocks.fetch.mockRejectedValue(new Error('offline'))
      await Promise.all([setColorTheme(SKY), setColorTheme(OCEAN)])

      expect(ownColorTheme.value).toEqual(BESIDKA)
      expect(features.value?.colorTheme).toEqual(BESIDKA)
      expect(mocks.errorMessage).toHaveBeenCalledOnce()
    })

  it('goes back to the first pick when only the second one fails',
    async () => {
      const { ownColorTheme, setColorTheme } = useColorTheme()
      const first = setColorTheme(SKY)

      await vi.waitFor(() => expect(mocks.fetch).toHaveBeenCalledOnce())
      mocks.fetch.mockRejectedValueOnce(new Error('offline'))
      await Promise.all([first, setColorTheme(OCEAN)])

      expect(ownColorTheme.value).toEqual(SKY)
    })

  it('saves one after another and sends only the last waiting choice',
    async () => {
      const { ownColorTheme, setColorTheme } = useColorTheme()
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

      expect(ownColorTheme.value).toEqual(OCEAN)
      expect(mocks.fetch.mock.calls.map(call => call[1].body.colorTheme))
        .toEqual([SKY, OCEAN])
    })

  it('does not bring colors back after a sign-out', async () => {
    const { ownColorTheme, setColorTheme } = useColorTheme()
    let failSave: (reason: Error) => void = () => {}

    mocks.fetch.mockImplementationOnce(() => new Promise((resolve, reject) => {
      failSave = reject
    }))

    const saving = setColorTheme(SKY)

    await vi.waitFor(() => expect(mocks.fetch).toHaveBeenCalledOnce())
    features.value = null
    failSave(new Error('signed out'))
    await saving

    expect(ownColorTheme.value).toBeNull()
    expect(mocks.errorMessage).not.toHaveBeenCalled()
  })

  it('does not save the colors that are already on', async () => {
    await useColorTheme().setColorTheme({ ...BESIDKA })

    expect(mocks.fetch).not.toHaveBeenCalled()
  })

  it('saves the Besidka colors as a choice, and can take it back', async () => {
    const { ownColorTheme, setColorTheme } = useColorTheme()

    features.value = { colorTheme: BESIDKA, hasOwnColorTheme: false }
    expect(ownColorTheme.value).toBeNull()

    await setColorTheme(BESIDKA)
    expect(ownColorTheme.value).toEqual(BESIDKA)

    await setColorTheme(null)
    expect(features.value)
      .toEqual({ colorTheme: BESIDKA, hasOwnColorTheme: false })
    expect(mocks.fetch.mock.calls.map(call => call[1].body.colorTheme))
      .toEqual([BESIDKA, null])
  })

  it('writes no copy for the Besidka colors or without consent', () => {
    const { rememberColorTheme } = useColorTheme()

    rememberColorTheme(SKY)
    expect(localStorage.getItem(STORAGE_KEY)).toBe('sky gray')

    rememberColorTheme(BESIDKA)
    expect(localStorage.getItem(STORAGE_KEY)).toBeNull()

    mocks.isPreferencesAllowed = false
    rememberColorTheme(SKY)
    expect(localStorage.getItem(STORAGE_KEY)).toBeNull()
  })
})
