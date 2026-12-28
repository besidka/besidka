import { mountSuspended } from '@nuxt/test-utils/runtime'
import { afterEach, describe, expect, it } from 'vitest'
import type { UIMessage } from 'ai'
import { CONNECTOR_SIGN_IN_TOOL_NAME } from '#shared/utils/connector-sign-in'
import ConnectorsNotice from '../../../../app/components/Chat/ConnectorsNotice.vue'

function createMessage(parts: unknown[]): UIMessage {
  return { id: 'msg-1', role: 'assistant', parts } as UIMessage
}

describe('Chat/ConnectorsNotice', () => {
  it('renders nothing without the notice part', async () => {
    const wrapper = await mountSuspended(ConnectorsNotice, {
      props: { message: createMessage([{ type: 'text', text: 'Answer' }]) },
    })

    expect(wrapper.find('[data-testid="connectors-notice"]').exists())
      .toBe(false)
  })

  it('renders each line as muted plain text', async () => {
    const wrapper = await mountSuspended(ConnectorsNotice, {
      props: {
        message: createMessage([{
          type: 'data-connectors-notice',
          data: {
            lines: [
              'Connectors are off for this message',
              '<b>Notion</b> was skipped',
            ],
          },
        }]),
      },
    })
    const lines = wrapper.findAll('[data-testid="connectors-notice-line"]')

    expect(lines).toHaveLength(2)
    expect(lines[0]!.text()).toBe('Connectors are off for this message')
    expect(lines[1]!.text()).toBe('<b>Notion</b> was skipped')
    expect(wrapper.find('b').exists()).toBe(false)
    expect(wrapper.get('[data-testid="connectors-notice"]').classes())
      .toContain('text-base-content/60')
    expect(wrapper.find('[data-testid="connectors-notice-consent"]').exists())
      .toBe(false)
  })

  it('names the connector that needs consent and links to its panel',
    async () => {
      const wrapper = await mountSuspended(ConnectorsNotice, {
        props: {
          message: createMessage([]),
          consentConnectors: [{ id: 'conn1', title: '<b>Linear</b>' }],
        },
      })
      const link = wrapper.get(
        '[data-testid="connectors-notice-consent-link"]',
      )

      expect(wrapper.get('[data-testid="connectors-notice-consent-text"]')
        .text()).toBe(
        '<b>Linear</b> needs your consent before the model can use it.',
      )
      expect(link.text()).toBe('Review consent')
      expect(link.attributes('href')).toBe('/chats/connectors?connector=conn1')
      expect(wrapper.find('b').exists()).toBe(false)
    })

  describe('a connector of the organization that needs a sign-in', () => {
    const SIGN_IN = '[data-testid="connectors-notice-sign-in"]'
    const message = createMessage([{
      type: `tool-${CONNECTOR_SIGN_IN_TOOL_NAME}`,
      toolCallId: 'call-1',
      state: 'output-available',
      input: { number: 1 },
      output: { connector: { id: '5', title: 'Notes' }, message: 'x' },
    }])

    function setLibrary(connectionId: string | null) {
      useNuxtData(CONNECTORS_LIBRARY_KEY).data.value = {
        connectors: [{ id: 'conn1', status: 'ready' }],
        organization: {
          organizationName: 'Acme',
          rule: 'listed',
          listed: [{
            id: '5',
            title: 'Notes',
            host: 'mcp.notes.example',
            presetId: null,
            connectionId,
          }],
          refusals: {},
        },
      }
    }

    afterEach(() => {
      useNuxtData(CONNECTORS_LIBRARY_KEY).data.value = undefined
    })

    it('shows a link to the sign-in', async () => {
      setLibrary(null)

      const wrapper = await mountSuspended(ConnectorsNotice, {
        props: { message },
      })
      const link = wrapper.get(
        '[data-testid="connectors-notice-sign-in-link"]',
      )

      expect(wrapper.get(SIGN_IN).text())
        .toContain('Notes needs your sign-in before the model can use it.')
      expect(link.text()).toBe('Sign in')
      expect(link.attributes('aria-label')).toBe('Sign in to Notes')
      expect(link.attributes('href'))
        .toContain('/chats/connectors?sign-in=5')
    })

    it('goes away once the person is signed in', async () => {
      setLibrary('conn1')

      const wrapper = await mountSuspended(ConnectorsNotice, {
        props: { message },
      })

      expect(wrapper.find(SIGN_IN).exists()).toBe(false)
    })
  })
})
