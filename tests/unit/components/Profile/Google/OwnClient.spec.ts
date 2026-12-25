import {
  mockComponent,
  mockNuxtImport,
  mountSuspended,
} from '@nuxt/test-utils/runtime'
import { enableAutoUnmount, flushPromises } from '@vue/test-utils'
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import { computed, reactive, ref } from 'vue'
import OwnClient from '../../../../../app/components/Profile/Google/OwnClient.vue'
import { GOOGLE_CALENDAR_ACCESS_NOTE } from '#shared/utils/google-calendar-tools'
import {
  GOOGLE_BYO_CAPABILITIES,
  getGoogleByoScopes,
} from '#shared/utils/google-byo'
import { GOOGLE_CONNECTORS_PATH } from '#shared/utils/google-connectors'
import { GOOGLE_SCOPES } from '#shared/utils/google-scopes'
import { GOOGLE_CONNECTION_SCOPES } from '~~/server/utils/google/client'
import type {
  GoogleByoConnectionStatus,
  GoogleConnectionStatusResponse,
  GoogleConnectionSummary,
} from '#shared/utils/google-connections'
import type { KeyGuidesCollectionItem } from '@nuxt/content'
import { withRouteDefaults } from '../../../../setup/helpers/mock-route'

mockComponent('ProfileKeysGuideVideoBox', () => {
  return {
    name: 'ProfileKeysGuideVideoBox',
    props: ['provider', 'video', 'label', 'open'],
    template: '<div class="video-box-stub" :data-src="video.src" '
      + ':data-label="label" :data-open="String(open)" />',
  }
})

enableAutoUnmount(afterEach)

const {
  fetchMock,
  refreshMock,
  confirmMock,
  navigateToMock,
  successMock,
  errorMock,
  infoMock,
  signOutMock,
} = vi.hoisted(() => ({
  fetchMock: vi.fn(),
  refreshMock: vi.fn(),
  confirmMock: vi.fn(),
  navigateToMock: vi.fn(),
  successMock: vi.fn(),
  errorMock: vi.fn(),
  infoMock: vi.fn(),
  signOutMock: vi.fn(),
}))

const statusData = ref<GoogleConnectionStatusResponse | null>(null)
const mockRoute = reactive<{ query: Record<string, unknown> }>({ query: {} })
const user = ref<{ twoFactorEnabled: boolean } | null>(null)
const session = ref<{ createdAt: Date } | null>(null)
const gmailFeature = ref<{ active: boolean }>({ active: true })
const calendarFeature = ref<{ active: boolean }>({ active: true })

mockNuxtImport('useFeature', () => {
  return (key: string) => {
    return computed(() => {
      if (key === 'google.gmail') {
        return gmailFeature.value
      }

      return key === 'google.calendar' ? calendarFeature.value : { active: false }
    })
  }
})

mockNuxtImport('useGoogleConnection', () => {
  return () => ({
    data: statusData,
    status: ref('success'),
    refresh: refreshMock,
  })
})
mockNuxtImport('$fetch', () => fetchMock)
mockNuxtImport('useConfirm', () => confirmMock)
mockNuxtImport('useAuth', () => {
  return () => ({ user, session, signOut: signOutMock })
})
mockNuxtImport('navigateTo', () => navigateToMock)
mockNuxtImport('useRoute', () => () => withRouteDefaults(mockRoute))
mockNuxtImport('useSuccessMessage', () => successMock)
mockNuxtImport('useErrorMessage', () => errorMock)
mockNuxtImport('useInfoMessage', () => infoMock)

const REDIRECT_URI = 'https://besidka.com/api/v1/google/byo/callback'
const CLIENT_ID = 'owner-test-client-abcd.apps.googleusercontent.com'
const CLIENT_SECRET = 'test-owner-secret-value-0123456789'

function connection(
  patch: Partial<GoogleConnectionSummary> = {},
): GoogleConnectionSummary {
  return {
    clientMode: 'byo',
    status: 'active',
    email: 'owner@example.test',
    capabilities: ['identity', 'drive-read'],
    connectedAt: '2026-11-22T12:00:00.000Z',
    ...patch,
  }
}

function setByo(byo: Partial<GoogleByoConnectionStatus> | null) {
  statusData.value = {
    connection: null,
    canConnect: true,
    dedicatedClient: true,
    byo: byo
      ? {
        canManage: true,
        redirectUri: REDIRECT_URI,
        hasClient: false,
        connection: null,
        ...byo,
      }
      : null,
  }
}

function linkTarget(link: {
  attributes: (name: string) => string | undefined
}) {
  return link.attributes('href') ?? link.attributes('to')
}

async function mountOwnClient() {
  const wrapper = await mountSuspended(OwnClient, { attachTo: document.body })

  await flushPromises()

  return wrapper
}

