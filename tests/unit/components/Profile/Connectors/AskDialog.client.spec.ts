import { mockNuxtImport, mountSuspended } from '@nuxt/test-utils/runtime'
import { enableAutoUnmount, flushPromises } from '@vue/test-utils'
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import AskDialog from '../../../../../app/components/Profile/Connectors/AskDialog.client.vue'
import type { ConnectorAsk } from '~/composables/connector-requests'

enableAutoUnmount(afterEach)

const mocks = vi.hoisted(() => ({
  fetch: vi.fn(),
  refresh: vi.fn(),
  success: vi.fn(),
  error: vi.fn(),
}))

mockNuxtImport('$fetch', () => mocks.fetch)
mockNuxtImport('refreshConnectors', () => mocks.refresh)
mockNuxtImport('useSuccessMessage', () => mocks.success)
mockNuxtImport('reportConnectorError', () => mocks.error)

const ENTRY: ConnectorAsk = {
  title: 'Tracker',
  host: 'mcp.tracker.example.com',
  target: { registryId: 'io.example/tracker@1.0.0' },
}

async function mountDialog(ask: ConnectorAsk | null) {
  const wrapper = await mountSuspended(AskDialog, {
    props: { ask, organizationName: 'Acme' },
    global: { stubs: { teleport: true } },
  })
  const get = (id: string) => wrapper.get(`[data-testid="${id}"]`)

  return { wrapper, get }
}

describe('Profile/Connectors/AskDialog', () => {
  beforeEach(() => {
    vi.clearAllMocks()
    mocks.fetch.mockResolvedValue({ success: true })
  })

  it('asks for the picked entry once there is a reason', async () => {
    const { wrapper, get } = await mountDialog(ENTRY)

    expect(wrapper.text()).toContain('mcp.tracker.example.com')
    expect(wrapper.text()).toContain('The owners and admins of Acme see')
    expect(wrapper.find('[data-testid="connector-ask-url"]').exists())
      .toBe(false)
    expect(get('connector-ask-submit').attributes('disabled')).toBeDefined()

    await get('connector-ask-reason').setValue('  For my sprint  ')
    await get('connector-ask-form').trigger('submit')
    await flushPromises()

    expect(mocks.fetch).toHaveBeenCalledWith('/api/v1/connectors/requests', {
      method: 'POST',
      body: {
        registryId: 'io.example/tracker@1.0.0', reason: 'For my sprint',
      },
    })
    expect(mocks.refresh).toHaveBeenCalledOnce()
    expect(wrapper.emitted('sent')).toHaveLength(1)
  })

  it('asks by address and refuses one without https', async () => {
    const { get } = await mountDialog(null)

    await get('connector-ask-reason').setValue('Why')
    await get('connector-ask-url').setValue('http://mcp.example.com')
    await get('connector-ask-form').trigger('submit')

    expect(mocks.fetch).not.toHaveBeenCalled()
    expect(get('connector-ask-url').attributes('aria-invalid')).toBe('true')

    await get('connector-ask-url').setValue('https://mcp.example.com/mcp')
    await get('connector-ask-form').trigger('submit')
    await flushPromises()

    expect(mocks.fetch.mock.calls[0]![1].body).toEqual({
      url: 'https://mcp.example.com/mcp', reason: 'Why',
    })
  })

  it('asks for the address of a connection of one\'s own', async () => {
    mocks.fetch.mockRejectedValueOnce({
      data: {
        message: 'Type the address that your colleagues can use',
        data: { code: 'CONNECTOR_REQUEST_ADDRESS_NEEDED' },
      },
    })

    const { wrapper, get } = await mountDialog({
      ...ENTRY, target: { connectorId: 'abc' },
    })

    await get('connector-ask-reason').setValue('Why')
    await get('connector-ask-form').trigger('submit')
    await flushPromises()

    expect(mocks.error).not.toHaveBeenCalled()
    expect(get('connector-ask-url').attributes('aria-invalid')).toBe('true')
    expect(wrapper.text()).toContain('address that your colleagues can use')

    await get('connector-ask-url').setValue('https://mcp.example.com/mcp')
    await get('connector-ask-form').trigger('submit')
    await flushPromises()

    expect(mocks.fetch.mock.calls[1]![1].body).toEqual({
      url: 'https://mcp.example.com/mcp', title: 'Tracker', reason: 'Why',
    })
  })

  it('stays open with the text when the server refuses', async () => {
    mocks.fetch.mockRejectedValue(new Error('No'))

    const { wrapper, get } = await mountDialog(ENTRY)

    await get('connector-ask-reason').setValue('Why')
    await get('connector-ask-form').trigger('submit')
    await flushPromises()

    expect(mocks.error).toHaveBeenCalledOnce()
    expect(wrapper.emitted('sent')).toBeUndefined()
    expect((get('connector-ask-reason').element as HTMLTextAreaElement).value)
      .toBe('Why')
  })
})
