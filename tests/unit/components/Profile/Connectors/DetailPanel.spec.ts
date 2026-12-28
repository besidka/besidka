import { mockNuxtImport, mountSuspended } from '@nuxt/test-utils/runtime'
import { enableAutoUnmount, flushPromises } from '@vue/test-utils'
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import { computed, ref } from 'vue'
import DetailPanel from '../../../../../app/components/Profile/Connectors/DetailPanel.vue'
import type {
  ConnectorPageItem,
  ConnectorToolsListing,
} from '#shared/types/connectors.d'
import {
  createConnectorItem,
  createReviewTool,
  createToolsReview,
} from '../../../../setup/helpers/connectors-ui'

enableAutoUnmount(afterEach)

const mocks = vi.hoisted(() => ({
  fetch: vi.fn(),
  refreshConnectors: vi.fn(),
  confirm: vi.fn(),
  success: vi.fn(),
  error: vi.fn(),
  connectOpen: vi.fn(),
  sidePanelClose: vi.fn(),
}))

const connector = ref<ConnectorPageItem | null>(createConnectorItem())
let listing: ConnectorToolsListing = createToolsReview()

mockNuxtImport('$fetch', () => mocks.fetch)
mockNuxtImport('refreshConnectors', () => mocks.refreshConnectors)
mockNuxtImport('useConfirm', () => mocks.confirm)
mockNuxtImport('useSuccessMessage', () => mocks.success)
mockNuxtImport('useErrorMessage', () => mocks.error)
mockNuxtImport('useConnectorById', () => {
  return () => computed(() => connector.value)
})
mockNuxtImport('useConnectorConnect', () => {
  return () => ({
    targetId: ref(null),
    open: mocks.connectOpen,
    close: vi.fn(),
  })
})
mockNuxtImport('useSidePanel', () => {
  return () => ({ close: mocks.sidePanelClose })
})

async function mountPanel() {
  const wrapper = await mountSuspended(DetailPanel, {
    props: { connectorId: 'conn1' },
  })

  await flushPromises()

  return wrapper
}

function toolRows(wrapper: Awaited<ReturnType<typeof mountPanel>>) {
  return wrapper.findAll('[data-testid="tool-permissions-row"]')
}

function toolRow(
  wrapper: Awaited<ReturnType<typeof mountPanel>>,
  name: string,
) {
  return wrapper.get(
    `[data-testid="tool-permissions-row"][data-tool-name="${name}"]`,
  )
}

function callsTo(suffix: string) {
  return mocks.fetch.mock.calls.filter(([url]) => {
    return String(url).endsWith(suffix)
  })
}

