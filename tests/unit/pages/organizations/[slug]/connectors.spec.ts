import type {
  OrganizationConnectorItem,
  OrganizationConnectorsPayload,
  OrganizationConnectorToolItem,
} from '#shared/types/organization-connectors.d'
import type { OrganizationDetail } from '#shared/types/organizations.d'
import type { VueWrapper } from '@vue/test-utils'
import { mockNuxtImport, mountSuspended } from '@nuxt/test-utils/runtime'
import { enableAutoUnmount, flushPromises } from '@vue/test-utils'
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import { ref, toValue } from 'vue'
import { CONNECTOR_CONSENT_VERSION } from '#shared/utils/connectors-policy'
import ConnectorsPage from '../../../../../app/pages/organizations/[slug]/connectors.vue'

const mocks = vi.hoisted(() => ({
  lazyFetch: vi.fn(),
  fetch: vi.fn(),
  refresh: vi.fn(),
  refreshPeople: vi.fn(),
  success: vi.fn(),
  error: vi.fn(),
}))

const API_PATH = '/api/v1/organizations/acme/connectors'

const payload = ref<OrganizationConnectorsPayload | null>(null)
const people = ref<unknown[]>([])
const events = ref<unknown[]>([])
let tools: OrganizationConnectorToolItem[] = []
let toolsFailure: unknown = null

mockNuxtImport('$fetch', () => mocks.fetch)
mockNuxtImport('useLazyFetch', () => mocks.lazyFetch)
mockNuxtImport('refreshNuxtData', () => vi.fn())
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
  isSuspended: false,
  seats: null,
  telemetryHost: null,
}

function buildConnector(
  overrides: Partial<OrganizationConnectorItem> = {},
): OrganizationConnectorItem {
  return {
    id: '5',
    title: 'Notes',
    host: 'mcp.notes.example',
    presetId: null,
    isEnabled: true,
    isBlocked: false,
    access: 'everyone',
    people: 0,
    tools: { allow: 2, ask: 1, off: 0 },
    hasNewTools: false,
    connectedMembers: 0,
    recentCalls: 0,
    canShareAccount: true,
    account: null,
    app: null,
    canHaveGateway: false,
    gatewayHeaderNames: [],
    ...overrides,
  }
}

function buildTool(
  overrides: Partial<OrganizationConnectorToolItem> = {},
): OrganizationConnectorToolItem {
  return {
    name: 'list_pages',
    title: null,
    description: 'List pages.',
    isReadOnly: true,
    isDestructive: false,
    change: 'none',
    rule: 'allow',
    suggestedRule: 'allow',
    definitionHash: 'hash-1',
    ...overrides,
  }
}

async function mountPage(overrides: Partial<OrganizationDetail> = {}) {
  return await mountSuspended(ConnectorsPage, {
    props: { organization: { ...organization, ...overrides } },
  })
}

function byTestId(wrapper: VueWrapper, id: string) {
  return wrapper.find(`[data-testid="${id}"]`)
}

async function openDialog(
  wrapper: VueWrapper,
  buttonId: string,
  formId: string,
) {
  await byTestId(wrapper, buttonId).trigger('click')
  await vi.waitFor(() => {
    expect(byTestId(wrapper, formId).exists()).toBe(true)
  }, { timeout: 4000 })
}

enableAutoUnmount(afterEach)

