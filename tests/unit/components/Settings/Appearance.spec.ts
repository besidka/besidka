import { mockNuxtImport, mountSuspended } from '@nuxt/test-utils/runtime'
import { enableAutoUnmount } from '@vue/test-utils'
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import { ref } from 'vue'
import type { ColorThemeChoice, SpaceColors } from '#shared/utils/color-themes'
import { COLOR_THEMES } from '#shared/utils/color-themes'
import Appearance from '~/components/Settings/Appearance.vue'

enableAutoUnmount(afterEach)

const SELECTED_THEME
  = '[data-testid^="appearance-theme-"][data-testid$="-selected"]'

const mocks = vi.hoisted(() => ({
  requestPersistence: vi.fn(),
  setColorTheme: vi.fn(async () => undefined),
  setPreference: vi.fn(),
}))
const colorTheme = ref<ColorThemeChoice | null>(null)
const ownColorTheme = ref<ColorThemeChoice | null>(null)
const pageSpace = ref<
  Partial<SpaceColors> & { name: string } | null
>(null)
const canChangeMode = ref<boolean>(true)

mockNuxtImport('requestPersistence', () => mocks.requestPersistence)
mockNuxtImport('useThemeToggle', () => () => ({
  canChangeMode,
  currentPreference: ref('dark'),
  setPreference: mocks.setPreference,
}))
mockNuxtImport('usePageSpace', () => () => pageSpace)
mockNuxtImport('useColorTheme', () => () => ({
  colorTheme,
  ownColorTheme,
  setColorTheme: mocks.setColorTheme,
}))

async function mountAppearance(isReady = true) {
  return await mountSuspended(Appearance, { props: { isReady } })
}

describe('Settings Appearance', () => {
  beforeEach(() => {
    vi.clearAllMocks()
    colorTheme.value = null
    ownColorTheme.value = null
    pageSpace.value = null
    canChangeMode.value = true
  })

  it('offers every ready-made theme and marks the one that is on', async () => {
    const wrapper = await mountAppearance()

    expect(wrapper.findAll('input[name="color-theme"]'))
      .toHaveLength(COLOR_THEMES.length)
    expect(wrapper.find('[data-testid="appearance-theme-besidka-selected"]')
      .exists()).toBe(true)

    colorTheme.value = { accent: 'sky', neutral: 'gray' }
    await wrapper.vm.$nextTick()

    expect(wrapper.findAll(SELECTED_THEME)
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

  describe('while an organization is open', () => {
    const SKY: ColorThemeChoice = { accent: 'sky', neutral: 'gray' }
    const FOREST: ColorThemeChoice = { accent: 'emerald', neutral: 'zinc' }
    const NOTE = '[data-testid="appearance-organization-note"]'
    const USE_ORGANIZATION = '[data-testid="appearance-use-organization"]'

    it('has no choice of light or dark where there is only one', async () => {
      canChangeMode.value = false
      pageSpace.value = {
        name: 'Acme',
        colorTheme: { accent: 'pink', neutral: 'stone' },
        areMemberColorsAllowed: true,
        colorMode: 'light',
      }

      const wrapper = await mountAppearance()

      expect(wrapper.find('input[name="appearance-mode"]').exists())
        .toBe(false)
      expect(wrapper.get('[data-testid="appearance-mode-note"]').text())
        .toContain('Acme is always light.')
    })

    it('says that the organization decides, and marks the own theme',
      async () => {
        colorTheme.value = FOREST
        ownColorTheme.value = SKY
        pageSpace.value = {
          name: 'Acme', colorTheme: FOREST, areMemberColorsAllowed: false,
        }

        const wrapper = await mountAppearance()

        expect(wrapper.get(NOTE).text())
          .toContain('Everybody sees the colors of Acme here.')
        expect(wrapper.find(USE_ORGANIZATION).exists()).toBe(false)
        expect(wrapper.find('[data-testid="appearance-theme-sky-selected"]')
          .exists()).toBe(true)
      })

    it('says whose colors these are before the first own theme', async () => {
      colorTheme.value = FOREST
      pageSpace.value = {
        name: 'Acme', colorTheme: FOREST, areMemberColorsAllowed: true,
      }

      const wrapper = await mountAppearance()

      expect(wrapper.get(NOTE).text())
        .toContain('These are the colors of Acme.')
      expect(wrapper.find('[data-testid="appearance-theme-forest-selected"]')
        .exists()).toBe(true)
    })

    it('can go back to the colors of the organization', async () => {
      colorTheme.value = SKY
      ownColorTheme.value = SKY
      pageSpace.value = {
        name: 'Acme', colorTheme: FOREST, areMemberColorsAllowed: true,
      }

      const wrapper = await mountAppearance()

      await wrapper.get(USE_ORGANIZATION).trigger('click')

      expect(mocks.setColorTheme).toHaveBeenCalledWith(null)
    })

    it('says nothing about an organization without own colors', async () => {
      pageSpace.value = {
        name: 'Acme',
        colorTheme: { accent: 'pink', neutral: 'stone' },
        areMemberColorsAllowed: true,
      }

      expect((await mountAppearance()).find(NOTE).exists()).toBe(false)
    })
  })
})
