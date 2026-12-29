import type { KeyAdder } from '#shared/types/organization-keys.d'
import { mockNuxtImport, mountSuspended } from '@nuxt/test-utils/runtime'
import { enableAutoUnmount } from '@vue/test-utils'
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import { ref } from 'vue'
import KeysLink from '../../../../app/components/Space/KeysLink.vue'
import KeysNotice from '../../../../app/components/Space/KeysNotice.vue'

const mocks = vi.hoisted(() => ({ switchSpace: vi.fn() }))
const organization = ref<{ name: string } | null>(null)
const hasModelKey = ref<boolean>(false)
const areModelKeysOff = ref<boolean>(false)
const hasFreeChatModel = ref<boolean>(false)
const adder = ref<KeyAdder>('nobody')

mockNuxtImport('useSpace', () => () => ({
  organization,
  isSwitching: ref(false),
  switchSpace: mocks.switchSpace,
}))
mockNuxtImport('useUserKeys', () => () => ({
  hasModelKey,
  areModelKeysOff,
}))
mockNuxtImport('useFreeAccess', () => () => ({ hasFreeChatModel }))
mockNuxtImport('useKeyAccess', () => () => ({
  getKeyAdder: () => adder.value,
  getFeaturesPath: () => {
    return adder.value === 'organization'
      ? '/organizations/acme/features'
      : null
  },
  getKeysPath: (target: { provider?: string } = {}) => {
    if (adder.value === 'nobody') {
      return null
    }

    const page = adder.value === 'organization'
      ? '/organizations/acme/keys'
      : '/profile/keys'

    return target.provider ? `${page}?provider=${target.provider}` : page
  },
}))

enableAutoUnmount(afterEach)

describe('space keys notice', () => {
  beforeEach(() => {
    vi.clearAllMocks()
    organization.value = { name: 'Acme' }
    hasModelKey.value = false
    areModelKeysOff.value = false
    hasFreeChatModel.value = false
    adder.value = 'nobody'
  })

  it.each([
    ['in the personal space', () => {
      organization.value = null
    }],
    ['with a key for a model', () => {
      hasModelKey.value = true
    }],
    ['with a model that the site pays for', () => {
      hasFreeChatModel.value = true
    }],
  ])('stays hidden %s', async (_name, prepare) => {
    prepare()

    const wrapper = await mountSuspended(KeysNotice)

    expect(wrapper.find('[data-testid="space-keys-notice"]').exists())
      .toBe(false)
  })

  it('tells a member whom to ask and how to go back', async () => {
    const wrapper = await mountSuspended(KeysNotice)

    expect(wrapper.text()).toContain('Acme has no API key for a model yet')
    expect(wrapper.text()).toContain('Ask an owner or admin to add one.')
    expect(wrapper.find('[data-testid="space-keys-notice-add"]').exists())
      .toBe(false)

    await wrapper.find('[data-testid="space-keys-notice-switch"]')
      .trigger('click')

    expect(mocks.switchSpace).toHaveBeenCalledWith(null)
  })

  it.each<[KeyAdder, string, string]>([
    ['organization', '/organizations/acme/keys', 'Add one for all members.'],
    ['own', '/profile/keys', 'You can use your own key here.'],
  ])('leads to the right page: %s', async (keyAdder, path, advice) => {
    adder.value = keyAdder

    const wrapper = await mountSuspended(KeysNotice)

    expect(wrapper.text()).toContain(advice)
    expect(wrapper.find('[data-testid="space-keys-notice-add"]')
      .attributes('href')).toBe(path)
  })

  it.each<[KeyAdder, string, string | undefined]>([
    [
      'organization',
      'Turn one on for all members.',
      '/organizations/acme/features',
    ],
    ['own', 'Ask an owner or admin to turn one on.', undefined],
    ['nobody', 'Ask an owner or admin to turn one on.', undefined],
  ])('says that the providers with a key are off: %s', async (
    keyAdder,
    advice,
    path,
  ) => {
    areModelKeysOff.value = true
    adder.value = keyAdder

    const wrapper = await mountSuspended(KeysNotice)
    const action = wrapper.find('[data-testid="space-keys-notice-add"]')

    expect(wrapper.text())
      .toContain('Acme turned off every provider that has an API key')
    expect(wrapper.text()).toContain(advice)
    expect(wrapper.text()).not.toContain('no API key')
    expect(action.exists()).toBe(path !== undefined)

    if (path) {
      expect(action.attributes('href')).toBe(path)
      expect(action.text()).toBe('Open features')
    }
  })
})

describe('space keys link', () => {
  it('opens the card of the provider', async () => {
    adder.value = 'organization'

    const wrapper = await mountSuspended(KeysLink, {
      props: { provider: 'openai' },
    })

    expect(wrapper.find('a').attributes('href'))
      .toBe('/organizations/acme/keys?provider=openai')
    expect(wrapper.text()).toBe('the organization\'s Keys page')
  })

  it('names the page without a link for a member', async () => {
    adder.value = 'nobody'

    const wrapper = await mountSuspended(KeysLink)

    expect(wrapper.find('a').exists()).toBe(false)
    expect(wrapper.text()).toContain('its owners and admins can')
  })
})
