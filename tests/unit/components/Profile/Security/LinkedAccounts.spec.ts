import { mockNuxtImport, mountSuspended } from '@nuxt/test-utils/runtime'
import { beforeEach, describe, expect, it, vi } from 'vitest'
import * as messagesComposable from '../../../../../app/composables/messages'
import { useLinkedAccounts } from '../../../../../app/composables/linked-accounts'
import LinkedAccounts from '../../../../../app/components/Profile/Security/LinkedAccounts.vue'

const mocks = vi.hoisted(() => ({
  listAccounts: vi.fn(),
  linkSocial: vi.fn(),
  unlinkAccount: vi.fn(),
  signOut: vi.fn(),
  confirm: vi.fn(async () => ({ label: 'Disconnect', index: 0 })),
  startCompanySignIn: vi.fn(),
  company: null as null | {
    providerId: string
    organizationName: string
    willJoin: boolean
  },
}))

mockNuxtImport('startCompanySignIn', () => mocks.startCompanySignIn)
mockNuxtImport('useLazyFetch', () => async () => ({
  data: { value: { isAvailable: true, company: mocks.company } },
}))

mockNuxtImport('useConfirm', () => mocks.confirm)

const errorCodes = {
  FAILED_TO_UNLINK_LAST_ACCOUNT: {
    code: 'FAILED_TO_UNLINK_LAST_ACCOUNT',
    message: 'You can\'t unlink your last account',
  },
  SESSION_NOT_FRESH: {
    code: 'SESSION_NOT_FRESH',
    message: 'Session is not fresh',
  },
}

mockNuxtImport('useAuth', () => {
  return () => ({
    errorCodes,
    signOut: mocks.signOut,
    loggedIn: { value: true },
    fetchSession: vi.fn(),
    options: {
      redirectUserTo: '/chats/new',
      redirectGuestTo: '/signin',
    },
    client: {
      listAccounts: mocks.listAccounts,
      linkSocial: mocks.linkSocial,
      unlinkAccount: mocks.unlinkAccount,
    },
  })
})

async function flushPromises() {
  for (let tick = 0; tick < 6; tick += 1) {
    await Promise.resolve()
  }
}

function createAccount(overrides: {
  id: string
  providerId: string
  createdAt?: string
}) {
  return {
    id: overrides.id,
    providerId: overrides.providerId,
    accountId: `${overrides.providerId}-account`,
    userId: '1',
    createdAt: overrides.createdAt || '2026-01-01T00:00:00.000Z',
    updatedAt: '2026-01-01T00:00:00.000Z',
    scopes: [],
  }
}

