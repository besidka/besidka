import type { OrganizationGooglePayload } from '#shared/types/organization-google.d'
import type { OrganizationDetail } from '#shared/types/organizations.d'
import type { VueWrapper } from '@vue/test-utils'
import { mockNuxtImport, mountSuspended } from '@nuxt/test-utils/runtime'
import { enableAutoUnmount, flushPromises } from '@vue/test-utils'
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import { ref, shallowRef } from 'vue'
import GoogleCard from '../../../../app/components/Organization/GoogleCard.vue'

const mocks = vi.hoisted(() => ({
  change: vi.fn(),
  success: vi.fn(),
  refresh: vi.fn(),
}))

const CLIENT_ID = 'acme-client-abcd.apps.googleusercontent.com'
const SECRET = 'acme-client-secret-value-0123456789'
const REDIRECT_URI
  = 'https://besidka.com/api/v1/google/organization/callback'

mockNuxtImport('useSuccessMessage', () => mocks.success)

const payload = ref<OrganizationGooglePayload | null>(null)

const organization: OrganizationDetail = {
  id: '3',
  name: 'Acme',
  slug: 'acme',
  logoUrl: null,
  role: 'owner',
  canUse: true,
  isTwoFactorMissing: false,
  isSuspended: false,
  seats: null,
}

function buildClient(
  overrides: Partial<NonNullable<OrganizationGooglePayload['client']>> = {},
) {
  return {
    clientId: CLIENT_ID,
    services: { drive: false, gmail: true, calendar: false },
    toolRules: {},
    isRejected: false,
    connectedMembers: 2,
    ...overrides,
  }
}

async function mountCard(
  status = 'success',
  overrides: Partial<OrganizationDetail> = {},
) {
  return await mountSuspended(GoogleCard, {
    props: {
      organization: { ...organization, ...overrides },
      editor: {
        data: payload,
        status: ref(status),
        refresh: mocks.refresh,
        isPending: shallowRef(false),
        change: mocks.change,
      } as never,
    },
  })
}

function byTestId(wrapper: VueWrapper, id: string) {
  return wrapper.find(`[data-testid="organization-google-${id}"]`)
}

async function fillClient(wrapper: VueWrapper, id = CLIENT_ID) {
  await byTestId(wrapper, 'client-open').trigger('click')
  await byTestId(wrapper, 'client-id').setValue(id)
  await byTestId(wrapper, 'client-secret').setValue(` ${SECRET} `)
}

enableAutoUnmount(afterEach)