describe('connectors of an organization', () => {
  beforeEach(() => {
    vi.clearAllMocks()
    payload.value = {
      rule: 'listed',
      areConnectorsOff: false,
      connectors: [buildConnector()],
      blockedHosts: [],
      areRequestsOn: true,
      requests: [],
    }
    people.value = []
    events.value = []
    tools = [buildTool()]
    toolsFailure = null
    mocks.refresh.mockResolvedValue(undefined)
    mocks.fetch.mockImplementation(async (path: string) => {
      if (!path.endsWith('/tools/list')) {
        return { success: true }
      }

      if (toolsFailure) {
        throw toolsFailure
      }

      return { tools }
    })
    mocks.lazyFetch.mockImplementation((path: unknown) => {
      const url = String(toValue(path as string))
      const state = {
        status: ref('success'),
        error: ref(null),
        refresh: vi.fn(),
      }

      if (url === API_PATH) {
        return { ...state, data: payload, refresh: mocks.refresh }
      }

      if (url === `${API_PATH}/history`) {
        return { ...state, data: ref({ events: events.value }) }
      }

      if (url.endsWith('/people')) {
        return {
          ...state,
          data: ref({ people: people.value }),
          refresh: mocks.refreshPeople,
        }
      }

      return { ...state, data: ref(null) }
    })
  })

  it('changes the rule and shows the saved state after a refusal', async () => {
    const wrapper = await mountPage()
    const toggle = byTestId(wrapper, 'organization-connector-rule-toggle')

    mocks.fetch.mockRejectedValueOnce(new Error('No'))
    await toggle.setValue(false)
    await flushPromises()

    expect(mocks.fetch).toHaveBeenCalledWith(`${API_PATH}/rule`, {
      method: 'PUT', body: { rule: 'open' },
    })
    expect(mocks.error).toHaveBeenCalledOnce()
    expect((toggle.element as HTMLInputElement).checked).toBe(true)
  })

  it('says that the rules do not count while connectors are off', async () => {
    const id = 'organization-connectors-off'

    expect(byTestId(await mountPage(), id).exists()).toBe(false)

    payload.value!.areConnectorsOff = true

    const note = byTestId(await mountPage(), id)

    expect(note.text()).toContain('nobody can use one here')
    expect(note.find('a').attributes('href'))
      .toBe('/organizations/acme/features')
  })

  it('says who can use a connector and what its tools do', async () => {
    payload.value!.connectors = [
      buildConnector(),
      buildConnector({
        id: '6',
        access: 'chosen',
        people: 1,
        isBlocked: true,
        tools: { allow: 0, ask: 0, off: 0 },
      }),
    ]

    const wrapper = await mountPage()

    expect(byTestId(wrapper, 'organization-connector-summary-5').text())
      .toBe('Everyone. Tools: 2 allowed, 1 always ask, 0 off.')
    expect(byTestId(wrapper, 'organization-connector-summary-6').text())
      .toBe('1 chosen person. All tools are off until you review them.')
    expect(byTestId(wrapper, 'organization-connector-blocked-6').exists())
      .toBe(true)
    expect(byTestId(wrapper, 'organization-connector-review-5').exists())
      .toBe(false)
    expect(byTestId(wrapper, 'organization-connector-review-6').exists())
      .toBe(true)
  })

  it('turns a connector off', async () => {
    const wrapper = await mountPage()

    await byTestId(wrapper, 'organization-connector-toggle-5').setValue(false)
    await flushPromises()

    expect(mocks.fetch).toHaveBeenCalledWith(`${API_PATH}/5`, {
      method: 'PUT', body: { isEnabled: false },
    })
  })

  it('saves the suggestion for new tools with the definition shown', async (
  ) => {
    tools = [
      buildTool(),
      buildTool({
        name: 'create_page',
        isReadOnly: false,
        change: 'new',
        rule: 'off',
        suggestedRule: 'ask',
        definitionHash: 'hash-2',
      }),
    ]

    const wrapper = await mountPage()

    await byTestId(wrapper, 'organization-connector-tools-5').trigger('click')
    await flushPromises()

    expect(byTestId(wrapper, 'organization-connector-tools-status').text())
      .toBe('1 tool is not saved yet.')

    await byTestId(wrapper, 'organization-connector-tools-save')
      .trigger('click')
    await flushPromises()

    expect(mocks.fetch).toHaveBeenLastCalledWith(`${API_PATH}/5/tools`, {
      method: 'PUT',
      body: { tools: [
        { name: 'create_page', definitionHash: 'hash-2', rule: 'ask' },
      ] },
    })
    expect(byTestId(wrapper, 'organization-connector-tools-status').text())
      .toBe('Everything is saved.')
  })

  it('sends only the changed tools and uses the words of the rules', async (
  ) => {
    const wrapper = await mountPage()

    await byTestId(wrapper, 'organization-connector-tools-5').trigger('click')
    await flushPromises()

    const row = wrapper.find('[data-tool-name="list_pages"]')
    const off = row.find('[data-mode="blocked"]')

    expect(off.attributes('aria-label')).toBe('Off')
    expect(byTestId(wrapper, 'organization-connector-tools-save')
      .attributes('disabled') !== undefined
      || byTestId(wrapper, 'organization-connector-tools-save')
        .element.tagName === 'SPAN').toBe(true)

    await off.trigger('click')
    await byTestId(wrapper, 'organization-connector-tools-save')
      .trigger('click')
    await flushPromises()

    expect(mocks.fetch).toHaveBeenLastCalledWith(`${API_PATH}/5/tools`, {
      method: 'PUT',
      body: { tools: [
        { name: 'list_pages', definitionHash: 'hash-1', rule: 'off' },
      ] },
    })
  })

  it('explains how to see the tools of a server with a sign-in', async () => {
    toolsFailure = {
      data: {
        message: 'Sign in to Notes to see its tools',
        code: 'ORGANIZATION_CONNECTOR_NOT_CONNECTED',
        data: {
          code: 'ORGANIZATION_CONNECTOR_NOT_CONNECTED',
          why: 'The server lists its tools only after a sign-in.',
          fix: 'Sign in to it with your own account, and come back.',
        },
      },
    }

    const wrapper = await mountPage()

    await byTestId(wrapper, 'organization-connector-tools-5').trigger('click')
    await flushPromises()

    const text = byTestId(wrapper, 'organization-connector-tools-error').text()

    expect(text).toContain('Sign in to Notes to see its tools')
    expect(text).toContain('Sign in to it with your own account')

    const href = byTestId(wrapper, 'organization-connector-tools-sign-in')
      .attributes('href')

    expect(href).toBe(
      '/chats/connectors?sign-in=5'
      + '&return=%2Forganizations%2Facme%2Fconnectors&space=3',
    )
  })

  it('warns that nobody is chosen and adds a person by email', async () => {
    payload.value!.connectors = [buildConnector({ access: 'chosen' })]

    const wrapper = await mountPage()

    await byTestId(wrapper, 'organization-connector-people-5').trigger('click')
    await flushPromises()

    expect(byTestId(wrapper, 'organization-connector-people-empty').text())
      .toContain('nobody can use it')

    await byTestId(wrapper, 'organization-connector-person-email')
      .setValue(' bob@example.com ')
    await byTestId(wrapper, 'organization-connector-person-form')
      .trigger('submit')
    await flushPromises()

    expect(mocks.fetch).toHaveBeenCalledWith(`${API_PATH}/5/people`, {
      method: 'POST', body: { email: 'bob@example.com' },
    })
    expect(mocks.refreshPeople).toHaveBeenCalled()
  })

  it('changes who can use it', async () => {
    const wrapper = await mountPage()

    await byTestId(wrapper, 'organization-connector-people-5').trigger('click')
    await flushPromises()
    await byTestId(wrapper, 'organization-connector-access')
      .setValue('chosen')
    await flushPromises()

    expect(mocks.fetch).toHaveBeenCalledWith(`${API_PATH}/5`, {
      method: 'PUT', body: { access: 'chosen' },
    })
  })

  it('shows how many members are signed in and how many calls ran',
    async () => {
      payload.value!.connectors = [
        buildConnector({ connectedMembers: 1, recentCalls: 1234 }),
      ]

      const wrapper = await mountPage()

      expect(byTestId(wrapper, 'organization-connector-usage-5').text())
        .toBe('1 member signed in. 1,234 calls in the last 30 days.')
    })

  it('unblocks an address', async () => {
    payload.value!.blockedHosts = [{ id: '9', host: 'blocked.example' }]

    const wrapper = await mountPage()

    await byTestId(wrapper, 'organization-blocked-host-unblock-9')
      .trigger('click')
    await flushPromises()

    expect(mocks.fetch).toHaveBeenCalledWith(
      `${API_PATH}/blocked-hosts/9`,
      { method: 'DELETE', body: undefined },
    )
  })

  it('shows the history', async () => {
    events.value = [{
      id: '1',
      action: 'tools-reviewed',
      subject: 'Notes',
      toolName: null,
      amount: 3,
      memberName: null,
      actorName: null,
      createdAt: '2026-12-27T10:00:00.000Z',
    }]

    const wrapper = await mountPage()
    const text = byTestId(wrapper, 'organization-connector-event-1').text()

    expect(text).toContain('Notes: 3 tools reviewed')
    expect(text).toContain('a deleted account')
  })

  it('locks everything while the organization cannot be used', async () => {
    const wrapper = await mountPage({ canUse: false })

    expect(byTestId(wrapper, 'organization-connector-rule-toggle')
      .attributes('disabled')).toBeDefined()
    expect(byTestId(wrapper, 'organization-connector-toggle-5')
      .attributes('disabled')).toBeDefined()
  })

  describe('requests', () => {
    const REQUEST = {
      id: '9',
      title: 'Tracker',
      host: 'mcp.tracker.example',
      address: 'https://mcp.tracker.example/mcp',
      presetId: null,
      isFromDirectory: true,
      people: ['bob', 'carol', 'dave', 'erin'].map((name, index) => ({
        id: String(index + 1),
        name,
        email: `${name}@example.test`,
        reason: `Reason of ${name}`,
        requestedAt: '2026-12-20T00:00:00.000Z',
      })),
    }

    beforeEach(() => {
      payload.value!.requests = [REQUEST]
    })

    it('shows one row with the reasons and the rest on demand', async () => {
      const wrapper = await mountPage()
      const row = byTestId(wrapper, 'organization-connector-request-9')

      expect(byTestId(wrapper, 'organization-connector-requests-count').text())
        .toBe('1')
      expect(row.text()).toContain('Reason of dave')
      expect(row.text()).not.toContain('Reason of erin')

      await byTestId(wrapper, 'organization-connector-request-more-9')
        .trigger('click')

      expect(row.text()).toContain('Reason of erin')
    })

    it.each([true, false])(
      'shows the whole address and if it is of the directory: %s',
      async (isFromDirectory) => {
        payload.value!.requests = [{ ...REQUEST, isFromDirectory }]

        const wrapper = await mountPage()
        const isTyped = !isFromDirectory

        expect(byTestId(wrapper, 'organization-connector-request-address-9')
          .text()).toBe(REQUEST.address)
        expect(byTestId(wrapper, 'organization-connector-request-typed-9')
          .exists()).toBe(isTyped)

        await openDialog(
          wrapper,
          'organization-connector-request-approve-9',
          'organization-connector-approve-form',
        )

        expect(byTestId(wrapper, 'organization-connector-approve-address')
          .text()).toBe(REQUEST.address)
        expect(byTestId(wrapper, 'organization-connector-approve-typed')
          .exists()).toBe(isTyped)
      },
    )

    it('approves with the name filled in and opens the tools', async () => {
      mocks.refresh.mockImplementation(async () => {
        payload.value = {
          ...payload.value!,
          connectors: [
            buildConnector(),
            buildConnector({ id: '6', title: 'Tracker' }),
          ],
          requests: [],
        }
      })

      const wrapper = await mountPage()

      await openDialog(
        wrapper,
        'organization-connector-request-approve-9',
        'organization-connector-approve-form',
      )

      const title = byTestId(wrapper, 'organization-connector-approve-title')

      expect((title.element as HTMLInputElement).value).toBe('Tracker')

      await byTestId(wrapper, 'organization-connector-approve-form')
        .trigger('submit')
      await flushPromises()

      expect(mocks.fetch).toHaveBeenCalledWith(
        `${API_PATH}/requests/9/approve`,
        { method: 'POST', body: { title: 'Tracker' } },
      )
      expect(mocks.fetch).toHaveBeenCalledWith(
        `${API_PATH}/6/tools/list`,
        expect.anything(),
      )
    })

    it('declines with a note and blocks the host', async () => {
      payload.value!.connectors = [
        buildConnector({ title: 'Old tracker', host: 'mcp.tracker.example' }),
      ]

      const wrapper = await mountPage()

      await openDialog(
        wrapper,
        'organization-connector-request-decline-9',
        'organization-connector-decline-form',
      )

      const form = byTestId(wrapper, 'organization-connector-decline-form')

      expect(form.text()).toContain('also stops Old tracker')

      await byTestId(wrapper, 'organization-connector-decline-note')
        .setValue('Use Notes')
      await byTestId(wrapper, 'organization-connector-decline-block')
        .setValue(true)
      await form.trigger('submit')
      await flushPromises()

      expect(mocks.fetch).toHaveBeenCalledWith(
        `${API_PATH}/requests/9/decline`,
        { method: 'POST', body: { note: 'Use Notes', isBlocking: true } },
      )
    })

    it('turns requests off', async () => {
      const wrapper = await mountPage()

      await byTestId(wrapper, 'organization-connector-requests-toggle')
        .setValue(false)
      await flushPromises()

      expect(mocks.fetch).toHaveBeenCalledWith(`${API_PATH}/requests`, {
        method: 'PUT', body: { areRequestsOn: false },
      })
    })
  })

  describe('the app of the organization', () => {
    const APP = 'organization-connector-app'
    const SETUP = {
      redirectUrl: 'https://besidka.com/api/v1/connectors/oauth/callback',
      tokenEndpoint: 'https://auth.notes.example/token',
      suggestedScopes: ['pages:read'],
    }
    const SAVED = {
      clientId: 'client-1',
      tokenHost: 'auth.notes.example',
      scopes: 'pages:read',
      isRejected: false,
    }

    async function openApp(
      overrides: Partial<OrganizationConnectorItem> = {},
      setup: () => unknown = () => SETUP,
    ) {
      payload.value!.connectors = [buildConnector(overrides)]
      mocks.fetch.mockImplementation(async (path: string) => {
        return path.endsWith('/app/discover') ? setup() : { success: true }
      })

      const wrapper = await mountPage()

      await byTestId(wrapper, 'organization-connector-sign-in-5')
        .trigger('click')
      await flushPromises()

      return wrapper
    }

    async function openForm(
      overrides: Partial<OrganizationConnectorItem> = {},
      setup: () => unknown = () => SETUP,
    ) {
      const wrapper = await openApp(overrides, setup)

      await byTestId(wrapper, `${APP}-open`).trigger('click')
      await flushPromises()

      return wrapper
    }

    it('shows the redirect address and where the secret goes', async () => {
      const wrapper = await openForm()

      expect(byTestId(wrapper, `${APP}-redirect`).text())
        .toBe(SETUP.redirectUrl)
      expect(byTestId(wrapper, `${APP}-secret-help`).text())
        .toContain('sent only to auth.notes.example')
      expect((byTestId(wrapper, `${APP}-scopes`)
        .element as HTMLTextAreaElement).value).toBe('pages:read')
      expect(byTestId(wrapper, `${APP}-client-secret`).attributes('type'))
        .toBe('password')
      expect(byTestId(wrapper, `${APP}-warning`).exists()).toBe(false)
    })

    it('saves the app and forgets the secret', async () => {
      const wrapper = await openForm({ connectedMembers: 2 })

      expect(byTestId(wrapper, `${APP}-warning`).text())
        .toContain('ends every sign-in')
      await byTestId(wrapper, `${APP}-client-id`).setValue(' client-1 ')
      expect(byTestId(wrapper, `${APP}-save`).classes())
        .toContain('btn-disabled')
      await byTestId(wrapper, `${APP}-client-secret`).setValue('secret-1')
      await byTestId(wrapper, `${APP}-form`).trigger('submit')
      await flushPromises()

      expect(mocks.fetch).toHaveBeenCalledWith(`${API_PATH}/5/app`, {
        method: 'PUT',
        body: {
          clientId: 'client-1',
          clientSecret: 'secret-1',
          scopes: 'pages:read',
          tokenEndpoint: SETUP.tokenEndpoint,
        },
      })
      expect(byTestId(wrapper, `${APP}-form`).exists()).toBe(false)

      await byTestId(wrapper, `${APP}-open`).trigger('click')
      await flushPromises()
      expect((byTestId(wrapper, `${APP}-client-secret`)
        .element as HTMLInputElement).value).toBe('')
    })

    it('keeps what was typed when the save fails', async () => {
      const wrapper = await openForm()

      await byTestId(wrapper, `${APP}-client-id`).setValue('client-1')
      await byTestId(wrapper, `${APP}-client-secret`).setValue('secret-1')
      mocks.fetch.mockRejectedValueOnce(new Error('No'))
      await byTestId(wrapper, `${APP}-form`).trigger('submit')
      await flushPromises()

      expect((byTestId(wrapper, `${APP}-client-id`)
        .element as HTMLInputElement).value).toBe('client-1')
    })

    it('shows a saved app, replaces it and deletes it after the countdown',
      async () => {
        const wrapper = await openForm({ app: SAVED })

        expect(byTestId(wrapper, `${APP}-details`).text())
          .toContain('client-1')
        expect(byTestId(wrapper, `${APP}-warning`).exists()).toBe(true)
        expect(byTestId(wrapper, `${APP}-save`).text()).toBe('Replace app')
        await byTestId(wrapper, `${APP}-cancel`).trigger('click')

        wrapper.findAllComponents({ name: 'UiCountdownButton' })
          .find(button => button.props('text') === 'Delete app')!
          .vm.$emit('confirm')
        await flushPromises()

        expect(mocks.fetch).toHaveBeenCalledWith(
          `${API_PATH}/5/app`,
          expect.objectContaining({ method: 'DELETE' }),
        )
      })

    it('says when the service has no sign-in, and tries again', async () => {
      const setup = vi.fn<() => unknown>(() => {
        throw Object.assign(new Error('No'), {
          data: { message: 'This service does not work with your app' },
        })
      })
      const wrapper = await openForm({}, setup)

      expect(byTestId(wrapper, `${APP}-error`).exists()).toBe(true)
      setup.mockReturnValue(SETUP)
      await byTestId(wrapper, `${APP}-retry`).trigger('click')
      await flushPromises()
      expect(byTestId(wrapper, `${APP}-form`).exists()).toBe(true)
    })

    it('offers no other try when the service cannot take an app', async () => {
      const wrapper = await openForm({}, () => {
        throw Object.assign(new Error('No'), {
          data: {
            message: 'This service does not work with an app of your own',
            code: 'CONNECTOR_ORGANIZATION_APP_UNSUPPORTED',
          },
        })
      })

      expect(byTestId(wrapper, `${APP}-error`).exists()).toBe(true)
      expect(byTestId(wrapper, `${APP}-retry`).exists()).toBe(false)
    })

    it('calls only the suggested scopes reading ones', async () => {
      const wrapper = await openForm()
      const help = () => byTestId(wrapper, `${APP}-scopes-help`).text()

      expect(help()).toContain('These only read.')
      await byTestId(wrapper, `${APP}-scopes`)
        .setValue('pages:read pages:write')
      expect(help()).toContain('may let people change something')
    })

    it('says that Slack needs one and opens its form filled in', async () => {
      const wrapper = await openForm({
        host: 'mcp.slack.com', title: 'Slack', canShareAccount: false,
      }, () => ({ ...SETUP, suggestedScopes: ['channels:read'] }))

      expect(byTestId(wrapper, `${APP}-5`).text()).toBe('Needs your app')
      expect(byTestId(wrapper, `${APP}-problem`).text())
        .toContain('Nobody can sign in until you add yours')

      const link = new URL(
        byTestId(wrapper, `${APP}-link-create`).attributes('href')!,
      )

      expect(link.origin).toBe('https://api.slack.com')
      expect(JSON.parse(link.searchParams.get('manifest_json')!))
        .toMatchObject({
          oauth_config: {
            redirect_urls: [SETUP.redirectUrl],
            scopes: { user: ['channels:read'] },
          },
        })
    })

    it('says when the service refuses the app', async () => {
      const wrapper = await openApp({ app: { ...SAVED, isRejected: true } })

      expect(byTestId(wrapper, 'organization-connector-account-5').text())
        .toBe('App not accepted')
      expect(byTestId(wrapper, `${APP}-problem`).text())
        .toContain('Replace the app')
    })

    it('offers Slack in the dialog and adds it by its address', async () => {
      payload.value!.connectors = []

      const wrapper = await mountPage()

      await openDialog(
        wrapper,
        'organization-connector-add',
        'organization-connector-pick-slack',
      )
      await byTestId(wrapper, 'organization-connector-pick-slack')
        .trigger('click')
      await flushPromises()

      expect(mocks.fetch).toHaveBeenCalledWith(API_PATH, {
        method: 'POST',
        body: { url: 'https://mcp.slack.com/mcp', title: 'Slack' },
      })
    })
  })

  it('asks for the address of a tested server that a company hosts', async (
  ) => {
    const wrapper = await mountPage()

    await openDialog(
      wrapper,
      'organization-connector-add',
      'organization-work-connectors',
    )
    expect(byTestId(wrapper, 'organization-work-connector-slack').exists())
      .toBe(false)

    await byTestId(
      wrapper,
      'organization-work-connector-add-gitlab-self-managed',
    ).trigger('click')
    await flushPromises()

    const address = byTestId(wrapper, 'organization-connector-url')

    expect(address.attributes('placeholder'))
      .toBe('https://gitlab.example.com/api/v4/mcp')

    await address.setValue('https://git.acme.com/api/v4/mcp')
    await byTestId(wrapper, 'organization-connector-url-form').trigger('submit')
    await flushPromises()

    expect(mocks.fetch).toHaveBeenCalledWith(API_PATH, {
      method: 'POST',
      body: {
        url: 'https://git.acme.com/api/v4/mcp',
        title: 'GitLab, self-managed',
      },
    })
  })

  it('keeps nothing of one tested server for the next one', async () => {
    const wrapper = await mountPage()
    const value = (name: string) => {
      return (byTestId(wrapper, `organization-connector-${name}`)
        .element as HTMLInputElement).value
    }
    const add = async (id: string) => {
      await byTestId(wrapper, `organization-work-connector-add-${id}`)
        .trigger('click')
      await flushPromises()
    }
    const openTab = (id: string) => {
      return byTestId(wrapper, `organization-connector-tab-${id}`)
        .trigger('click')
    }

    await openDialog(
      wrapper,
      'organization-connector-add',
      'organization-work-connectors',
    )
    await add('gitlab-self-managed')
    await byTestId(wrapper, 'organization-connector-url')
      .setValue('http://git.example.com/api/v4/mcp')
    await byTestId(wrapper, 'organization-connector-url-form').trigger('submit')
    expect(byTestId(wrapper, 'organization-connector-url')
      .attributes('aria-invalid')).toBe('true')

    await openTab('directory')
    await add('jira-data-center')
    expect(value('url')).toBe('')
    expect(value('title')).toBe('Jira Data Center')
    expect(byTestId(wrapper, 'organization-connector-url')
      .attributes('aria-invalid')).toBe('false')

    await openTab('directory')
    await openTab('url')
    expect(value('title')).toBe('')
    expect(byTestId(wrapper, 'organization-connector-url')
      .attributes('placeholder')).toBe('https://mcp.example.com/mcp')

    await byTestId(wrapper, 'organization-connector-title')
      .setValue('Our tracker')
    await openTab('directory')
    await openTab('url')
    expect(value('title')).toBe('Our tracker')
  })

  describe('one account for everyone', () => {
    const PANEL = 'organization-connector-sign-in-5'
    const CHOICE = 'organization-connector-sign-in-choice'
    const FORM = 'organization-connector-account-form'
    const SAVE = 'organization-connector-account-save'
    const PROBLEM = 'organization-connector-account-problem'

    async function openPanel(
      overrides: Partial<OrganizationConnectorItem> = {},
    ) {
      payload.value!.connectors = [buildConnector(overrides)]

      const wrapper = await mountPage()

      await byTestId(wrapper, PANEL).trigger('click')
      await flushPromises()

      return wrapper
    }

    it('is not offered for a service that needs own sign-ins', async () => {
      const wrapper = await openPanel({ canShareAccount: false })

      expect(byTestId(wrapper, CHOICE).exists()).toBe(false)
      expect(byTestId(wrapper, 'organization-connector-app-open').exists())
        .toBe(true)
    })

    it('says what everybody sees before the key is saved, and offers chosen '
      + 'people next to it', async () => {
      const wrapper = await openPanel()

      expect(byTestId(wrapper, FORM).exists()).toBe(false)

      await byTestId(wrapper, CHOICE).setValue('shared')

      const warning = byTestId(
        wrapper,
        'organization-connector-account-warning',
      ).text()

      expect(warning).toContain('Everyone with access sees everything this '
        + 'account can see')
      expect(warning).toContain('shows the name of this account as the author')
      expect(byTestId(wrapper, FORM).exists()).toBe(true)

      await byTestId(wrapper, 'organization-connector-access')
        .setValue('chosen')
      await flushPromises()

      expect(mocks.fetch).toHaveBeenCalledWith(`${API_PATH}/5`, {
        method: 'PUT', body: { access: 'chosen' },
      })
    })

    it('saves the key only with the consent, and forgets it', async () => {
      const wrapper = await openPanel()

      await byTestId(wrapper, CHOICE).setValue('shared')
      await byTestId(wrapper, 'connector-header-value').setValue('key-12345')

      expect(byTestId(wrapper, SAVE).classes()).toContain('btn-disabled')

      await byTestId(wrapper, 'connector-consent-checkbox').setValue(true)
      await byTestId(wrapper, FORM).trigger('submit')
      await flushPromises()

      expect(mocks.fetch).toHaveBeenCalledWith(`${API_PATH}/5/account`, {
        method: 'PUT',
        body: {
          auth: { kind: 'bearer', token: 'key-12345' },
          consent: {
            accepted: true,
            version: CONNECTOR_CONSENT_VERSION,
            issuerHost: null,
          },
        },
      })
      expect((byTestId(wrapper, 'connector-header-value')
        .element as HTMLInputElement).value).toBe('')
    })

    it('keeps what was typed when the service refuses the key', async () => {
      const wrapper = await openPanel()

      await byTestId(wrapper, CHOICE).setValue('shared')
      await byTestId(wrapper, 'connector-header-value').setValue('key-12345')
      await byTestId(wrapper, 'connector-consent-checkbox').setValue(true)
      mocks.fetch.mockRejectedValueOnce(new Error('No'))
      await byTestId(wrapper, FORM).trigger('submit')
      await flushPromises()

      expect(mocks.error).toHaveBeenCalledOnce()
      expect((byTestId(wrapper, 'connector-header-value')
        .element as HTMLInputElement).value).toBe('key-12345')
    })

    it('shows a saved account and never a key', async () => {
      const wrapper = await openPanel({ account: 'ready', recentCalls: 1 })

      expect(byTestId(wrapper, 'organization-connector-usage-5').text())
        .toBe('One account for everyone. 1 call in the last 30 days.')
      expect(byTestId(wrapper, PROBLEM).exists()).toBe(false)
      expect(byTestId(wrapper, FORM).exists()).toBe(false)
      expect(byTestId(wrapper, CHOICE).attributes('disabled')).toBeDefined()

      await byTestId(wrapper, 'organization-connector-account-replace')
        .trigger('click')

      expect((byTestId(wrapper, 'connector-header-value')
        .element as HTMLInputElement).value).toBe('')
    })

    it('says when nobody can use it', async () => {
      const rejected = await openPanel({ account: 'rejected' })

      expect(byTestId(rejected, 'organization-connector-account-5').text())
        .toBe('Key not accepted')
      expect(byTestId(rejected, PROBLEM).text()).toContain('Replace the key')

      const outdated = await openPanel({ account: 'consent-outdated' })

      expect(byTestId(outdated, 'organization-connector-account-5').text())
        .toBe('Needs your consent')
    })

    it('follows a key that somebody else saves or deletes', async () => {
      const wrapper = await openPanel()
      const choice = () => {
        return (byTestId(wrapper, CHOICE).element as HTMLSelectElement).value
      }

      payload.value = {
        ...payload.value!, connectors: [buildConnector({ account: 'ready' })],
      }
      await flushPromises()

      expect(choice()).toBe('shared')
      expect(byTestId(wrapper, FORM).exists()).toBe(false)

      payload.value = { ...payload.value!, connectors: [buildConnector()] }
      await flushPromises()

      expect(choice()).toBe('own')
    })

    it('deletes the key after the countdown', async () => {
      const wrapper = await openPanel({ account: 'ready' })

      wrapper.findAllComponents({ name: 'UiCountdownButton' })
        .find(button => button.props('text') === 'Delete key')!
        .vm.$emit('confirm')
      await flushPromises()

      expect(mocks.fetch).toHaveBeenCalledWith(
        `${API_PATH}/5/account`,
        expect.objectContaining({ method: 'DELETE' }),
      )
    })
  })

  describe('a gateway in front of the server', () => {
    const GATEWAY = 'organization-connector-gateway'
    const NAMES = ['CF-Access-Client-Id', 'CF-Access-Client-Secret']

    async function openSignIn(
      overrides: Partial<OrganizationConnectorItem> = {},
    ) {
      payload.value!.connectors = [buildConnector({
        canHaveGateway: true, ...overrides,
      })]

      const wrapper = await mountPage()

      await byTestId(wrapper, 'organization-connector-sign-in-5')
        .trigger('click')
      await flushPromises()

      return wrapper
    }

    function valueOf(wrapper: VueWrapper, id: string) {
      return (byTestId(wrapper, id).element as HTMLInputElement).value
    }

    it('is not offered for a public service', async () => {
      const wrapper = await openSignIn({ canHaveGateway: false })

      expect(byTestId(wrapper, `${GATEWAY}-block-5`).exists()).toBe(false)
    })

    it('saves both headers and forgets the values', async () => {
      const wrapper = await openSignIn()

      await byTestId(wrapper, `${GATEWAY}-open`).trigger('click')
      expect(NAMES).toEqual([
        valueOf(wrapper, `${GATEWAY}-name-0`),
        valueOf(wrapper, `${GATEWAY}-name-1`),
      ])
      expect(byTestId(wrapper, `${GATEWAY}-value-1`).attributes('type'))
        .toBe('password')
      expect(byTestId(wrapper, `${GATEWAY}-help`).text())
        .toContain('sent only to mcp.notes.example')
      expect(byTestId(wrapper, `${GATEWAY}-save`).classes())
        .toContain('btn-disabled')
      await byTestId(wrapper, `${GATEWAY}-value-0`).setValue(' token-id ')
      await byTestId(wrapper, `${GATEWAY}-value-1`).setValue('token-secret')
      await byTestId(wrapper, `${GATEWAY}-form`).trigger('submit')
      await flushPromises()

      expect(mocks.fetch).toHaveBeenCalledWith(`${API_PATH}/5/gateway`, {
        method: 'PUT',
        body: {
          headers: [
            { name: NAMES[0], value: 'token-id' },
            { name: NAMES[1], value: 'token-secret' },
          ],
        },
      })
      expect(byTestId(wrapper, `${GATEWAY}-form`).exists()).toBe(false)
      await byTestId(wrapper, `${GATEWAY}-open`).trigger('click')
      expect(valueOf(wrapper, `${GATEWAY}-value-1`)).toBe('')
    })

    it('leaves out an empty second header', async () => {
      const wrapper = await openSignIn()

      await byTestId(wrapper, `${GATEWAY}-open`).trigger('click')
      await byTestId(wrapper, `${GATEWAY}-name-0`).setValue('X-Gate')
      await byTestId(wrapper, `${GATEWAY}-value-0`).setValue('token-one')
      await byTestId(wrapper, `${GATEWAY}-form`).trigger('submit')
      await flushPromises()

      expect(mocks.fetch).toHaveBeenCalledWith(
        `${API_PATH}/5/gateway`,
        expect.objectContaining({
          body: { headers: [{ name: 'X-Gate', value: 'token-one' }] },
        }),
      )
    })

    it('keeps what was typed when the gateway refuses it', async () => {
      const wrapper = await openSignIn()

      await byTestId(wrapper, `${GATEWAY}-open`).trigger('click')
      await byTestId(wrapper, `${GATEWAY}-value-0`).setValue('token-id')
      mocks.fetch.mockRejectedValueOnce(new Error('No'))
      await byTestId(wrapper, `${GATEWAY}-form`).trigger('submit')
      await flushPromises()

      expect(valueOf(wrapper, `${GATEWAY}-value-0`)).toBe('token-id')
      expect(mocks.error).toHaveBeenCalledOnce()
    })

    it('shows the saved names and deletes them', async () => {
      const wrapper = await openSignIn({
        gatewayHeaderNames: NAMES, canHaveGateway: false,
      })

      expect(byTestId(wrapper, `${GATEWAY}-details`).text())
        .toContain(NAMES.join(', '))
      wrapper.findAllComponents({ name: 'UiCountdownButton' })
        .find(button => button.props('text') === 'Delete headers')!
        .vm.$emit('confirm')
      await flushPromises()

      expect(mocks.fetch).toHaveBeenCalledWith(
        `${API_PATH}/5/gateway`,
        expect.objectContaining({ method: 'DELETE' }),
      )
    })
  })
})