describe('Profile/Security/LinkedAccounts', () => {
  beforeEach(() => {
    mocks.listAccounts.mockReset()
    mocks.linkSocial.mockReset()
    mocks.unlinkAccount.mockReset()
    mocks.signOut.mockReset()
    mocks.confirm.mockReset()
    mocks.confirm.mockResolvedValue({ label: 'Disconnect', index: 0 })
    mocks.startCompanySignIn.mockReset()
    mocks.company = null
    useLinkedAccounts().resetLinkedAccounts()
  })

  it('maps the email_doesn\'t_match redirect error to a notice with a '
    + 'change-email link, and clears the query', async () => {
    mocks.listAccounts.mockResolvedValue({
      data: [createAccount({ id: '1', providerId: 'credential' })],
      error: null,
    })

    const wrapper = await mountSuspended(LinkedAccounts, {
      route: {
        path: '/profile/security',
        query: { error: 'email_doesn\'t_match' },
      },
    })

    await flushPromises()

    expect(wrapper.text()).toContain('Emails don\'t match')

    const changeEmailLink = wrapper.find('a[to="/profile/email"]')

    expect(changeEmailLink.exists()).toBe(true)

    await flushPromises()

    expect(wrapper.vm.$route.query).toEqual({})
  })

  it('disables Disconnect when only one connected account remains',
    async () => {
      mocks.listAccounts.mockResolvedValue({
        data: [createAccount({ id: '1', providerId: 'credential' })],
        error: null,
      })

      const wrapper = await mountSuspended(LinkedAccounts)

      await flushPromises()

      const disconnectButtons = wrapper.findAll('[aria-label="Disconnect"]')

      expect(disconnectButtons).toHaveLength(1)
      expect(disconnectButtons[0]?.element.tagName).toBe('SPAN')
      expect(disconnectButtons[0]?.classes()).toContain('btn-disabled')
    })

  it('renders the connected-since date through the local date component',
    async () => {
      mocks.listAccounts.mockResolvedValue({
        data: [createAccount({ id: '1', providerId: 'credential' })],
        error: null,
      })

      const wrapper = await mountSuspended(LinkedAccounts)

      await flushPromises()

      const time = wrapper.find('time[datetime]')

      expect(wrapper.text()).toContain('Connected since')
      expect(wrapper.text()).toContain('Not connected')
      expect(wrapper.findAll('time[datetime]')).toHaveLength(1)
      expect(time.attributes('datetime')).toBe('2026-01-01T00:00:00.000Z')
      expect(time.text()).toBe(
        new Date('2026-01-01T00:00:00.000Z').toLocaleDateString(),
      )
    })

  it('shows a recent-sign-in fallback with a working sign-out button when '
    + 'unlink rejects with SESSION_NOT_FRESH', async () => {
    mocks.listAccounts.mockResolvedValue({
      data: [
        createAccount({ id: '1', providerId: 'credential' }),
        createAccount({ id: '2', providerId: 'google' }),
      ],
      error: null,
    })
    mocks.unlinkAccount.mockResolvedValue({
      data: null,
      error: { code: 'SESSION_NOT_FRESH', message: 'Session is not fresh' },
    })

    const wrapper = await mountSuspended(LinkedAccounts)

    await flushPromises()

    const disconnectButton = wrapper.find('[aria-label="Disconnect"]')

    expect(disconnectButton.element.tagName).toBe('BUTTON')

    await disconnectButton.trigger('click')
    await flushPromises()

    expect(mocks.unlinkAccount).toHaveBeenCalledWith({ accountId: '1' })
    expect(wrapper.text()).toContain('Recent sign-in required')

    const signOutButton = wrapper.find('[aria-label="Sign out"]')

    expect(signOutButton.exists()).toBe(true)

    await signOutButton.trigger('click')
    await flushPromises()

    expect(mocks.signOut).toHaveBeenCalledWith({
      redirectTo: '/signin?next=%2Fprofile%2Fsecurity',
    })
  })

  it('shows a success toast for ?linked=<provider> and clears the query',
    async () => {
      mocks.listAccounts.mockResolvedValue({
        data: [createAccount({ id: '1', providerId: 'credential' })],
        error: null,
      })

      const useSuccessMessage = vi.spyOn(messagesComposable, 'useSuccessMessage')

      const wrapper = await mountSuspended(LinkedAccounts, {
        route: {
          path: '/profile/security',
          query: { linked: 'github' },
        },
      })

      await flushPromises()

      expect(useSuccessMessage).toHaveBeenCalledWith('Connected GitHub')

      await flushPromises()

      expect(wrapper.vm.$route.query).toEqual({})
    })

  it('shows a failure message when linkSocial resolves with an error',
    async () => {
      mocks.listAccounts.mockResolvedValue({
        data: [createAccount({ id: '1', providerId: 'credential' })],
        error: null,
      })
      mocks.linkSocial.mockResolvedValue({
        data: null,
        error: { message: 'Too many requests' },
      })

      const useErrorMessage = vi.spyOn(messagesComposable, 'useErrorMessage')

      const wrapper = await mountSuspended(LinkedAccounts)

      await flushPromises()

      const connectButton = wrapper.find('[aria-label="Connect"]')

      expect(connectButton.exists()).toBe(true)

      await connectButton.trigger('click')
      await flushPromises()

      expect(mocks.linkSocial).toHaveBeenCalledWith({
        provider: 'google',
        callbackURL: '/profile/security?linked=google',
        errorCallbackURL: '/profile/security',
      })
      expect(useErrorMessage).toHaveBeenCalledWith('Too many requests')
    })

  describe('the account of a company', () => {
    beforeEach(() => {
      mocks.listAccounts.mockResolvedValue({
        data: [createAccount({ id: '1', providerId: 'credential' })],
        error: null,
      })
    })

    it('is not there for people without a company', async () => {
      const wrapper = await mountSuspended(LinkedAccounts)

      await flushPromises()

      expect(wrapper.text()).not.toContain('Company account')
    })

    it('is connected after the person has read what it allows', async () => {
      mocks.company = {
        providerId: 'org-1', organizationName: 'Acme', willJoin: false,
      }
      mocks.confirm.mockResolvedValue({ label: 'Connect', index: 0 })

      const wrapper = await mountSuspended(LinkedAccounts)

      await flushPromises()
      expect(wrapper.text()).toContain('Acme offers it. Not connected')
      await wrapper.findAll('[aria-label="Connect"]').at(-1)!
        .trigger('click')
      await flushPromises()

      expect(mocks.confirm).toHaveBeenCalledWith(expect.objectContaining({
        subtitle: expect.stringContaining('sign in as you'),
        note: undefined,
      }))
      expect(mocks.startCompanySignIn).toHaveBeenCalledWith({})
      expect(mocks.linkSocial).not.toHaveBeenCalled()
    })

    it('says before connecting that the person becomes a member', async () => {
      mocks.company = {
        providerId: 'org-1', organizationName: 'Acme', willJoin: true,
      }
      mocks.confirm.mockResolvedValue(null)

      const wrapper = await mountSuspended(LinkedAccounts)

      await flushPromises()
      await wrapper.findAll('[aria-label="Connect"]').at(-1)!
        .trigger('click')
      await flushPromises()

      expect(mocks.confirm).toHaveBeenCalledWith(expect.objectContaining({
        note: expect.objectContaining({
          text: expect.stringContaining('makes you a member of Acme at once'),
          to: '/privacy-policy#organizations',
        }),
      }))
      expect(mocks.startCompanySignIn).not.toHaveBeenCalled()
    })

    it('is disconnected like any other, also without an offer', async () => {
      mocks.listAccounts.mockResolvedValue({
        data: [
          createAccount({ id: '1', providerId: 'credential' }),
          createAccount({ id: '7', providerId: 'org-1' }),
        ],
        error: null,
      })
      mocks.unlinkAccount.mockResolvedValue({ data: {}, error: null })

      const wrapper = await mountSuspended(LinkedAccounts)

      await flushPromises()
      expect(wrapper.text()).toContain('Company account')
      await wrapper.findAll('[aria-label="Disconnect"]').at(-1)!
        .trigger('click')
      await flushPromises()

      expect(mocks.unlinkAccount).toHaveBeenCalledWith({ accountId: '7' })
    })

    it('says why it was not connected, where the person sees it', async () => {
      const scrollIntoView = vi.spyOn(
        HTMLElement.prototype,
        'scrollIntoView',
      ).mockImplementation(() => undefined)

      let answer = (_: unknown) => {}

      mocks.listAccounts.mockReturnValueOnce(new Promise((resolve) => {
        answer = resolve
      }))
      // Another card of the page asks for the same list first.
      useLinkedAccounts().fetchLinkedAccounts()

      const wrapper = await mountSuspended(LinkedAccounts, {
        route: {
          path: '/profile/security',
          query: { error: 'company_address_differs' },
        },
      })

      await flushPromises()
      expect(scrollIntoView).not.toHaveBeenCalled()
      answer({ data: [], error: null })
      await flushPromises()

      expect(wrapper.text()).toContain('The addresses do not match')
      expect(scrollIntoView).toHaveBeenCalledWith({ block: 'center' })
    })
  })
})