describe('Profile/Google/OwnClient', () => {
  beforeEach(() => {
    setByo({})
    user.value = { twoFactorEnabled: false }
    session.value = { createdAt: new Date(0) }
    signOutMock.mockReset()
    mockRoute.query = {}
    gmailFeature.value = { active: true }
    calendarFeature.value = { active: false }

    for (const mock of [
      fetchMock,
      refreshMock,
      confirmMock,
      navigateToMock,
      successMock,
      errorMock,
      infoMock,
    ]) {
      mock.mockReset()
    }
  })

  it('renders nothing without the own client in the status', async () => {
    setByo(null)

    const wrapper = await mountOwnClient()

    expect(wrapper.find('[data-testid="google-byo"]').exists()).toBe(false)
  })

  it('shows the Google Limited Use statement', async () => {
    const wrapper = await mountOwnClient()

    expect(wrapper.findAll('[data-testid="google-limited-use"]'))
      .toHaveLength(1)
  })

  it('says the project is the user\'s own, links the legal sections and '
    + 'shows the redirect URI to copy', async () => {
    const writeText = vi.fn(async () => {})

    vi.stubGlobal('navigator', { ...navigator, clipboard: { writeText } })

    const wrapper = await mountOwnClient()
    const explainer = wrapper.get('[data-testid="google-byo-explainer"]')

    expect(explainer.text()).not.toContain('owner of this Besidka')
    expect(explainer.text()).toContain('your own Google Cloud')
    expect(explainer.text()).toContain('Google\'s terms apply to you')
    expect(explainer.text()).toContain('verification status')
    expect(linkTarget(wrapper.get('[data-testid="google-byo-privacy-link"]')))
      .toBe('/privacy-policy#google-drive-gmail-and-calendar')
    expect(linkTarget(wrapper.get('[data-testid="google-byo-terms-link"]')))
      .toBe('/terms-of-use#google-drive-gmail-and-calendar')
    expect(wrapper.get('[data-testid="google-byo-redirect-uri"]').text())
      .toBe(REDIRECT_URI)

    await wrapper.get('[data-testid="google-byo-copy-redirect"]')
      .trigger('click')
    await flushPromises()

    expect(writeText).toHaveBeenCalledWith(REDIRECT_URI)
    expect(wrapper.get('[data-testid="google-byo-announcement"]').text())
      .toBe('Redirect URI copied.')
    vi.unstubAllGlobals()
  })

  describe('saving over a stored client', () => {
    const REPLACE_SUBTITLE = 'Saving a new client disconnects Gmail, '
      + 'Calendar and Drive on your own client and resets Always allow. You '
      + 'will need to reconnect them. If this is the same client you saved '
      + 'before, nothing changes.'

    async function submitClient(
      wrapper: Awaited<ReturnType<typeof mountOwnClient>>,
    ) {
      await wrapper.get('[data-testid="google-byo-client-id"]')
        .setValue(CLIENT_ID)
      await wrapper.get('[data-testid="google-byo-client-secret"]')
        .setValue(CLIENT_SECRET)
      await wrapper.get('[data-testid="google-byo-acknowledge"]')
        .setValue(true)
      await wrapper.get('[data-testid="google-byo-client-form"]')
        .trigger('submit')
      await flushPromises()
    }

    it('asks first when a client is already stored', async () => {
      setByo({ hasClient: true })
      confirmMock.mockResolvedValue(null)

      const wrapper = await mountOwnClient()

      await submitClient(wrapper)

      expect(confirmMock).toHaveBeenCalledTimes(1)
      expect(confirmMock).toHaveBeenCalledWith(expect.objectContaining({
        subtitle: REPLACE_SUBTITLE,
        actions: ['Save and disconnect'],
        labelDecline: 'Cancel',
      }))
    })

    it('does not call the save route when the user cancels', async () => {
      setByo({ hasClient: true })
      confirmMock.mockResolvedValue(null)

      const wrapper = await mountOwnClient()

      await submitClient(wrapper)

      expect(fetchMock).not.toHaveBeenCalled()
      expect((wrapper.get('[data-testid="google-byo-client-id"]')
        .element as HTMLInputElement).value).toBe(CLIENT_ID)
    })

    it('saves after the user confirms', async () => {
      setByo({ hasClient: true })
      confirmMock.mockResolvedValue({
        label: 'Save and disconnect',
        index: 0,
      })
      fetchMock.mockResolvedValue({ saved: true, connectionEnded: false })

      const wrapper = await mountOwnClient()

      await submitClient(wrapper)

      expect(fetchMock).toHaveBeenCalledWith(
        '/api/v1/profiles/keys/google-oauth-client',
        expect.objectContaining({ method: 'POST' }),
      )
    })

    it('asks nothing on the first save', async () => {
      setByo({ hasClient: false })
      fetchMock.mockResolvedValue({ saved: true, connectionEnded: false })

      const wrapper = await mountOwnClient()

      await submitClient(wrapper)

      expect(confirmMock).not.toHaveBeenCalled()
      expect(fetchMock).toHaveBeenCalledTimes(1)
    })

    it('says to reconnect on the Connectors page after a save that ended '
      + 'the connection', async () => {
      setByo({
        hasClient: true,
        connection: connection({ status: 'active' }),
      })
      confirmMock.mockResolvedValue({
        label: 'Save and disconnect',
        index: 0,
      })
      fetchMock.mockImplementation(async () => {
        setByo({ hasClient: true, connection: null })

        return { saved: true, connectionEnded: true }
      })

      const wrapper = await mountOwnClient()

      expect(wrapper.find('[data-testid="google-byo-next-step"]').exists())
        .toBe(false)

      await submitClient(wrapper)

      expect(refreshMock).toHaveBeenCalled()
      expect(wrapper.get('[data-testid="google-byo-next-step"]')
        .text().replace(/\s+/g, ' '))
        .toBe(
          'Saved. Reconnect Gmail, Calendar and Drive on the Connectors page.',
        )
      expect(linkTarget(wrapper.get(
        '[data-testid="google-byo-next-step-link"]',
      ))).toBe(GOOGLE_CONNECTORS_PATH)
    })
  })

  describe('the connection badge', () => {
    const STATUS = '[data-testid="google-byo-status"]'

    it('shows nothing before a client is saved', async () => {
      setByo({ hasClient: false })

      const wrapper = await mountOwnClient()

      expect(wrapper.find(STATUS).exists()).toBe(false)
    })

    it('says Not connected when a client is stored without a connection',
      async () => {
        setByo({ hasClient: true })

        const wrapper = await mountOwnClient()

        expect(wrapper.get(STATUS).text()).toBe('Not connected')
        expect(wrapper.get('[data-testid="google-byo-next-step"]')
          .text().replace(/\s+/g, ' '))
          .toBe(
            'Saved. Connect Gmail, Calendar and Drive on the Connectors page.',
          )
      })

    it('says the connections need reconnecting, not the client',
      async () => {
        setByo({
          hasClient: true,
          connection: connection({ status: 'needs_reauth' }),
        })

        const wrapper = await mountOwnClient()

        expect(wrapper.get(STATUS).text())
          .toBe('Connections need reconnecting')
        expect(wrapper.get('[data-testid="google-byo-next-step"]')
          .text().replace(/\s+/g, ' '))
          .toBe(
            'Saved. Reconnect Gmail, Calendar and Drive on the Connectors '
            + 'page.',
          )
      })

    it('says Connected and shows no next step while the connection is '
      + 'active', async () => {
      setByo({ hasClient: true, connection: connection() })

      const wrapper = await mountOwnClient()

      expect(wrapper.get(STATUS).text()).toBe('Connected')
      expect(wrapper.find('[data-testid="google-byo-next-step"]').exists())
        .toBe(false)
    })
  })

  describe('the redirect address note', () => {
    it('sits above Connect with the exact address and a copy button',
      async () => {
        const writeText = vi.fn(async () => {})

        vi.stubGlobal('navigator', { ...navigator, clipboard: { writeText } })
        setByo({ hasClient: true })

        const wrapper = await mountOwnClient()
        const note = wrapper.get('[data-testid="google-redirect-note"]')

        expect(note.get('[data-testid="google-redirect-note-text"]').text()
          .replace(/\s+/g, ' '))
          .toBe(
            'Google must know this address. If Google shows '
            + 'redirect_uri_mismatch, add it to your own Google client\'s '
            + 'Authorized redirect URIs.',
          )
        expect(note.get('[data-testid="google-redirect-note-uri"]').text())
          .toBe(REDIRECT_URI)

        const html = wrapper.html()

        expect(html.indexOf('google-redirect-note"'))
          .toBeLessThan(html.indexOf('data-testid="google-byo-connect"'))

        await note.get('[data-testid="google-redirect-note-copy"]')
          .trigger('click')
        await flushPromises()

        expect(writeText).toHaveBeenCalledWith(REDIRECT_URI)
        vi.unstubAllGlobals()
      })

    it('is not shown without a saved client', async () => {
      setByo({ hasClient: false })

      const wrapper = await mountOwnClient()

      expect(wrapper.find('[data-testid="google-redirect-note"]').exists())
        .toBe(false)
    })
  })

  it('offers no capabilities until a client is saved', async () => {
    const wrapper = await mountOwnClient()

    expect(wrapper.find('[data-testid="google-byo-capabilities-form"]')
      .exists()).toBe(false)
    expect(wrapper.find('[data-testid="google-byo-delete"]').exists())
      .toBe(false)
  })

  it('saves the client, then clears both fields', async () => {
    fetchMock.mockResolvedValue({ saved: true, connectionEnded: false })

    const wrapper = await mountOwnClient()
    const secret = wrapper.get('[data-testid="google-byo-client-secret"]')

    expect((secret.element as HTMLInputElement).type).toBe('password')
    expect((secret.element as HTMLInputElement).value).toBe('')
    expect(secret.attributes('autocomplete')).toBe('new-password')

    await wrapper.get('[data-testid="google-byo-client-id"]')
      .setValue(CLIENT_ID)
    await secret.setValue(CLIENT_SECRET)
    await wrapper.get('[data-testid="google-byo-acknowledge"]').setValue(true)
    await wrapper.get('[data-testid="google-byo-client-form"]')
      .trigger('submit')
    await flushPromises()

    expect(fetchMock).toHaveBeenCalledWith(
      '/api/v1/profiles/keys/google-oauth-client',
      {
        method: 'POST',
        body: {
          clientId: CLIENT_ID,
          clientSecret: CLIENT_SECRET,
          acknowledged: true,
        },
      },
    )
    expect(refreshMock).toHaveBeenCalled()
    expect((secret.element as HTMLInputElement).value).toBe('')
    expect((wrapper.get('[data-testid="google-byo-acknowledge"]')
      .element as HTMLInputElement).checked).toBe(false)
    expect(successMock).toHaveBeenCalledWith(
      'Google OAuth client saved',
      undefined,
    )
  })

  it('asks the user to confirm the project is theirs before Save', async () => {
    const wrapper = await mountOwnClient()
    const label = wrapper.get('[data-testid="google-byo-acknowledge-label"]')
    const checkbox = wrapper.get('[data-testid="google-byo-acknowledge"]')

    expect(label.text()).toContain(
      'This Google Cloud project is mine. Only I use it (and at most a few '
      + 'people I know), and I accepted Google\'s',
    )
    const termsLink = wrapper
      .get('[data-testid="google-byo-acknowledge-terms-link"]')
    const policyLink = wrapper
      .get('[data-testid="google-byo-acknowledge-policy-link"]')

    expect(linkTarget(termsLink)).toBe('https://developers.google.com/terms')
    expect(linkTarget(policyLink)).toBe(
      'https://developers.google.com/terms/api-services-user-data-policy',
    )

    for (const link of [termsLink, policyLink]) {
      expect(link.attributes('target')).toBe('_blank')
      expect(link.attributes('rel')).toBe('noopener noreferrer')
    }
    expect((checkbox.element as HTMLInputElement).checked).toBe(false)

    await wrapper.get('[data-testid="google-byo-client-id"]')
      .setValue(CLIENT_ID)
    await wrapper.get('[data-testid="google-byo-client-secret"]')
      .setValue(CLIENT_SECRET)

    expect(wrapper.get('[data-testid="google-byo-save"]').classes())
      .toContain('btn-disabled')

    await wrapper.get('[data-testid="google-byo-client-form"]')
      .trigger('submit')
    await flushPromises()

    expect(fetchMock).not.toHaveBeenCalled()
    expect(wrapper.get('[data-testid="google-byo-save-error"]').text())
      .toContain('confirm that the project is yours')

    await checkbox.setValue(true)

    expect(wrapper.get('[data-testid="google-byo-save"]').classes())
      .not.toContain('btn-disabled')
  })

  it('keeps Save disabled for an invalid client id', async () => {
    const wrapper = await mountOwnClient()

    await wrapper.get('[data-testid="google-byo-client-id"]')
      .setValue('not-a-client-id')
    await wrapper.get('[data-testid="google-byo-client-secret"]')
      .setValue(CLIENT_SECRET)

    expect(wrapper.get('[data-testid="google-byo-save"]').classes())
      .toContain('btn-disabled')
  })

  it('shows the server\'s refusal in an alert', async () => {
    fetchMock.mockRejectedValue(Object.assign(new Error('Not saved'), {
      data: {
        message: 'This is not a Google OAuth client id',
        why: 'A client id ends with .apps.googleusercontent.com',
      },
    }))

    const wrapper = await mountOwnClient()

    await wrapper.get('[data-testid="google-byo-client-id"]')
      .setValue(CLIENT_ID)
    await wrapper.get('[data-testid="google-byo-client-secret"]')
      .setValue(CLIENT_SECRET)
    await wrapper.get('[data-testid="google-byo-acknowledge"]').setValue(true)
    await wrapper.get('[data-testid="google-byo-client-form"]')
      .trigger('submit')
    await flushPromises()

    const alert = wrapper.get('[data-testid="google-byo-save-error"]')

    expect(alert.attributes('role')).toBe('alert')
    expect(alert.text()).not.toContain(CLIENT_SECRET)
  })

  async function fillClient(wrapper: Awaited<
    ReturnType<typeof mountOwnClient>
  >) {
    await wrapper.get('[data-testid="google-byo-client-id"]')
      .setValue(CLIENT_ID)
    await wrapper.get('[data-testid="google-byo-client-secret"]')
      .setValue(CLIENT_SECRET)
    await wrapper.get('[data-testid="google-byo-acknowledge"]').setValue(true)
  }

  it('says that a new sign-in is needed once the form is used after an old '
    + 'one', async () => {
    const wrapper = await mountOwnClient()
    const notice = '[data-testid="google-byo-sign-in-notice"]'

    expect(wrapper.find(notice).exists()).toBe(false)

    await wrapper.get('[data-testid="google-byo-client-id"]').setValue('1')

    expect(wrapper.get(notice).text()).toContain('from the last 10 minutes')

    await wrapper.get('[data-testid="google-byo-sign-in-again"]')
      .trigger('click')
    await flushPromises()

    expect(signOutMock).toHaveBeenCalledWith({
      redirectTo: '/signin?next=%2Fprofile%2Fkeys%3Ftab%3Dgoogle',
    })
  })

  it('shows no sign-in notice after a recent sign-in', async () => {
    session.value = { createdAt: new Date() }

    const wrapper = await mountOwnClient()

    await fillClient(wrapper)

    expect(wrapper.find('[data-testid="google-byo-sign-in-notice"]').exists())
      .toBe(false)
  })

  it('opens the sign-in dialog when the server refuses the save or the '
    + 'connect for an old sign-in', async () => {
    setByo({ hasClient: true })
    confirmMock.mockResolvedValueOnce({ label: 'Save', index: 0 })
    confirmMock.mockResolvedValue(null)
    fetchMock.mockRejectedValue(Object.assign(new Error('Refused'), {
      data: {
        message: 'Sign in again to continue',
        data: { code: 'recent_sign_in_required' },
      },
    }))

    const wrapper = await mountOwnClient()

    await fillClient(wrapper)
    await wrapper.get('[data-testid="google-byo-client-form"]')
      .trigger('submit')
    await flushPromises()

    expect(confirmMock).toHaveBeenLastCalledWith(
      expect.objectContaining({ actions: ['Sign in again'] }),
    )
    expect(wrapper.find('[data-testid="google-byo-save-error"]').exists())
      .toBe(false)

    confirmMock.mockClear()
    await wrapper.get('[data-testid="google-byo-capability-gmail-read"]')
      .setValue(true)
    await wrapper.get('[data-testid="google-byo-connect"]').trigger('click')
    await flushPromises()

    expect(confirmMock).toHaveBeenCalledTimes(1)
    expect(errorMock).not.toHaveBeenCalled()
    expect(wrapper.get('[data-testid="google-byo-connect"]').classes())
      .not.toContain('btn-disabled')
  })

  it('suggests two-factor authentication only while it is off', async () => {
    const nudge = '[data-testid="google-byo-two-factor-nudge"]'
    const wrapper = await mountOwnClient()

    expect(wrapper.get(nudge).text())
      .toContain('Turn on two-factor authentication')
    expect(linkTarget(
      wrapper.getComponent('[data-testid="google-byo-two-factor-link"]'),
    )).toBe('/profile/security')

    user.value = { twoFactorEnabled: true }
    await flushPromises()

    expect(wrapper.find(nudge).exists()).toBe(false)
  })

  it('says a client is saved and never shows it', async () => {
    setByo({ hasClient: true })

    const wrapper = await mountOwnClient()

    expect(wrapper.get('[data-testid="google-byo-client-saved"]').text())
      .toContain('A client is saved')
    expect(wrapper.html()).not.toContain(CLIENT_SECRET)
    expect(wrapper.html()).not.toContain(CLIENT_ID)
  })

  it('connects with only the ticked capabilities', async () => {
    calendarFeature.value = { active: true }
    setByo({ hasClient: true })
    fetchMock.mockResolvedValue({
      authorizationUrl: 'https://accounts.google.com/o/oauth2/v2/auth?x=1',
    })

    const wrapper = await mountOwnClient()
    const ids = ['drive-read', 'gmail-read', 'gmail-compose', 'calendar']

    for (const id of ids) {
      const checkbox = wrapper.get(
        `[data-testid="google-byo-capability-${id}"]`,
      )

      expect((checkbox.element as HTMLInputElement).checked).toBe(false)
    }

    expect(wrapper.get('[data-testid="google-byo-connect"]').classes())
      .toContain('btn-disabled')

    await wrapper.get('[data-testid="google-byo-capability-gmail-read"]')
      .setValue(true)
    await wrapper.get('[data-testid="google-byo-connect"]').trigger('click')
    await flushPromises()

    expect(fetchMock).toHaveBeenCalledWith('/api/v1/google/byo/start', {
      method: 'POST',
      body: {
        capabilities: ['gmail-read'],
        returnTo: '/profile/keys?tab=google',
      },
    })
    expect(navigateToMock).toHaveBeenCalledWith(
      'https://accounts.google.com/o/oauth2/v2/auth?x=1',
      { external: true },
    )
  })

  it('says the sensitive information consent covers Google data before '
    + 'Connect', async () => {
    setByo({ hasClient: true })

    const wrapper = await mountOwnClient()
    const html = wrapper.html()

    expect(wrapper.get('[data-testid="google-byo-sensitive-note"]').text())
      .toBe(
        'The consent you gave for sensitive information in your chats also '
        + 'covers sensitive information that comes from your Google account.',
      )
    expect(html.indexOf('google-byo-sensitive-note'))
      .toBeLessThan(html.indexOf('google-byo-connect'))
  })

  it('says what each access is for and what gmail.compose allows', async () => {
    calendarFeature.value = { active: true }
    setByo({ hasClient: true })

    const wrapper = await mountOwnClient()
    const text = wrapper
      .get('[data-testid="google-byo-capabilities-form"]')
      .text()

    expect(text).toContain('search and read your mail when you allow it')
    expect(text).toContain('search your files and read the ones it finds')
    expect(text).toContain('Google Calendar access lets it list events, '
      + 'check when you are busy and create one event you approve')
    expect(text).toContain('It adds no guests and sends no email')
    expect(text).toContain('creates events on calendars you own')
    expect(text).toContain('reads your free and busy time')
    expect(text).toContain('gmail.compose permission technically also '
      + 'allows sending mail')
    expect(text).toContain('it has no code that sends mail')
  })

  it('repeats what gmail.compose allows once it is granted', async () => {
    setByo({
      hasClient: true,
      connection: connection({
        capabilities: ['identity', 'gmail-read', 'gmail-compose'],
      }),
    })

    const wrapper = await mountOwnClient()

    expect(wrapper.get('[data-testid="google-byo-compose-note"]').text())
      .toContain('Besidka only ever creates drafts')
  })

  it('names no Gmail tool while Gmail is off in Labs', async () => {
    gmailFeature.value = { active: false }
    setByo({ hasClient: true, connection: connection() })

    const wrapper = await mountOwnClient()
    const hint = wrapper.get('[data-testid="google-byo-tools-hint"]').text()

    expect(hint).not.toContain('Gmail')
    expect(hint).toContain('read the files it found')

    const missing = wrapper.get('[data-testid="google-byo-missing-tools"]')

    expect(missing.text()).not.toContain('Gmail')
    expect(missing.text()).toContain('Changing files needs Change files '
      + 'access.')
    expect(missing.text()).not.toContain('Drive read access)')
  })

  it('shows no Change files note to an owner without Drive read access',
    async () => {
      setByo({
        hasClient: true,
        connection: connection({ capabilities: ['identity'] }),
      })

      const wrapper = await mountOwnClient()
      const missing = wrapper.get('[data-testid="google-byo-missing-tools"]')

      expect(missing.text()).not.toContain('Changing files')
      expect(missing.text()).toContain('Searching Google Drive')
    })

  it('offers no Calendar access and names no Calendar tool while Calendar is '
    + 'off in Labs', async () => {
    setByo({ hasClient: true })

    const wrapper = await mountOwnClient()

    expect(wrapper.find('[data-testid="google-byo-capability-calendar"]')
      .exists()).toBe(false)
    expect(wrapper.get('[data-testid="google-byo-capabilities-form"]').text())
      .not.toContain('Your Google Calendar events')

    setByo({ hasClient: true, connection: connection() })

    const connected = await mountOwnClient()

    expect(connected.get('[data-testid="google-byo-tools-hint"]').text())
      .not.toContain('Calendar')
    expect(connected.get('[data-testid="google-byo-missing-tools"]').text())
      .not.toContain('Calendar')
  })

  it('offers Calendar access with what its two permissions allow while '
    + 'Calendar is on in Labs', async () => {
    calendarFeature.value = { active: true }
    setByo({ hasClient: true })

    const wrapper = await mountOwnClient()
    const option = wrapper.get('[data-testid="google-byo-capabilities-form"]')

    expect(wrapper.find('[data-testid="google-byo-capability-calendar"]')
      .exists()).toBe(true)
    expect(option.text()).toContain('Your Google Calendar events')
    expect(option.text()).toContain('two narrow permissions')
    expect(option.text()).toContain('It adds no guests and sends no email')
    expect(option.text()).not.toContain('Google Calendar turned on in Labs')
  })

  it('points an owner without the Calendar opt-in to Labs, as it does for '
    + 'Gmail', async () => {
    calendarFeature.value = { active: false }
    setByo({ hasClient: true })

    const wrapper = await mountOwnClient()
    const form = wrapper.get('[data-testid="google-byo-capabilities-form"]')

    expect(form.text()).toContain(
      'Google Calendar tools need Google Calendar turned on in Labs',
    )
    expect(form.text()).toContain('Gmail tools need Gmail turned on in Labs')
    expect(wrapper.find('[data-testid="google-byo-capability-calendar"]')
      .exists()).toBe(false)
  })

  it('keeps every sentence of the Calendar access note short', () => {
    for (const sentence of GOOGLE_CALENDAR_ACCESS_NOTE.split(/(?<=\.)\s+/)) {
      expect(sentence.split(/\s+/).length).toBeLessThanOrEqual(20)
    }
  })

  it('says listing and creating work when only the events permission was '
    + 'granted', async () => {
    calendarFeature.value = { active: true }
    setByo({
      hasClient: true,
      connection: connection({ partialCalendar: 'events' }),
    })

    const wrapper = await mountOwnClient()
    const note = wrapper.get('[data-testid="google-byo-missing-tools"]').text()

    expect(note).toContain('Listing and creating Google Calendar events work')
    expect(note).toContain('Checking when you are busy needs the second')
    expect(note).not.toContain('needs Google Calendar access')
  })

  it('says free and busy works when only that permission was granted',
    async () => {
      calendarFeature.value = { active: true }
      setByo({
        hasClient: true,
        connection: connection({ partialCalendar: 'free-busy' }),
      })

      const wrapper = await mountOwnClient()
      const note = wrapper
        .get('[data-testid="google-byo-missing-tools"]')
        .text()

      expect(note).toContain('Checking when you are busy works')
      expect(note).toContain('needs the other Google Calendar permission')
    })

  it('shows the official Calendar mark on the Calendar row only, with no '
    + 'color class or opacity', async () => {
    calendarFeature.value = { active: true }
    setByo({ hasClient: true })

    const wrapper = await mountOwnClient()
    const mark = wrapper.get('[data-testid="google-byo-capability-calendar-icon"]')

    expect(mark.classes()).toContain('i-google-brand:calendar')
    expect(mark.classes().some(name => /^(text|opacity|fill)-/.test(name)))
      .toBe(false)
    expect(wrapper.find('[data-testid="google-byo-capability-gmail-read-icon"]')
      .exists()).toBe(false)
  })

  it('lists the Calendar tools in the hint and a note when Calendar access '
    + 'was not granted', async () => {
    calendarFeature.value = { active: true }
    setByo({ hasClient: true, connection: connection() })

    const wrapper = await mountOwnClient()

    expect(wrapper.get('[data-testid="google-byo-tools-hint"]').text())
      .toContain('invites nobody and sends no email')
    expect(wrapper.get('[data-testid="google-byo-missing-tools"]').text())
      .toContain('needs Google Calendar access')
  })

  it('never asks for Calendar when it is off in Labs, even if it was '
    + 'granted before', async () => {
    setByo({
      hasClient: true,
      connection: connection({
        capabilities: ['identity', 'drive-read', 'calendar'],
      }),
    })
    fetchMock.mockResolvedValue({
      authorizationUrl: 'https://accounts.google.com/o/oauth2/v2/auth?z=3',
    })

    const wrapper = await mountOwnClient()

    await wrapper.get('[data-testid="google-byo-capability-gmail-read"]')
      .setValue(true)
    await wrapper.get('[data-testid="google-byo-connect"]').trigger('click')
    await flushPromises()

    expect(fetchMock).toHaveBeenCalledWith('/api/v1/google/byo/start', {
      method: 'POST',
      body: {
        capabilities: ['drive-read', 'gmail-read'],
        returnTo: '/profile/keys?tab=google',
      },
    })
  })

  it('tells a connected owner where the tools work and which are off for '
    + 'missing access', async () => {
    setByo({ hasClient: true, connection: connection() })

    const wrapper = await mountOwnClient()
    const hint = wrapper
      .get('[data-testid="google-byo-missing-tools"]')
      .text()

    expect(wrapper.get('[data-testid="google-byo-tools-hint"]').text())
      .toContain('never send')
    expect(wrapper.get('[data-testid="google-byo-tools-hint"]').text())
      .toContain('gateway chat only after Google content is already in the chat')

    expect(hint).toContain('Searching and reading Gmail needs Gmail read')
    expect(hint).toContain('Writing Gmail drafts needs Gmail drafts access')
    expect(hint).not.toContain('Searching Google Drive')
  })

  it('shows no missing-tools hint when every tool has its access, or when '
    + 'the connection ended', async () => {
    setByo({
      hasClient: true,
      connection: connection({
        capabilities: [
          'identity',
          'drive-read',
          'drive-write',
          'gmail-read',
          'gmail-compose',
        ],
      }),
    })

    expect((await mountOwnClient())
      .find('[data-testid="google-byo-missing-tools"]').exists()).toBe(false)

    setByo({
      hasClient: true,
      connection: connection({ status: 'needs_reauth' }),
    })

    expect((await mountOwnClient())
      .find('[data-testid="google-byo-missing-tools"]').exists()).toBe(false)
  })

  it('shows the connected account and what Google granted', async () => {
    setByo({ hasClient: true, connection: connection() })

    const wrapper = await mountOwnClient()

    expect(wrapper.get('[data-testid="google-byo-status"]').text())
      .toBe('Connected')
    expect(wrapper.get('[data-testid="google-byo-email"]').text())
      .toBe('owner@example.test')
    expect(wrapper.get('[data-testid="google-byo-granted"]').text())
      .toContain('All your Google Drive files, read only')
  })

  it('lets a connected owner add a capability without disconnecting',
    async () => {
      calendarFeature.value = { active: true }
      setByo({ hasClient: true, connection: connection() })
      fetchMock.mockResolvedValue({
        authorizationUrl: 'https://accounts.google.com/o/oauth2/v2/auth?y=2',
      })

      const wrapper = await mountOwnClient()

      expect(wrapper.find('[data-testid="google-byo-capability-drive-read"]')
        .exists()).toBe(false)

      await wrapper.get('[data-testid="google-byo-capability-calendar"]')
        .setValue(true)

      const addAccess = wrapper.get('[data-testid="google-byo-connect"]')

      expect(addAccess.text()).toBe('Add access')

      await addAccess.trigger('click')
      await flushPromises()

      expect(fetchMock).toHaveBeenCalledWith('/api/v1/google/byo/start', {
        method: 'POST',
        body: {
          capabilities: ['drive-read', 'calendar'],
          returnTo: '/profile/keys?tab=google',
        },
      })
    })

  describe('the Change files checkbox', () => {
    const writeBox = '[data-testid="google-byo-capability-drive-write"]'
    const readBox = '[data-testid="google-byo-capability-drive-read"]'
    const lockedHint = '[data-testid="google-byo-capability-drive-write-locked"]'

    it('is nested under the read box and off until the read box is ticked',
      async () => {
        setByo({ hasClient: true })

        const wrapper = await mountOwnClient()
        const write = wrapper.get(writeBox)

        expect(write.attributes('disabled')).toBeDefined()
        expect((write.element as HTMLInputElement).checked).toBe(false)
        expect(wrapper.get(lockedHint).text())
          .toContain('Tick the read access first')
        expect(wrapper.get(writeBox).element.closest('label')?.classList)
          .toContain('ml-6')

        await wrapper.get(readBox).setValue(true)

        expect(wrapper.get(writeBox).attributes('disabled')).toBeUndefined()
        expect(wrapper.find(lockedHint).exists()).toBe(false)
      })

    it('says what it allows and that Besidka has no delete or share code',
      async () => {
        setByo({ hasClient: true })

        const text = (await mountOwnClient())
          .get('[data-testid="google-byo-capabilities-form"]')
          .text()

        expect(text).toContain('Change files in Google Drive')
        expect(text).toContain('Lets Besidka create files and folders, and '
          + 'rename and move files and folders you own, each time you '
          + 'approve, unless you set that tool to Always allow.')
        expect(text).not.toContain('will be added later')
        expect(text).toContain('Google\'s permission for this also allows '
          + 'deleting and sharing; Besidka has no code that deletes or '
          + 'shares.')
      })

    it('clears itself when the read box is unticked', async () => {
      setByo({ hasClient: true })

      const wrapper = await mountOwnClient()

      await wrapper.get(readBox).setValue(true)
      await wrapper.get(writeBox).setValue(true)
      await wrapper.get(readBox).setValue(false)

      expect((wrapper.get(writeBox).element as HTMLInputElement).checked)
        .toBe(false)
      expect(wrapper.get(writeBox).attributes('disabled')).toBeDefined()
    })

    it('connects with both capabilities in one request', async () => {
      setByo({ hasClient: true })
      fetchMock.mockResolvedValue({
        authorizationUrl: 'https://accounts.google.com/o/oauth2/v2/auth?z=3',
      })

      const wrapper = await mountOwnClient()

      await wrapper.get(readBox).setValue(true)
      await wrapper.get(writeBox).setValue(true)
      await wrapper.get('[data-testid="google-byo-connect"]')
        .trigger('click')
      await flushPromises()

      expect(fetchMock).toHaveBeenCalledWith('/api/v1/google/byo/start', {
        method: 'POST',
        body: {
          capabilities: ['drive-read', 'drive-write'],
          returnTo: '/profile/keys?tab=google',
        },
      })
    })

    it('is enabled in Add access when read access is already granted',
      async () => {
        setByo({ hasClient: true, connection: connection() })
        fetchMock.mockResolvedValue({
          authorizationUrl: 'https://accounts.google.com/o/oauth2/v2/auth?w=4',
        })

        const wrapper = await mountOwnClient()

        expect(wrapper.get(writeBox).attributes('disabled')).toBeUndefined()

        await wrapper.get(writeBox).setValue(true)
        await wrapper.get('[data-testid="google-byo-connect"]')
          .trigger('click')
        await flushPromises()

        expect(fetchMock).toHaveBeenCalledWith('/api/v1/google/byo/start', {
          method: 'POST',
          body: {
            capabilities: ['drive-read', 'drive-write'],
            returnTo: '/profile/keys?tab=google',
          },
        })
      })

    it('lists the grant and repeats the scope note once it is granted',
      async () => {
        setByo({
          hasClient: true,
          connection: connection({
            capabilities: ['identity', 'drive-read', 'drive-write'],
          }),
        })

        const wrapper = await mountOwnClient()

        expect(wrapper.get('[data-testid="google-byo-granted"]').text())
          .toContain('Change files in Google Drive')
        expect(wrapper.get('[data-testid="google-byo-drive-write-note"]')
          .text()).toContain('Besidka has no code that deletes or shares')
        expect(wrapper.find(writeBox).exists()).toBe(false)
      })

    it('tells what the model can do with the granted access and that it '
      + 'never deletes or shares', async () => {
      setByo({
        hasClient: true,
        connection: connection({
          capabilities: ['identity', 'drive-read', 'drive-write'],
        }),
      })

      const hint = (await mountOwnClient())
        .get('[data-testid="google-byo-tools-hint"]')
        .text()

      expect(hint).toContain('list your folders, create a file (a Google Doc '
        + 'from Markdown, a Google Sheet from CSV or a plain text file) or a '
        + 'folder in your own My Drive, and rename or move files and folders '
        + 'you own, after you approve each one, unless you set the tool to '
        + 'Always allow.')
      expect(hint).not.toContain('will be added later')
      expect(hint).toContain('It never deletes anything and never changes '
        + 'who can see a file.')
    })
  })

  it('disconnects the own client behind a confirmation', async () => {
    setByo({ hasClient: true, connection: connection() })
    confirmMock.mockResolvedValue({ label: 'Disconnect', index: 0 })
    fetchMock.mockResolvedValue({
      disconnected: true,
      revoked: true,
      filesDeleted: 0,
      filesPending: false,
    })

    const wrapper = await mountOwnClient()

    await wrapper.get('[data-testid="google-byo-disconnect"]').trigger('click')
    await flushPromises()

    expect(fetchMock).toHaveBeenCalledWith(
      '/api/v1/google/connections/disconnect',
      { method: 'POST', body: { clientMode: 'byo' } },
    )
    expect(wrapper.get('[data-testid="google-byo-announcement"]').text())
      .toBe('Google disconnected.')
    expect(document.activeElement?.id).toBe('google-byo-heading')
  })

  it('styles Disconnect and Delete client as error outline buttons', async () => {
    setByo({ hasClient: true, connection: connection() })

    const wrapper = await mountOwnClient()

    for (const testId of ['google-byo-disconnect', 'google-byo-delete']) {
      const button = wrapper.get(`[data-testid="${testId}"]`)

      expect(button.classes()).toEqual(
        expect.arrayContaining(['btn', 'btn-error', 'btn-outline']),
      )
    }
  })

  it('lays Delete and Save out like the provider key card', async () => {
    setByo({ hasClient: true })

    const wrapper = await mountOwnClient()
    const remove = wrapper.get('[data-testid="google-byo-delete"]')
    const save = wrapper.get('[data-testid="google-byo-save"]')
    const row = save.element.parentElement?.parentElement as HTMLElement

    expect(remove.classes()).toEqual(expect.arrayContaining([
      'btn',
      'btn-error',
      'btn-outline',
      'w-full',
    ]))
    expect(save.classes()).toEqual(expect.arrayContaining([
      'btn',
      'btn-primary',
      'w-full',
    ]))
    expect(save.classes()).not.toContain('btn-sm')
    expect(remove.element.parentElement?.parentElement).toBe(row)
    expect(row.className).toBe(
      'max-md:grid md:flex md:place-content-end gap-2',
    )
    expect(
      remove.element.compareDocumentPosition(save.element)
      & Node.DOCUMENT_POSITION_FOLLOWING,
    ).toBeTruthy()
    expect(remove.text()).toBe('Delete')
    expect(remove.attributes('aria-label')).toBe('Delete client')
    expect(save.text()).toBe('Save')
    expect(save.attributes('aria-label')).toBe('Save client')
    expect(remove.html()).toContain('trash')
    expect(save.html()).toContain('cloud-upload')
  })

  it('does nothing when the disconnect is canceled', async () => {
    setByo({ hasClient: true, connection: connection() })
    confirmMock.mockResolvedValue(null)

    const wrapper = await mountOwnClient()

    await wrapper.get('[data-testid="google-byo-disconnect"]').trigger('click')
    await flushPromises()

    expect(fetchMock).not.toHaveBeenCalled()
  })

  it('deletes the client behind a confirmation', async () => {
    setByo({ hasClient: true })
    confirmMock.mockResolvedValue({ label: 'Delete', index: 0 })
    fetchMock.mockResolvedValue({
      deleted: true,
      connectionEnded: false,
      revoked: false,
    })

    const wrapper = await mountOwnClient()

    await wrapper.get('[data-testid="google-byo-delete"]').trigger('click')
    await flushPromises()

    expect(confirmMock.mock.calls[0]![0].subtitle)
      .toContain('A connection made with this client ends first')
    expect(fetchMock).toHaveBeenCalledWith(
      '/api/v1/profiles/keys/google-oauth-client',
      { method: 'DELETE' },
    )
    expect(errorMock).not.toHaveBeenCalled()
  })

  it('says the own client is not available for the account and keeps only '
    + 'Disconnect for a user who can no longer manage it',
  async () => {
    setByo({
      canManage: false,
      redirectUri: null,
      connection: connection(),
    })

    const wrapper = await mountOwnClient()

    expect(wrapper.get('[data-testid="google-byo-not-available"]').text())
      .toContain('not available for your account')
    expect(wrapper.get('[data-testid="google-byo-not-available"]').text())
      .not.toContain('instance owner')
    expect(wrapper.find('[data-testid="google-byo-client-form"]').exists())
      .toBe(false)
    expect(wrapper.find('[data-testid="google-byo-redirect-uri"]').exists())
      .toBe(false)
    expect(wrapper.find('[data-testid="google-byo-disconnect"]').exists())
      .toBe(true)
    expect(wrapper.find('[data-testid="google-byo-delete"]').exists())
      .toBe(false)
    expect(wrapper.find('[data-testid="google-byo-connect"]').exists())
      .toBe(false)
  })

  it('lets a user who lost access delete the client they left behind', async () => {
    setByo({ canManage: false, redirectUri: null, hasClient: true })
    confirmMock.mockResolvedValue({ label: 'Delete', index: 0 })
    fetchMock.mockResolvedValue({
      deleted: true,
      connectionEnded: false,
      revoked: false,
    })

    const wrapper = await mountOwnClient()

    expect(wrapper.find('[data-testid="google-byo-client-form"]').exists())
      .toBe(false)
    expect(wrapper.find('[data-testid="google-byo-capabilities-form"]')
      .exists()).toBe(false)

    await wrapper.get('[data-testid="google-byo-delete"]').trigger('click')
    await flushPromises()

    expect(fetchMock).toHaveBeenCalledWith(
      '/api/v1/profiles/keys/google-oauth-client',
      { method: 'DELETE' },
    )
  })

  it('turns its own callback result into a toast and cleans the URL',
    async () => {
      mockRoute.query = { 'tab': 'google', 'google-byo': 'partial' }

      await mountOwnClient()

      expect(infoMock).toHaveBeenCalledWith(
        'Google granted only part of the access',
        'Only what Google granted is listed here.',
      )
      expect(refreshMock).toHaveBeenCalled()
      expect(navigateToMock).toHaveBeenCalledWith(
        { query: { tab: 'google' } },
        { replace: true },
      )
    })

  it('leaves the Drive card\'s callback result alone', async () => {
    mockRoute.query = { tab: 'google', google: 'connected' }

    await mountOwnClient()

    expect(successMock).not.toHaveBeenCalled()
    expect(navigateToMock).not.toHaveBeenCalled()
  })

  describe('reduced to the credential', () => {
    async function mountReduced() {
      const wrapper = await mountSuspended(OwnClient, {
        attachTo: document.body,
        props: { reduced: true },
      })

      await flushPromises()

      return wrapper
    }

    it('keeps the client form and points to the Connectors page', async () => {
      setByo({ hasClient: true })

      const wrapper = await mountReduced()

      expect(wrapper.find('[data-testid="google-byo-client-form"]').exists())
        .toBe(true)
      expect(wrapper.find('[data-testid="google-byo-delete"]').exists())
        .toBe(true)
      expect(wrapper.find('[data-testid="google-byo-connectors-line"]')
        .exists()).toBe(false)
      expect(wrapper.get('[data-testid="google-byo-next-step"]')
        .text().replace(/\s+/g, ' '))
        .toBe(
          'Saved. Connect Gmail, Calendar and Drive on the Connectors page.',
        )
    })

    it('keeps the plain Connectors line while the own client is connected',
      async () => {
        setByo({ hasClient: true, connection: connection() })

        const wrapper = await mountReduced()

        expect(wrapper.find('[data-testid="google-byo-next-step"]').exists())
          .toBe(false)
        expect(wrapper.get('[data-testid="google-byo-connectors-line"]')
          .text().replace(/\s+/g, ' '))
          .toBe(
            'Connect Gmail, Google Calendar and whole-Drive search on the '
            + 'Connectors page.',
          )
        const link = wrapper.get('[data-testid="google-byo-connectors-link"]')

        expect(link.attributes('href') ?? link.attributes('to'))
          .toBe('/chats/connectors')
      })

    it('moves the capability boxes, Connect and Disconnect to the entries',
      async () => {
        setByo({
          hasClient: true,
          connection: connection({ capabilities: ['identity', 'gmail-read'] }),
        })

        const wrapper = await mountReduced()

        expect(wrapper.find('[data-testid="google-byo-capabilities-form"]')
          .exists()).toBe(false)
        expect(wrapper.find('[data-testid="google-byo-connect"]').exists())
          .toBe(false)
        expect(wrapper.find('[data-testid="google-byo-disconnect"]').exists())
          .toBe(false)
        expect(wrapper.find('[data-testid="google-byo-email"]').exists())
          .toBe(false)
      })

    it('keeps Delete client and Disconnect for a user who lost access', async () => {
      setByo({
        canManage: false,
        redirectUri: null,
        hasClient: true,
        connection: connection(),
      })

      const wrapper = await mountReduced()

      expect(wrapper.find('[data-testid="google-byo-connectors-line"]')
        .exists()).toBe(false)
      expect(wrapper.find('[data-testid="google-byo-delete"]').exists())
        .toBe(true)
      expect(wrapper.find('[data-testid="google-byo-disconnect"]').exists())
        .toBe(true)
    })

    it('is the full card by default', async () => {
      setByo({ hasClient: true })

      const wrapper = await mountOwnClient()

      expect(wrapper.find('[data-testid="google-byo-connectors-line"]')
        .exists()).toBe(false)
      expect(wrapper.find('[data-testid="google-byo-capabilities-form"]')
        .exists()).toBe(true)
    })
  })

  describe('setup guide', () => {
    const SCOPE_URL_PATTERN = /https:\/\/www\.googleapis\.com\/auth\/[a-z.]+|openid/g

    async function mountReduced() {
      const wrapper = await mountSuspended(OwnClient, {
        props: { reduced: true },
        attachTo: document.body,
      })

      await flushPromises()

      return wrapper
    }

    it('sits at the bottom of the card, after the actions row', async () => {
      setByo({ hasClient: true })

      const wrapper = await mountOwnClient()
      const guide = wrapper.get('[data-testid="google-byo-guide"]')
      const save = wrapper.get('[data-testid="google-byo-save"]')
      const section = wrapper.get('[data-testid="google-byo"]')

      expect(
        save.element.compareDocumentPosition(guide.element)
        & Node.DOCUMENT_POSITION_FOLLOWING,
      ).toBeTruthy()
      expect(section.element.lastElementChild).toBe(guide.element)
    })

    it('sits after the actions row in the reduced card too', async () => {
      const wrapper = await mountReduced()
      const guide = wrapper.get('[data-testid="google-byo-guide"]')
      const save = wrapper.get('[data-testid="google-byo-save"]')

      expect(
        save.element.compareDocumentPosition(guide.element)
        & Node.DOCUMENT_POSITION_FOLLOWING,
      ).toBeTruthy()
      expect(wrapper.get('[data-testid="google-byo"]').element.lastElementChild)
        .toBe(guide.element)
    })

    it('is collapsed by default with a clear summary line', async () => {
      const wrapper = await mountOwnClient()
      const guide = wrapper.get('[data-testid="google-byo-guide"]')
      const summary = wrapper.get('[data-testid="google-byo-guide-summary"]')

      expect(guide.element.tagName).toBe('DETAILS')
      expect((guide.element as HTMLDetailsElement).open).toBe(false)
      expect(guide.attributes('open')).toBeUndefined()
      expect(summary.element.tagName).toBe('SUMMARY')
      expect(summary.text()).toBe('How to set up your own Google client')
    })

    it('shows the guide video only when the page passes the document',
      async () => {
        const wrapper = await mountOwnClient()

        expect(wrapper.find('.video-box-stub').exists()).toBe(false)

        await wrapper.setProps({
          guide: {
            provider: 'google-oauth-client',
            video: {
              src: '/videos/key-guide-google-oauth-client.mp4',
              poster: '/key-guides/google-oauth-client.webp',
              alt: 'Screen recording of the Google Cloud console',
            },
          } as KeyGuidesCollectionItem,
        })

        const video = wrapper.get(
          '[data-testid="google-byo-guide"] .video-box-stub',
        )

        expect(video.attributes('data-src'))
          .toBe('/videos/key-guide-google-oauth-client.mp4')
        expect(video.attributes('data-label'))
          .toBe('Screen recording of the Google Cloud console')
        expect(video.attributes('data-open')).toBe('false')

        const guide = wrapper.get('[data-testid="google-byo-guide"]')

        ;(guide.element as HTMLDetailsElement).open = true
        await guide.trigger('toggle')

        expect(video.attributes('data-open')).toBe('true')
      })

    it('expands to the steps and the failure list', async () => {
      const wrapper = await mountOwnClient()
      const guide = wrapper.get('[data-testid="google-byo-guide"]')

      expect(guide.get('[data-testid="google-byo-guide-page-link"]').html())
        .toContain('/guides/google-oauth-client')

      ;(guide.element as HTMLDetailsElement).open = true
      await flushPromises()

      expect((guide.element as HTMLDetailsElement).open).toBe(true)
      expect(guide.findAll(
        '[data-testid="google-byo-guide-steps"] > li',
      )).toHaveLength(7)
      expect(guide.get('[data-testid="google-byo-guide-warning"]').text())
        .toContain('every 7 days')
      expect(guide.get('[data-testid="google-byo-guide-failures"]').text())
        .toContain('The Gmail API is not turned on')
    })

    it('explains how to continue past the unverified app screen', async () => {
      const wrapper = await mountOwnClient()
      const steps = wrapper
        .get('[data-testid="google-byo-guide-unverified-steps"]')
        .text()

      expect(steps).toContain('developer email')
      expect(steps).toContain('consent screen')
      expect(steps).toContain('Advanced')
      expect(steps).toContain('(unsafe)')
      expect(steps).toContain('Continue')
      expect(steps).toContain('Back to Safety cancels')
    })

    it('names redirect_uri_mismatch as its own failure entry', async () => {
      const wrapper = await mountOwnClient()
      const entry = wrapper
        .get('[data-testid="google-byo-guide-redirect-mismatch"]')
        .text()
      const failures = wrapper
        .get('[data-testid="google-byo-guide-failures"]')
        .text()

      expect(entry).toContain('redirect_uri_mismatch')
      expect(entry).toContain('does not match an authorized redirect URI')
      expect(entry).toContain('scheme, host, path, no trailing slash')
      expect(entry).toContain('one entry for each host')
      expect(entry).toContain('about 5 minutes to a few hours')
      expect(failures).toContain('Google could not be connected')
    })

    it('recommends Personal mode and keeps the External path as an '
      + 'alternative', async () => {
      const wrapper = await mountOwnClient()
      const personal = wrapper
        .get('[data-testid="google-byo-guide-personal"]')
        .text()
      const project = wrapper
        .get('[data-testid="google-byo-guide-project"]')
        .text()
      const personalLink = wrapper
        .get('[data-testid="google-byo-guide-personal-link"]')
      const helpLink = wrapper
        .get('[data-testid="google-byo-guide-personal-help-link"]')
      const warning = wrapper
        .get('[data-testid="google-byo-guide-warning"]')
        .text()

      expect(project).toContain('Recommended: a project in Personal mode')
      expect(project).toContain('do not require OAuth app verification')
      expect(project).toContain('cannot be switched to External or Internal')
      expect(linkTarget(personalLink))
        .toBe('https://console.cloud.google.com/auth/overview/personal')
      expect(linkTarget(helpLink))
        .toBe('https://support.google.com/cloud/answer/15544987')
      expect(personal).toContain('Recommended: Personal mode')
      expect(personal).toContain('client_user_mismatch')
      expect(warning).toContain('In Personal mode Google shows no unverified')
    })

    it('shows the preview host and no authorized domain on a workers.dev '
      + 'preview', async () => {
      setByo({
        redirectUri: 'https://pr-12-besidka.chernenko.workers.dev'
          + '/api/v1/google/byo/callback',
      })

      const wrapper = await mountOwnClient()
      const links = wrapper
        .get('[data-testid="google-byo-guide-branding-links"]')
        .text()
      const domain = wrapper
        .get('[data-testid="google-byo-guide-authorized-domain"]')
        .text()

      expect(links).toContain('https://pr-12-besidka.chernenko.workers.dev')
      expect(domain).toContain('cannot be registered as an authorized domain')
      expect(domain).toContain('https://besidka.com')
    })

    it('does not break the guide when the redirect URI is not a URL',
      async () => {
        setByo({ redirectUri: 'not a url' })

        const wrapper = await mountOwnClient()

        expect(wrapper.get('[data-testid="google-byo-guide-branding-links"]')
          .text()).toContain('https://besidka.com/privacy-policy')
      })

    it('tells the user to add the host as an authorized domain without '
      + 'Search Console verification', async () => {
      const wrapper = await mountOwnClient()
      const domain = wrapper
        .get('[data-testid="google-byo-guide-authorized-domain"]')
        .text()

      expect(domain).toContain('Authorized domains: add')
      expect(domain).toContain('registered as an authorized domain')
      expect(domain).toContain('Search Console unless you submit the app')
    })

    it('presents Publish app and Testing as an honest choice', async () => {
      const wrapper = await mountOwnClient()
      const publish = wrapper
        .get('[data-testid="google-byo-guide-publish"]')
        .text()
      const testing = wrapper
        .get('[data-testid="google-byo-guide-testing"]')
        .text()
      const steps = wrapper
        .get('[data-testid="google-byo-guide-steps"]')
        .text()

      expect(publish).toContain('Alternative: External, publish the app')
      expect(publish).toContain('Publish app')
      expect(publish).toContain('"In production"')
      expect(publish).toContain('ends the 7-day expiry of Testing')
      expect(publish).toContain('Google hasn\'t verified this app')
      expect(testing).toContain('Alternative: External, stay in Testing')
      expect(testing).toContain('test user')
      expect(testing).toContain('every 7 days')
      expect(steps).toContain('application home page, a privacy policy link')
      expect(steps).toContain('terms of service link')
      expect(steps).toContain('developer contact email')
    })

    it('tells the user to name the app as theirs and for Besidka, with '
      + 'Besidka\'s home page, privacy policy and terms addresses', async () => {
      const wrapper = await mountOwnClient()
      const step = wrapper
        .findAll('[data-testid="google-byo-guide-steps"] > li')[2]!
      const links = wrapper
        .get('[data-testid="google-byo-guide-branding-links"]')
        .text()

      expect(step.text()).toContain('shows that it is yours')
      expect(step.text()).toContain('for Besidka')
      expect(step.text()).toContain('"Your name\'s client for Besidka"')
      expect(links).toContain('Application home page:')
      expect(links).toMatch(/\/privacy-policy/)
      expect(links).toMatch(/\/terms-of-use/)
    })

    it('tells the user to check the project picker in steps 1 and 2',
      async () => {
        const wrapper = await mountOwnClient()
        const steps = wrapper.findAll(
          '[data-testid="google-byo-guide-steps"] > li',
        )

        expect(steps[0]?.text()).toContain('project picker')
        expect(steps[1]?.text()).toContain('project picker')
        expect(steps[1]?.text()).toContain('"API is not turned on" error')
      })

    it('has a test list entry that applies only in Testing', async () => {
      const wrapper = await mountOwnClient()
      const entry = wrapper
        .get('[data-testid="google-byo-guide-test-users"]')
        .text()

      expect(entry).toContain('only listed test users can connect')
      expect(entry).toContain('Audience, Test users')
      expect(entry).toContain('only in Testing')
    })

    it('links only to the Google Cloud console, its help page and the '
      + 'public guide', async () => {
      const wrapper = await mountOwnClient()
      const links = wrapper.findAll(
        '[data-testid="google-byo-guide"] a[target="_blank"]',
      )

      expect(links.length).toBeGreaterThan(0)

      for (const link of links) {
        expect(link.attributes('href') ?? link.attributes('to')).toMatch(
          /^(\/guides\/google-oauth-client$|https:\/\/(console\.cloud\.google\.com|support\.google\.com\/cloud)\/)/,
        )
        expect(link.attributes('rel')).toContain('noopener')
      }
    })

    it('lists exactly the scopes the own client requests', async () => {
      const wrapper = await mountOwnClient()
      const listed = wrapper
        .get('[data-testid="google-byo-guide-scopes"]')
        .text()
        .match(SCOPE_URL_PATTERN) ?? []
      const expected = [
        ...GOOGLE_CONNECTION_SCOPES.byo,
        ...getGoogleByoScopes([...GOOGLE_BYO_CAPABILITIES]),
      ]

      expect([...new Set(listed)].sort()).toEqual([...expected].sort())
      expect(listed).not.toContain(GOOGLE_SCOPES.driveFile)
      expect(listed).not.toContain(GOOGLE_SCOPES.profile)
    })

    it('shows the redirect path without a host in it and never the client',
      async () => {
        setByo({ hasClient: true })

        const wrapper = await mountOwnClient()
        const guide = wrapper.get('[data-testid="google-byo-guide"]')

        expect(guide.text()).toContain('/api/v1/google/byo/callback')
        expect(guide.text()).not.toContain(REDIRECT_URI)
        expect(guide.text()).not.toContain(CLIENT_ID)
        expect(guide.text()).not.toContain(CLIENT_SECRET)
      })

    it('sends the full card to Connect on the card itself', async () => {
      const wrapper = await mountOwnClient()
      const guide = wrapper.get('[data-testid="google-byo-guide"]')

      expect(guide.find('[data-testid="google-byo-guide-connectors-link"]')
        .exists()).toBe(false)
      expect(guide.get('[data-testid="google-byo-guide-warning"]').text())
        .toContain('press Reconnect on this card')
    })

    it('shows in the reduced card and sends it to Connectors', async () => {
      const wrapper = await mountReduced()
      const guide = wrapper.get('[data-testid="google-byo-guide"]')

      expect((guide.element as HTMLDetailsElement).open).toBe(false)
      const link = guide.get('[data-testid="google-byo-guide-connectors-link"]')

      expect(link.attributes('href') ?? link.attributes('to'))
        .toBe(GOOGLE_CONNECTORS_PATH)
      expect(guide.get('[data-testid="google-byo-guide-warning"]').text())
        .toContain('use the Connectors page')
    })

    describe('narrow screens', () => {
      const WRAP_CLASS = '[overflow-wrap:anywhere]'

      async function expectNarrowClasses(
        wrapper: Awaited<ReturnType<typeof mountOwnClient>>,
      ) {
        const guide = wrapper.get('[data-testid="google-byo-guide"]')
        const content = guide.get('[data-testid="google-byo-guide-content"]')

        expect(guide.classes()).toContain('min-w-0')
        expect(guide.classes()).toContain('max-w-full')
        expect(content.classes()).toContain('min-w-0')
        expect(content.classes()).toContain('max-w-full')
        expect(content.classes()).toContain(WRAP_CLASS)
        expect(content.element.parentElement?.classList.contains('min-w-0'))
          .toBe(true)

        const scopeList = guide.get('[data-testid="google-byo-guide-scopes"]')
        const scopeItems = scopeList.findAll('li')

        expect(scopeItems.length).toBeGreaterThan(0)

        for (const item of scopeItems) {
          expect(item.classes()).toContain(WRAP_CLASS)
        }

        const codeElements = guide.findAll('code')

        expect(codeElements.length).toBeGreaterThan(0)

        for (const code of codeElements) {
          expect(code.classes()).toContain(WRAP_CLASS)
        }

        expect(wrapper.get('[data-testid="google-byo"]').classes())
          .toContain('min-w-0')
      }

      it('lets the full card shrink and wrap long strings', async () => {
        setByo({ hasClient: true })

        const wrapper = await mountOwnClient()

        await expectNarrowClasses(wrapper)
        expect(wrapper.get('[data-testid="google-byo-capabilities-form"]')
          .classes()).toContain('min-w-0')
      })

      it('lets the reduced card shrink and wrap long strings', async () => {
        const wrapper = await mountReduced()

        await expectNarrowClasses(wrapper)
      })

      it('keeps the redirect address box wrappable', async () => {
        const wrapper = await mountOwnClient()
        const address = wrapper.get('[data-testid="google-byo-redirect-uri"]')

        expect(address.classes()).toContain('min-w-0')
        expect(address.classes()).toContain('break-all')
        expect(address.element.parentElement?.parentElement?.classList
          .contains('min-w-0')).toBe(true)
      })
    })

    it('is hidden for a user who cannot manage an own client', async () => {
      setByo({ canManage: false, redirectUri: null, hasClient: true })

      const full = await mountOwnClient()

      expect(full.find('[data-testid="google-byo-guide"]').exists())
        .toBe(false)

      const reduced = await mountReduced()

      expect(reduced.find('[data-testid="google-byo-guide"]').exists())
        .toBe(false)
    })

    it('is hidden when the status carries no own client', async () => {
      setByo(null)

      const wrapper = await mountOwnClient()

      expect(wrapper.find('[data-testid="google-byo-guide"]').exists())
        .toBe(false)
    })
  })
})