describe('the Google card of an organization', () => {
  beforeEach(() => {
    vi.clearAllMocks()
    mocks.change.mockResolvedValue(true)
    payload.value = {
      client: null,
      redirectUri: REDIRECT_URI,
      available: { drive: true, gmail: true, calendar: true },
      isGoogleOff: false,
    }
  })

  it('leads to an Internal client and tells the limits of External',
    async () => {
      const wrapper = await mountCard()

      expect(byTestId(wrapper, 'services').exists()).toBe(false)
      await byTestId(wrapper, 'client-open').trigger('click')

      expect(byTestId(wrapper, 'client-audience').text())
        .toContain('choose the audience Internal')

      const external = byTestId(wrapper, 'client-external').text()

      expect(external).toContain('at most 100 people')
      expect(external).toContain('after 7 days')
      expect(external).toContain('not verified the app')
      expect(byTestId(wrapper, 'client-redirect').text()).toBe(REDIRECT_URI)
      expect(byTestId(wrapper, 'client-steps').text())
        .not.toContain('Google Docs API')
    })

  it('saves the client and forgets the secret', async () => {
    const wrapper = await mountCard()

    await fillClient(wrapper)
    await byTestId(wrapper, 'client-form').trigger('submit')
    await flushPromises()

    expect(mocks.change).toHaveBeenCalledWith(
      '/client',
      'PUT',
      'The Google client was not saved',
      { clientId: CLIENT_ID, clientSecret: SECRET },
    )
    expect(byTestId(wrapper, 'client-form').exists()).toBe(false)
    await byTestId(wrapper, 'client-open').trigger('click')
    expect((byTestId(wrapper, 'client-secret').element as HTMLInputElement)
      .value).toBe('')
  })

  it('keeps what was typed when the save fails', async () => {
    mocks.change.mockResolvedValue(false)

    const wrapper = await mountCard()

    await fillClient(wrapper)
    await byTestId(wrapper, 'client-form').trigger('submit')
    await flushPromises()

    expect((byTestId(wrapper, 'client-id').element as HTMLInputElement).value)
      .toBe(CLIENT_ID)
    expect(mocks.success).not.toHaveBeenCalled()
  })

  it('does not send something that is not a Google client', async () => {
    const wrapper = await mountCard()

    await fillClient(wrapper, 'acme')
    await byTestId(wrapper, 'client-form').trigger('submit')
    await flushPromises()

    expect(mocks.change).not.toHaveBeenCalled()
  })

  it('warns before a replacement and counts members without names',
    async () => {
      payload.value!.client = buildClient()

      const wrapper = await mountCard()

      expect(byTestId(wrapper, 'members').text()).toBe('2')
      await byTestId(wrapper, 'client-open').trigger('click')
      expect(byTestId(wrapper, 'client-warning').text())
        .toContain('ends the Google connection of every member')
    })

  it('deletes the client after the countdown', async () => {
    payload.value!.client = buildClient()

    const wrapper = await mountCard()

    wrapper.findComponent({ name: 'UiCountdownButton' }).vm.$emit('confirm')
    await flushPromises()

    expect(mocks.change).toHaveBeenCalledWith(
      '/client', 'DELETE', 'The Google client was not deleted',
    )
  })

  it('turns a service on and shows the saved state after a refusal',
    async () => {
      payload.value!.client = buildClient()

      const wrapper = await mountCard()
      const toggle = byTestId(wrapper, 'toggle-drive')

      mocks.change.mockResolvedValueOnce(false)
      await toggle.setValue(true)
      await flushPromises()

      expect(mocks.change).toHaveBeenCalledWith(
        '/services/drive', 'PUT', 'Google Drive was not changed',
        { isOn: true },
      )
      expect((toggle.element as HTMLInputElement).checked).toBe(false)
    })

  it('says what Google asks for, and what does not work', async () => {
    payload.value!.client = buildClient()

    const notes = byTestId(await mountCard(), 'notes').text()

    expect(notes).toContain('Google asks each member for')
    expect(notes).toContain('only in the personal space')
  })

  it('saves only the tools that changed', async () => {
    payload.value!.client = buildClient({
      toolRules: { google__gmail_read_thread: 'ask' },
    })

    const wrapper = await mountCard()

    await byTestId(wrapper, 'tools-gmail').trigger('click')

    const modeOf = (name: string, mode: string) => {
      return wrapper
        .find(`[data-tool-name="${name}"]`)
        .find(`[data-mode="${mode}"]`)
    }

    expect(modeOf('google__gmail_search', 'blocked').attributes('aria-label'))
      .toBe('Off')
    expect(wrapper.find('[data-tool-name="google__drive_search"]').exists())
      .toBe(false)
    await modeOf('google__gmail_search', 'blocked').trigger('click')
    await modeOf('google__gmail_read_thread', 'ask').trigger('click')
    expect(byTestId(wrapper, 'tools-status').text())
      .toBe('1 tool is not saved yet.')
    await byTestId(wrapper, 'tools-save').trigger('click')
    await flushPromises()

    expect(mocks.change).toHaveBeenCalledWith(
      '/services/gmail/tools', 'PUT', 'The tools were not saved',
      { tools: [{ name: 'google__gmail_search', rule: 'off' }] },
    )
  })

  it('says why nobody can use it', async () => {
    payload.value!.isGoogleOff = true

    const off = byTestId(await mountCard(), 'off')

    expect(off.find('a').attributes('href'))
      .toBe('/organizations/acme/features')

    payload.value!.isGoogleOff = false
    payload.value!.client = buildClient({ isRejected: true })
    expect(byTestId(await mountCard(), 'problem').exists()).toBe(true)
    payload.value!.client = buildClient()
    payload.value!.available = { drive: true, gmail: false, calendar: true }
    expect(byTestId(await mountCard(), 'unavailable-gmail').exists())
      .toBe(true)
  })

  it('locks everything while the organization cannot be used', async () => {
    payload.value!.client = buildClient()

    const wrapper = await mountCard('success', { canUse: false })

    expect(byTestId(wrapper, 'toggle-gmail').attributes('disabled'))
      .toBeDefined()
    expect(byTestId(wrapper, 'client-open').classes())
      .toContain('btn-disabled')
  })

  it('offers another try when it did not load', async () => {
    payload.value = null

    const wrapper = await mountCard('error')

    await wrapper.find('button').trigger('click')
    expect(mocks.refresh).toHaveBeenCalledOnce()
  })
})
