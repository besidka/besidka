import type { OrganizationKeyEventItem } from '#shared/types/organization-keys.d'
import type { OrganizationDetail } from '#shared/types/organizations.d'
import { mockNuxtImport, mountSuspended } from '@nuxt/test-utils/runtime'
import { enableAutoUnmount, flushPromises } from '@vue/test-utils'
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import { defineComponent, h, ref, toValue } from 'vue'
import KeysPage from '../../../../../app/pages/organizations/[slug]/keys.vue'
import { useKeyPlace } from '../../../../../app/composables/key-place'

const mocks = vi.hoisted(() => ({
  lazyFetch: vi.fn(),
  fetch: vi.fn(),
  refreshKeys: vi.fn(),
  refreshHistory: vi.fn(),
  success: vi.fn(),
  error: vi.fn(),
}))

const events = ref<OrganizationKeyEventItem[]>([])
const isMemberKeyAllowed = ref<boolean>(false)
const isSiteKeyAllowed = ref<boolean | null>(null)
const hasFailed = ref<boolean>(false)

mockNuxtImport('$fetch', () => mocks.fetch)
mockNuxtImport('useLazyFetch', () => mocks.lazyFetch)
mockNuxtImport('useSuccessMessage', () => mocks.success)
mockNuxtImport('useErrorMessage', () => mocks.error)
mockNuxtImport('withAdminStepUp', () => (change: () => unknown) => change())

const organization: OrganizationDetail = {
  id: '3',
  name: 'Acme',
  slug: 'acme',
  logoUrl: null,
  role: 'owner',
  canUse: true,
  isTwoFactorMissing: false,
  seats: null,
  telemetryHost: null,
}

let placeOfCards: ReturnType<typeof useKeyPlace> | null = null

const SectionsStub = defineComponent({
  setup() {
    placeOfCards = useKeyPlace()

    return () => h('div')
  },
})

async function mountPage(overrides: Partial<OrganizationDetail> = {}) {
  return await mountSuspended(KeysPage, {
    props: { organization: { ...organization, ...overrides } },
    global: { stubs: { ProfileKeysSections: SectionsStub } },
  })
}

function buildEvent(
  id: string,
  overrides: Partial<OrganizationKeyEventItem> = {},
): OrganizationKeyEventItem {
  return {
    id,
    action: 'created',
    provider: 'openai',
    actorName: 'Ann',
    createdAt: '2026-12-27T00:00:00.000Z',
    ...overrides,
  }
}

enableAutoUnmount(afterEach)

describe('keys of an organization', () => {
  beforeEach(() => {
    vi.clearAllMocks()
    events.value = []
    isMemberKeyAllowed.value = false
    isSiteKeyAllowed.value = null
    hasFailed.value = false
    placeOfCards = null
    mocks.lazyFetch.mockImplementation((path: unknown) => {
      const isHistory = String(toValue(path)).endsWith('/history')

      return {
        data: ref(hasFailed.value
          ? null
          : isHistory
            ? { events: events.value }
            : {
              keys: [{ provider: 'openai', hasKey: true }],
              isMemberKeyAllowed: isMemberKeyAllowed.value,
              isSiteKeyAllowed: isSiteKeyAllowed.value,
            }),
        status: ref(hasFailed.value ? 'error' : 'success'),
        pending: ref(false),
        error: ref(null),
        refresh: isHistory ? mocks.refreshHistory : mocks.refreshKeys,
      }
    })
  })

  it('points the key cards to the organization', async () => {
    await mountPage()

    expect(placeOfCards?.owner).toBe('organization')
    expect(placeOfCards?.apiPath).toBe('/api/v1/organizations/acme/keys')
    expect(placeOfCards?.keys.keyStatusForProvider('openai')).toBe('saved')
  })

  it('saves whether members can use their own keys', async () => {
    const wrapper = await mountPage()
    const toggle = wrapper
      .find('[data-testid="organization-member-keys-toggle"]')

    expect((toggle.element as HTMLInputElement).checked).toBe(false)

    await toggle.setValue(true)
    await flushPromises()

    expect(mocks.fetch).toHaveBeenCalledWith(
      '/api/v1/organizations/acme/keys',
      { method: 'PUT', body: { isMemberKeyAllowed: true } },
    )
    expect(mocks.refreshKeys).toHaveBeenCalled()
    expect(mocks.success).toHaveBeenCalledOnce()
  })

  it('hides free access until the site offers it', async () => {
    const wrapper = await mountPage()

    expect(wrapper.find('[data-testid="organization-site-keys"]').exists())
      .toBe(false)
  })

  it('saves whether chats can use the free models', async () => {
    isSiteKeyAllowed.value = false

    const wrapper = await mountPage()
    const toggle = wrapper
      .find('[data-testid="organization-site-keys-toggle"]')

    expect((toggle.element as HTMLInputElement).checked).toBe(false)

    await toggle.setValue(true)
    await flushPromises()

    expect(mocks.fetch).toHaveBeenCalledWith(
      '/api/v1/organizations/acme/keys',
      { method: 'PUT', body: { isSiteKeyAllowed: true } },
    )
    expect(mocks.success).toHaveBeenCalledOnce()
  })

  it('puts the switch back when the change fails', async () => {
    mocks.fetch.mockRejectedValue(new Error('offline'))

    const wrapper = await mountPage()
    const toggle = wrapper
      .find('[data-testid="organization-member-keys-toggle"]')

    await toggle.setValue(true)
    await flushPromises()

    expect((toggle.element as HTMLInputElement).checked).toBe(false)
    expect(mocks.success).not.toHaveBeenCalled()
    expect(mocks.error).toHaveBeenCalled()
  })

  it('turns the switch off for a person without two-factor', async () => {
    const wrapper = await mountPage({ canUse: false })

    expect(wrapper.find('[data-testid="organization-member-keys-toggle"]')
      .attributes('disabled')).toBeDefined()
  })

  it('tells who changed which key, and never a key', async () => {
    events.value = [
      buildEvent('1'),
      buildEvent('2', { action: 'deleted', actorName: null }),
      buildEvent('3', { action: 'member-keys-allowed', provider: null }),
    ]

    const wrapper = await mountPage()

    expect(wrapper.find('[data-testid="organization-key-event-1"]').text())
      .toMatch(/^OpenAI key added.*Ann$/)
    expect(wrapper.find('[data-testid="organization-key-event-2"]').text())
      .toMatch(/^OpenAI key deleted.*a deleted account$/)
    expect(wrapper.find('[data-testid="organization-key-event-3"]').text())
      .toContain('Members can use their own keys')
  })

  it('says that nothing changed yet', async () => {
    const wrapper = await mountPage()

    expect(wrapper.find('[data-testid="organization-key-history-empty"]')
      .exists()).toBe(true)
  })

  it('offers to load the lists again after a failure', async () => {
    hasFailed.value = true

    const wrapper = await mountPage()

    expect(wrapper.text()).toContain('The keys did not load.')
    expect(wrapper.text()).toContain('The changes did not load.')
  })
})
