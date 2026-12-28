import { mockNuxtImport, mountSuspended } from '@nuxt/test-utils/runtime'
import { enableAutoUnmount } from '@vue/test-utils'
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import { ref } from 'vue'
import type { ColorThemeChoice } from '#shared/utils/color-themes'
import { COLOR_THEMES } from '#shared/utils/color-themes'
import Appearance from '~/components/Settings/Appearance.vue'

enableAutoUnmount(afterEach)

const mocks = vi.hoisted(() => ({
  requestPersistence: vi.fn(),
  setColorTheme: vi.fn(async () => undefined),
  setPreference: vi.fn(),
}))
const colorTheme = ref<ColorThemeChoice | null>(null)

mockNuxtImport('requestPersistence', () => mocks.requestPersistence)
mockNuxtImport('useThemeToggle', () => () => ({
  currentPreference: ref('dark'),
  setPreference: mocks.setPreference,
}))
mockNuxtImport('useColorTheme', () => () => ({
  colorTheme,
  setColorTheme: mocks.setColorTheme,
}))

async function mountAppearance(isReady = true) {
  return await mountSuspended(Appearance, { props: { isReady } })
}

describe('Settings Appearance', () => {
  beforeEach(() => {
    vi.clearAllMocks()
    colorTheme.value = null
  })

  it('offers every ready-made theme and marks the one that is on', async () => {
    const wrapper = await mountAppearance()

    expect(wrapper.findAll('input[name="color-theme"]'))
      .toHaveLength(COLOR_THEMES.length)
    expect(wrapper.find('[data-testid="appearance-theme-besidka-selected"]')
      .exists()).toBe(true)

    colorTheme.value = { accent: 'sky', neutral: 'gray' }
    await wrapper.vm.$nextTick()

    expect(wrapper.findAll('[data-testid$="-selected"]')
      .map(mark => mark.attributes('data-testid')))
      .toEqual(['appearance-theme-sky-selected'])
  })

  it('saves the names behind a theme, not the theme', async () => {
    const wrapper = await mountAppearance()

    await wrapper.get('[data-testid="appearance-theme-lagoon"]').setValue()

    expect(mocks.setColorTheme)
      .toHaveBeenCalledWith({ accent: 'cyan', neutral: 'mist' })
  })

  it('sets light, dark or system', async () => {
    const wrapper = await mountAppearance()

    expect((wrapper.get('[data-testid="appearance-mode-dark"]')
      .element as HTMLInputElement).checked).toBe(true)

    await wrapper.get('[data-testid="appearance-mode-system"]').setValue()

    expect(mocks.setPreference).toHaveBeenCalledWith('system')
  })

  it('offers nothing until the browser is ready', async () => {
    const wrapper = await mountAppearance(false)

    expect(wrapper.findAll('input')).toHaveLength(0)
  })
})
