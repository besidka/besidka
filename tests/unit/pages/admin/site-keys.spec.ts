import { mockNuxtImport, mountSuspended } from '@nuxt/test-utils/runtime'
import { enableAutoUnmount } from '@vue/test-utils'
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import { defineComponent, h, ref, toValue } from 'vue'
import { useKeyPlace } from '../../../../app/composables/key-place'
import SiteKeysPage from '../../../../app/pages/admin/site-keys.vue'
import { withRouteDefaults } from '../../../setup/helpers/mock-route'

const mocks = vi.hoisted(() => ({
  query: {} as Record<string, string>,
  refreshNuxtData: vi.fn(),
  stepUp: vi.fn((change: () => unknown) => change()),
}))

mockNuxtImport('useRoute', () => {
  return () => withRouteDefaults({ query: mocks.query })
})
mockNuxtImport('useRuntimeConfig', () => {
  return () => ({
    app: { baseURL: '/' },
    public: { providers: [{ id: 'openai', models: [] }] },
  })
})
mockNuxtImport('queryCollection', () => {
  return () => ({ all: async () => [] })
})
mockNuxtImport('refreshNuxtData', () => mocks.refreshNuxtData)
mockNuxtImport('withAdminStepUp', () => mocks.stepUp)
mockNuxtImport('useLazyFetch', () => {
  return (path: unknown) => ({
    data: ref(String(toValue(path)).endsWith('/site-keys')
      ? { keys: [{ provider: 'openai', hasKey: true }] }
      : null),
    pending: ref(false),
    error: ref(null),
    refresh: vi.fn(),
  })
})

let placeOfCards: ReturnType<typeof useKeyPlace> | null = null

const CardStub = defineComponent({
  props: { providerId: { type: String, default: 'cloudflare' } },
  setup(props) {
    placeOfCards = useKeyPlace()

    return () => h('div', {
      'data-testid': 'key-card', 'data-provider': props.providerId,
    })
  },
})

async function mountPage() {
  return await mountSuspended(SiteKeysPage, {
    global: {
      stubs: {
        ProfileKeysProviderKeyCard: CardStub,
        ProfileKeysCloudflareGateway: CardStub,
        AdminChangeHistory: true,
      },
    },
  })
}

enableAutoUnmount(afterEach)

describe('admin site keys page', () => {
  beforeEach(() => {
    vi.clearAllMocks()
    mocks.query = {}
    placeOfCards = null
  })

  it('points the key cards to the site', async () => {
    await mountPage()

    expect(placeOfCards?.owner).toBe('site')
    expect(placeOfCards?.apiPath).toBe('/api/v1/admin/site-keys')
    expect(placeOfCards?.keys.keyStatusForProvider('openai')).toBe('saved')
  })

  it('asks for a fresh code and loads the history again on a change',
    async () => {
      await mountPage()

      expect(await placeOfCards?.change(async () => 'done')).toBe('done')
      expect(mocks.stepUp).toHaveBeenCalledOnce()
      expect(mocks.refreshNuxtData)
        .toHaveBeenCalledWith('admin-site-keys-history')
    })

  it('offers no TypeSafe AI key, also with a link to it', async () => {
    mocks.query = { provider: 'typesafe' }

    const wrapper = await mountPage()
    const providers = wrapper.findAll('[data-testid="key-card"]')
      .map(card => card.attributes('data-provider'))

    expect(providers).toEqual([
      'openai', 'brave', 'exa', 'cloudflare', 'openrouter', 'vercel',
    ])
    expect(wrapper.find('[data-testid="key-tab-memory-checks"]').exists())
      .toBe(false)
    expect(wrapper.get('[data-testid="key-tab-providers"]').classes())
      .toContain('tab-active')
  })

  it('says that a key alone opens nothing', async () => {
    const wrapper = await mountPage()

    expect(wrapper.text()).toContain('A key alone opens nothing')
    expect(wrapper.find('[data-testid="admin-site-keys-limit-note"]').text())
      .toContain('spending limit')
    expect(wrapper.text()).toContain('the provider bills it to the site\'s key')
  })
})
