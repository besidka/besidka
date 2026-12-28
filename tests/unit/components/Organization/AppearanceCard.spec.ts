import type { OrganizationDetail } from '#shared/types/organizations.d'
import type { ColorThemeChoice } from '#shared/utils/color-themes'
import { mockNuxtImport, mountSuspended } from '@nuxt/test-utils/runtime'
import { enableAutoUnmount, flushPromises } from '@vue/test-utils'
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import { ref } from 'vue'
import AppearanceCard from '~/components/Organization/AppearanceCard.vue'

enableAutoUnmount(afterEach)

const SELECTED_THEME
  = '[data-testid^="appearance-theme-"][data-testid$="-selected"]'

const FOREST: ColorThemeChoice = { accent: 'emerald', neutral: 'zinc' }
const SKY: ColorThemeChoice = { accent: 'sky', neutral: 'gray' }
const OCEAN: ColorThemeChoice = { accent: 'blue', neutral: 'slate' }

const mocks = vi.hoisted(() => ({
  change: vi.fn(),
  errorMessage: vi.fn(),
}))
const features = ref<any>(null)
const ownColorTheme = ref<ColorThemeChoice | null>(null)

mockNuxtImport('changeOrganization', () => mocks.change)
mockNuxtImport('useErrorMessage', () => mocks.errorMessage)
mockNuxtImport('useSuccessMessage', () => vi.fn())
mockNuxtImport('useColorTheme', () => () => ({ ownColorTheme }))
mockNuxtImport('useFeatures', () => () => ({
  features,
  refreshFeatures: async () => {},
}))

const organization: OrganizationDetail = {
  id: '1',
  name: 'Acme',
  slug: 'acme',
  logoUrl: null,
  role: 'owner',
  canUse: true,
  isTwoFactorMissing: false,
  isSuspended: false,
  seats: null,
  telemetryHost: null,
}

/** The server: the saved colors come back with the features. */
async function saveChange(_path: string, _method: string, body: object) {
  features.value = { spaces: [{ ...features.value.spaces[0], ...body }] }
}

async function mountCard() {
  const wrapper = await mountSuspended(AppearanceCard, {
    props: { organization },
  })

  await flushPromises()

  return wrapper
}

function getSelected(wrapper: Awaited<ReturnType<typeof mountCard>>) {
  return wrapper.findAll(SELECTED_THEME)
    .map(mark => mark.attributes('data-testid'))
}

describe('the colors of an organization', () => {
  beforeEach(() => {
    vi.clearAllMocks()
    mocks.change.mockImplementation(saveChange)
    ownColorTheme.value = null
    features.value = {
      spaces: [{
        id: '1',
        colorTheme: FOREST,
        areMemberColorsAllowed: true,
        colorMode: null,
      }],
    }
  })

  it('shows and saves the theme of the organization', async () => {
    const wrapper = await mountCard()

    expect(getSelected(wrapper)).toEqual(['appearance-theme-forest-selected'])

    await wrapper.get('[data-testid="appearance-theme-sky"]').setValue()
    await flushPromises()

    expect(mocks.change).toHaveBeenCalledExactlyOnceWith(
      '/api/v1/organizations/acme/appearance',
      'PUT',
      { colorTheme: SKY },
    )
    expect(getSelected(wrapper)).toEqual(['appearance-theme-sky-selected'])
  })

  it('sends only the last theme that waited for a save', async () => {
    const wrapper = await mountCard()
    let answer: () => void = () => {}

    mocks.change.mockImplementationOnce(async (path, method, body) => {
      await new Promise<void>((resolve) => {
        answer = resolve
      })
      await saveChange(path, method, body)
    })

    for (const id of ['sky', 'honey', 'ocean']) {
      await wrapper.get(`[data-testid="appearance-theme-${id}"]`).setValue()
    }

    answer()
    await flushPromises()

    expect(mocks.change.mock.calls.map(call => call[2].colorTheme))
      .toEqual([SKY, OCEAN])
    expect(getSelected(wrapper)).toEqual(['appearance-theme-ocean-selected'])
  })

  it('goes back to the saved theme when saving fails', async () => {
    const wrapper = await mountCard()

    mocks.change.mockRejectedValueOnce(new Error('offline'))
    await wrapper.get('[data-testid="appearance-theme-sky"]').setValue()
    await flushPromises()

    expect(getSelected(wrapper)).toEqual(['appearance-theme-forest-selected'])
    expect((wrapper.get('[data-testid="appearance-theme-forest"]')
      .element as HTMLInputElement).checked).toBe(true)
    expect(mocks.errorMessage).toHaveBeenCalledOnce()
  })

  it('shows and saves the only mode of the organization', async () => {
    const wrapper = await mountCard()

    function getMode(): string {
      return (wrapper
        .get('input[name="organization-mode"]:checked')
        .element as HTMLInputElement).value
    }

    expect(getMode()).toBe('both')

    await wrapper.get('[data-testid="organization-mode-light"]').setValue()
    await flushPromises()

    expect(mocks.change).toHaveBeenCalledExactlyOnceWith(
      '/api/v1/organizations/acme/appearance',
      'PUT',
      { colorMode: 'light' },
    )
    expect(getMode()).toBe('light')

    mocks.change.mockRejectedValueOnce(new Error('offline'))
    await wrapper.get('[data-testid="organization-mode-dark"]').setValue()
    await flushPromises()

    expect(getMode()).toBe('light')

    await wrapper.get('[data-testid="organization-mode-both"]').setValue()
    await flushPromises()

    expect(mocks.change.mock.lastCall?.[2]).toEqual({ colorMode: null })
    expect(getMode()).toBe('both')
  })

  it('has a switch for the colors of members', async () => {
    const wrapper = await mountCard()
    const toggle = wrapper
      .get('[data-testid="organization-member-colors-toggle"]')

    await toggle.setValue(false)
    await flushPromises()

    expect(mocks.change.mock.lastCall?.[2])
      .toEqual({ areMemberColorsAllowed: false })

    mocks.change.mockRejectedValueOnce(new Error('offline'))
    await toggle.setValue(true)
    await flushPromises()

    expect((toggle.element as HTMLInputElement).checked).toBe(false)
  })

  it('says when the admin sees their own colors', async () => {
    const wrapper = await mountCard()
    const note = '[data-testid="organization-appearance-own"]'

    expect(wrapper.find(note).exists()).toBe(false)

    ownColorTheme.value = SKY
    await wrapper.vm.$nextTick()

    expect(wrapper.find(note).exists()).toBe(true)
  })
})
