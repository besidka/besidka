import { mountSuspended } from '@nuxt/test-utils/runtime'
import { enableAutoUnmount } from '@vue/test-utils'
import { afterEach, describe, expect, it } from 'vitest'
import ConnectorPickerGoogleNotice from '../../../../app/components/ChatInput/ConnectorPickerGoogleNotice.vue'
import {
  getGoogleToolsUnavailableActions,
  getGoogleToolsUnavailableNote,
} from '#shared/utils/google-tools-availability'

enableAutoUnmount(afterEach)

const REASON = 'model_may_not_receive_google_data'

async function mountNotice(
  providerId: string | null,
  options: { isGateway?: boolean, hasGeminiKey?: boolean } = {},
) {
  const isGateway = options.isGateway === true

  return await mountSuspended(ConnectorPickerGoogleNotice, {
    props: {
      note: getGoogleToolsUnavailableNote(REASON, { providerId, isGateway })!,
      actions: getGoogleToolsUnavailableActions(REASON, {
        recipientProviderId: providerId,
        isGateway,
        hasGeminiKey: options.hasGeminiKey === true,
        geminiPaidTierConfirmed: false,
      }),
    },
    global: {
      stubs: {
        ProfileKeysGeminiPaidTier: {
          template: '<div data-testid="gemini-paid-tier-stub" />',
        },
      },
    },
  })
}

function byId(
  wrapper: Awaited<ReturnType<typeof mountNotice>>,
  id: string,
) {
  return wrapper.find(`[data-testid="${id}"]`)
}

describe('ChatInput/ConnectorPickerGoogleNotice', () => {
  it.each([
    ['deepseek', 'DeepSeek may use API inputs for training'],
    ['moonshotai', 'Moonshot AI may use API inputs for training'],
    ['qwen', 'Besidka does not send Google data to Qwen'],
  ])('says why %s gets no Google data, which models do, and that the '
    + 'switches come back', async (providerId, reason) => {
    const wrapper = await mountNotice(providerId)

    const status = wrapper.get('[role="status"]')

    expect(status.text()).toContain('Google is off in this chat for now')
    expect(status.text()).toContain(reason)
    expect(status.find('a, button, input').exists()).toBe(false)
    expect(wrapper.text()).toContain('Google is off in this chat for now')
    expect(wrapper.text()).toContain(reason)
    expect(wrapper.text())
      .toContain('Pick Anthropic, OpenAI, xAI or Gemini on a paid key.')
    expect(wrapper.text()).toContain('are kept and come back')
    expect(byId(wrapper, 'connector-picker-google-action-keys').exists())
      .toBe(false)
    expect(byId(wrapper, 'gemini-paid-tier-stub').exists()).toBe(false)
  })

  it('emits navigate from the keys link and choose-model from the model '
    + 'button', async () => {
    const wrapper = await mountNotice(null, { isGateway: true })
    const link = byId(wrapper, 'connector-picker-google-action-keys')
    const button = byId(wrapper, 'connector-picker-google-action-model')

    for (const control of [link, button]) {
      expect(control.classes()).toEqual(expect.arrayContaining([
        'btn',
        'btn-sm',
        'pointer-coarse:min-h-12',
      ]))
    }

    expect(link.html()).toContain('/profile/keys?provider=google')
    await link.trigger('click')

    expect(wrapper.emitted('navigate')).toHaveLength(1)
    expect(wrapper.emitted('choose-model')).toBeUndefined()

    await button.trigger('click')

    expect(wrapper.emitted('choose-model')).toHaveLength(1)
  })

  it('shows the paid-tier confirmation for Gemini and no model button',
    async () => {
      const wrapper = await mountNotice('google', { hasGeminiKey: true })

      expect(byId(wrapper, 'gemini-paid-tier-stub').classes())
        .toContain('text-base-content')
      expect(byId(wrapper, 'connector-picker-google-action-keys').exists())
        .toBe(true)
      expect(byId(wrapper, 'connector-picker-google-action-model').exists())
        .toBe(false)
    })
})