describe('Profile/Connectors/DetailPanel', () => {
  beforeEach(() => {
    connector.value = createConnectorItem({ enabled: true })
    listing = createToolsReview({
      tools: [
        createReviewTool({ name: 'search_issues' }),
        createReviewTool({
          name: 'update_issue',
          title: 'Update issue',
          readOnly: false,
          alwaysAllowed: true,
        }),
        createReviewTool({
          name: 'delete_issue',
          readOnly: false,
          alwaysAsk: true,
          enabled: false,
        }),
      ],
    })
    mocks.fetch.mockReset().mockImplementation(async (url: string) => {
      return String(url).endsWith('/tools/list') ? listing : {}
    })
    mocks.refreshConnectors.mockReset().mockResolvedValue(undefined)
    mocks.confirm.mockReset().mockResolvedValue({ label: 'OK', index: 0 })
    mocks.success.mockReset()
    mocks.error.mockReset()
    mocks.connectOpen.mockReset()
    mocks.sidePanelClose.mockReset()
  })

  it('lists the reviewed tools with the server labels, switches and the '
    + 'Always allow state as plain text', async () => {
    listing = createToolsReview({
      tools: [
        createReviewTool({
          name: 'search_issues',
          description: '<img src=x onerror=alert(1)> Search',
        }),
        createReviewTool({
          name: 'update_issue',
          title: 'Update issue',
          readOnly: false,
          alwaysAllowed: true,
        }),
      ],
    })

    const wrapper = await mountPanel()
    const tools = toolRows(wrapper)

    expect(callsTo('/tools/list')[0]?.[1]).toEqual({ method: 'POST' })
    expect(tools).toHaveLength(2)
    expect(tools[0]!.text()).toContain('Read-only')
    expect(tools[0]!.text()).toContain('<img src=x onerror=alert(1)>')
    expect(tools[0]!.find('img').exists()).toBe(false)
    expect(tools[1]!.text()).toContain('Changes data')
    expect(tools[1]!.get('[role="radio"][aria-checked="true"]')
      .attributes('data-mode')).toBe('allow')
    expect(wrapper.find('[data-testid="tool-permissions-group-read"]')
      .text()).toContain('Read-only')
    expect(wrapper.find('[data-testid="tool-permissions-group-write"]')
      .text()).toContain('Write')
    expect(wrapper.get('[data-testid="connector-tools-counter"]').text())
      .toContain('2 of 2 on')
  })

  it('lets the delete and share group take Always allow, with a warning',
    async () => {
      const wrapper = await mountPanel()
      const group = wrapper.get(
        '[data-testid="tool-permissions-group-delete-share"]',
      )

      expect(group.text()).toContain('Delete and share')
      expect(group.find('[data-testid="tool-permissions-group-warning-'
        + 'delete-share"]').text()).toContain('without asking you')
      expect(group.get('[data-testid="tool-permissions-group-select-'
        + 'delete-share"]')
        .findAll('option')
        .map(option => option.text()))
        .toEqual(['Blocked', 'Needs approval', 'Always allow'])
      expect(wrapper.find('[data-testid="tool-permissions-group-warning-'
        + 'write"]').exists()).toBe(false)

      const allow = toolRow(wrapper, 'delete_issue')
        .get('[data-testid="tool-permission-option-allow"]')

      expect(allow.attributes('aria-disabled')).toBe('false')

      await allow.trigger('click')
      await flushPromises()

      expect(callsTo('/tools/settings')[0]?.[1]).toEqual({
        method: 'POST',
        body: { tools: [{ name: 'delete_issue', mode: 'allow' }] },
      })
    })

  it('sets a group to Always allow for every tool that takes it',
    async () => {
      listing = createToolsReview({
        tools: [
          createReviewTool({ name: 'search_issues' }),
          createReviewTool({ name: 'list_projects', mode: 'blocked' }),
          createReviewTool({ name: 'get_issue', alwaysAllowed: true }),
        ],
      })

      const wrapper = await mountPanel()
      const select = wrapper.get(
        '[data-testid="tool-permissions-group-select-read"]',
      )

      await select.setValue('allow')
      await flushPromises()

      expect(callsTo('/tools/settings')[0]?.[1]).toEqual({
        method: 'POST',
        body: {
          tools: [
            { name: 'search_issues', mode: 'allow' },
            { name: 'list_projects', mode: 'allow' },
          ],
        },
      })
      expect((select.element as HTMLSelectElement).value).toBe('allow')
      expect(mocks.refreshConnectors).toHaveBeenCalled()
    })

  it('reloads the tools and reports when a change is refused', async () => {
    mocks.fetch.mockImplementation(async (url: string) => {
      if (String(url).endsWith('/tools/settings')) {
        throw Object.assign(new Error('refused'), {
          data: { message: 'This tool cannot be set to Always allow' },
        })
      }

      return listing
    })

    const wrapper = await mountPanel()
    const listCalls = callsTo('/tools/list').length

    await toolRow(wrapper, 'search_issues')
      .get('[data-testid="tool-permission-option-allow"]')
      .trigger('click')
    await flushPromises()

    expect(callsTo('/tools/list').length).toBe(listCalls + 1)
    expect(toolRow(wrapper, 'search_issues')
      .get('[role="radio"][aria-checked="true"]')
      .attributes('data-mode')).toBe('ask')
  })

  it('sets one tool to Needs approval and another to Blocked', async () => {
    const wrapper = await mountPanel()

    await toolRow(wrapper, 'update_issue')
      .get('[data-testid="tool-permission-option-ask"]')
      .trigger('click')
    await flushPromises()

    expect(callsTo('/tools/settings')[0]?.[1]).toEqual({
      method: 'POST',
      body: { tools: [{ name: 'update_issue', mode: 'ask' }] },
    })
    expect(toolRow(wrapper, 'update_issue')
      .get('[role="radio"][aria-checked="true"]')
      .attributes('data-mode')).toBe('ask')

    await toolRow(wrapper, 'search_issues')
      .get('[data-testid="tool-permission-option-blocked"]')
      .trigger('click')
    await flushPromises()

    expect(callsTo('/tools/settings')[1]?.[1]).toEqual({
      method: 'POST',
      body: { tools: [{ name: 'search_issues', mode: 'blocked' }] },
    })
    expect(wrapper.get('[data-testid="connector-tools-counter"]').text())
      .toContain('1 of 3 on')
  })

  it('shows changed tools for review and accepts them with the review '
    + 'token', async () => {
    connector.value = createConnectorItem({ status: 'drifted' })
    listing = createToolsReview({
      reviewToken: 'b'.repeat(64),
      tools: [
        createReviewTool({ name: 'search_issues' }),
        createReviewTool({
          name: 'update_issue',
          change: 'changed',
          readOnly: false,
          description: 'Now also closes issues',
        }),
        createReviewTool({ name: 'export', change: 'added' }),
      ],
      removed: ['old_tool'],
    })

    const wrapper = await mountPanel()
    const review = wrapper.get('[data-testid="connector-tool-review"]')

    expect(review.text()).toContain('Tools changed')
    expect(review.findAll('[data-testid="connector-tool-review-item"]'))
      .toHaveLength(2)
    expect(review.text()).toContain('Now also closes issues')
    expect(review.text()).toContain('New tool')
    expect(review.get('[data-testid="connector-tool-review-removed"]').text())
      .toContain('old_tool')
    expect(toolRows(wrapper)).toHaveLength(1)
    expect(wrapper.get('[data-testid="connector-detail-toggle"]')
      .attributes('disabled')).toBeDefined()

    await review.get('[data-testid="connector-tool-review-accept"]')
      .trigger('click')
    await flushPromises()

    expect(callsTo('/tools/review')[0]?.[1]).toEqual({
      method: 'POST',
      body: { decision: 'accept', reviewToken: 'b'.repeat(64) },
    })
    expect(callsTo('/tools/list').length).toBeGreaterThan(1)
  })

  it('offers the first review with Keep disabled', async () => {
    connector.value = createConnectorItem({ enabled: false })
    listing = createToolsReview({
      isBaselined: false,
      tools: [createReviewTool({ change: 'new', enabled: false })],
    })

    const wrapper = await mountPanel()

    expect(wrapper.get('[data-testid="connector-tool-review"]').text())
      .toContain('Review the tools')
    expect(wrapper.find('[data-testid="connector-tools"]').exists())
      .toBe(false)
    expect(wrapper.get('[data-testid="connector-detail-toggle"]')
      .attributes('disabled')).toBeDefined()

    await wrapper.get('[data-testid="connector-tool-review-keep"]')
      .trigger('click')
    await flushPromises()

    expect(callsTo('/tools/review')[0]?.[1]).toMatchObject({
      body: { decision: 'keep-disabled' },
    })
  })

  it('asks to connect when the tools cannot be listed', async () => {
    connector.value = createConnectorItem({
      consent: { state: 'withdrawn', issuerHost: null, givenAt: null },
    })
    listing = {
      state: 'unavailable',
      code: 'CONNECTOR_CONSENT_REQUIRED',
      message: 'Consent is required for this connector',
    }

    const wrapper = await mountPanel()
    const unavailable = wrapper.get(
      '[data-testid="connector-detail-tools-unavailable"]',
    )

    expect(unavailable.text()).toContain('Consent is required')
    expect(wrapper.get('[data-testid="connector-detail-consent"]').text())
      .toContain('withdrew')

    await unavailable.get('button').trigger('click')

    expect(mocks.connectOpen).toHaveBeenCalledWith('conn1')
  })

  it('opens the consent again when its text changed', async () => {
    connector.value = createConnectorItem({
      consent: {
        state: 'outdated',
        issuerHost: 'mcp.linear.app',
        givenAt: '2026-11-15T10:00:00.000Z',
      },
    })
    listing = {
      state: 'unavailable',
      code: 'CONNECTOR_CONSENT_REQUIRED',
      message: 'Consent is required for this connector',
    }

    const wrapper = await mountPanel()

    expect(wrapper.get('[data-testid="connector-detail-consent"]').text())
      .toContain('until you agree again')
    expect(wrapper.get('[data-testid="connector-detail-tools-unavailable"]')
      .find('button').exists()).toBe(false)
    expect(wrapper.find('[data-testid="connector-detail-withdraw"]').exists())
      .toBe(false)

    await wrapper.get('[data-testid="connector-detail-review-consent"]')
      .trigger('click')

    expect(mocks.connectOpen).toHaveBeenCalledWith('conn1')
  })

  it('withdraws the consent and deletes after a confirmation', async () => {
    const wrapper = await mountPanel()

    await wrapper.get('[data-testid="connector-detail-withdraw"]')
      .trigger('click')
    await flushPromises()

    expect(callsTo('/consent/withdraw')).toHaveLength(1)

    await wrapper.get('[data-testid="connector-detail-delete"]')
      .trigger('click')
    await flushPromises()

    expect(callsTo('/delete/bulk')[0]?.[1]).toEqual({
      method: 'POST',
      body: { ids: ['conn1'] },
    })
    expect(mocks.sidePanelClose).toHaveBeenCalled()

    mocks.confirm.mockResolvedValue(null)
    await wrapper.get('[data-testid="connector-detail-disconnect"]')
      .trigger('click')
    await flushPromises()

    expect(callsTo('/disconnect')).toHaveLength(0)
  })

  it('names the app that added the connector over MCP', async () => {
    connector.value = createConnectorItem({
      createdVia: 'mcp',
      addedByApp: 'Claude',
    })

    const wrapper = await mountPanel()

    expect(wrapper.get('[data-testid="connector-detail-added-by"]').text())
      .toContain('Added by Claude')
  })

  it('shows the tool mode and saves a change in the app only', async () => {
    const wrapper = await mountPanel()

    expect((wrapper.get('[data-testid="connector-detail-mode-auto"]')
      .element as HTMLInputElement).checked).toBe(true)
    expect(wrapper.get('[data-testid="connector-detail-mode-hint"]').text())
      .toContain('Available in every chat')

    await wrapper.get('[data-testid="connector-detail-mode-always-on"]')
      .trigger('change')
    await flushPromises()

    expect(mocks.fetch).toHaveBeenCalledWith('/api/v1/connectors/conn1', {
      method: 'PATCH',
      body: { toolMode: 'always-on' },
    })
    expect(mocks.refreshConnectors).toHaveBeenCalled()
  })

  it('offers Manual, Auto and Always on and checks the current mode', async () => {
    connector.value = createConnectorItem({ toolMode: 'manual' })

    const wrapper = await mountPanel()
    const radios = wrapper.findAll('[name="connector-detail-mode"]')

    expect(radios.map(radio => radio.attributes('aria-label')))
      .toEqual(['Manual', 'Auto', 'Always on'])
    expect((wrapper.get('[data-testid="connector-detail-mode-manual"]')
      .element as HTMLInputElement).checked).toBe(true)
    expect((wrapper.get('[data-testid="connector-detail-mode-auto"]')
      .element as HTMLInputElement).checked).toBe(false)
  })

  it('explains in the Use in chats row what each mode does when enabled', async () => {
    const hints = {
      'manual': 'Turn it on in a chat\'s + menu',
      'auto': 'Available in every chat. Switch it off for one chat',
      'always-on': 'Its tools go with every message',
    } as const

    for (const [toolMode, hint] of Object.entries(hints)) {
      connector.value = createConnectorItem({
        enabled: true,
        toolMode: toolMode as keyof typeof hints,
      })

      const wrapper = await mountPanel()

      expect(wrapper.text()).toContain(hint)
    }
  })

  it('does not save the mode the connector already has', async () => {
    const wrapper = await mountPanel()

    mocks.fetch.mockClear()
    await wrapper.get('[data-testid="connector-detail-mode-auto"]')
      .trigger('change')
    await flushPromises()

    expect(callsTo('/api/v1/connectors/conn1')).toHaveLength(0)
  })

  describe('a sign-in for an organization', () => {
    beforeEach(() => {
      connector.value = createConnectorItem({
        organizationConnectorId: '5', enabled: true,
      })
      listing = {
        ...createToolsReview({ isBaselined: false }),
        organization: { name: 'Acme', offTools: 2 },
      }
    })

    it('needs no review and says how many tools the organization keeps off',
      async () => {
        const text = (await mountPanel()).text()

        expect(text).toContain('Acme')
        expect(text).toContain('2 more tools are off in Acme')
        expect(text).not.toContain('Review')
      })

    it('is deleted with Disconnect and has no Delete of its own', async () => {
      const wrapper = await mountPanel()

      expect(wrapper.find('[data-testid="connector-detail-delete"]').exists())
        .toBe(false)

      await wrapper.get('[data-testid="connector-detail-disconnect"]')
        .trigger('click')
      await flushPromises()

      expect(mocks.confirm).toHaveBeenCalledWith(expect.objectContaining({
        text: 'Disconnect Linear?',
      }))
      expect(mocks.fetch).toHaveBeenCalledWith(
        '/api/v1/connectors/delete/bulk',
        { method: 'POST', body: { ids: ['conn1'] } },
      )
      expect(mocks.sidePanelClose).toHaveBeenCalled()
    })
  })

  it('leaves only the settings of the member where one account is used',
    async () => {
      connector.value = createConnectorItem({
        authType: 'shared', organizationConnectorId: '5', enabled: true,
      })

      const wrapper = await mountPanel()

      expect(wrapper.text()).toContain('Uses the account of your organization')
      expect(wrapper.get('[data-testid="connector-detail-consent"]').text())
        .toContain('An owner or admin agreed for your organization')
      expect(wrapper.find('[data-testid="connector-detail-toggle"]').exists())
        .toBe(true)

      for (const id of ['withdraw', 'review-consent', 'connect', 'disconnect',
        'delete']) {
        expect(wrapper.find(`[data-testid="connector-detail-${id}"]`).exists())
          .toBe(false)
      }
    })
})
