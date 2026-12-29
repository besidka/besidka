import { mountSuspended } from '@nuxt/test-utils/runtime'
import { describe, expect, it } from 'vitest'
import type { ChatErrorPayload } from '#shared/types/chat-errors.d'
import ErrorCard from '../../../../app/components/Chat/ErrorCard.vue'

function mountErrorCard(error: ChatErrorPayload | null) {
  return mountSuspended(ErrorCard, {
    props: { error },
  })
}

describe('Chat/ErrorCard', () => {
  it('renders nothing when there is no error', async () => {
    const wrapper = await mountErrorCard(null)

    expect(wrapper.find('.alert').exists()).toBe(false)
  })

  it('renders the message, why, fix and request id as separate lines', async () => {
    const wrapper = await mountErrorCard({
      code: 'provider-unavailable',
      message: 'The provider is unavailable.',
      why: 'The provider rejected the request.',
      fix: 'Try again later.',
      requestId: 'req-123',
    })
    const alert = wrapper.get('.alert.alert-error')
    const lines = alert.findAll('p').map(paragraph => paragraph.text())

    expect(lines).toEqual([
      'The provider is unavailable.',
      'The provider rejected the request.',
      'Try again later.',
      'Request ID: req-123',
    ])
  })

  it('shows only the message when nothing else is set', async () => {
    const wrapper = await mountErrorCard({
      code: 'unknown',
      message: 'Image generation failed. Revise the prompt or try a'
        + ' different provider.',
    })
    const lines = wrapper.findAll('p').map(paragraph => paragraph.text())

    expect(lines).toEqual([
      'Image generation failed. Revise the prompt or try a different'
      + ' provider.',
    ])
  })

  it('prefers the provider request id over the request id', async () => {
    const wrapper = await mountErrorCard({
      code: 'unknown',
      message: 'Something failed.',
      requestId: 'req-123',
      providerRequestId: 'provider-req-456',
    })
    const lines = wrapper.findAll('p').map(paragraph => paragraph.text())

    expect(lines).toEqual([
      'Something failed.',
      'Provider request ID: provider-req-456',
    ])
  })
})

describe('Chat/ErrorCard action', () => {
  it('shows no action on a card that is not actionable', async () => {
    const wrapper = await mountSuspended(ErrorCard, {
      props: {
        error: {
          code: 'provider-auth',
          message: 'Anthropic did not accept your API key.',
          providerId: 'anthropic',
        },
      },
    })

    expect(wrapper.find('[data-testid="chat-error-action"]').exists())
      .toBe(false)
  })

  it('shows one action on the latest error', async () => {
    const wrapper = await mountSuspended(ErrorCard, {
      props: {
        actionable: true,
        error: {
          code: 'provider-auth',
          message: 'Anthropic did not accept your API key.',
          providerId: 'anthropic',
          requestId: 'req-action',
        },
      },
    })

    expect(wrapper.get('[data-testid="chat-error-action"]').text())
      .toBe('Check Anthropic key')
  })

  it('offers an own key at a limit of free access', async () => {
    const wrapper = await mountSuspended(ErrorCard, {
      props: {
        actionable: true,
        error: {
          code: 'free-access-limit',
          message: 'You have used your free messages for today',
          providerId: 'anthropic',
          keyOwner: 'site',
          isOwnKeyOffered: true,
        },
      },
    })

    expect(wrapper.get('[data-testid="chat-error-action"]').text())
      .toBe('Add your own key')
  })

  it('never offers the default of the site, which may have no key', async () => {
    const { features } = useFeatures()

    features.value = {
      ...features.value!,
      defaultModels: { chat: 'claude-haiku-5-5' },
    }

    const wrapper = await mountSuspended(ErrorCard, {
      props: {
        actionable: true,
        error: {
          code: 'provider-quota-exceeded',
          message: 'Google AI Studio has no quota left.',
          providerId: 'google',
        },
      },
    })

    expect(wrapper.get('[data-testid="chat-error-action"]').text())
      .toContain('Switch to Gemini')
  })

  it('opens the model picker for a model the account cannot use', async () => {
    const nuxtApp = useNuxtApp()
    let isPickerOpened = false

    nuxtApp.hook('chat-input:open-model-picker', () => {
      isPickerOpened = true
    })

    const wrapper = await mountSuspended(ErrorCard, {
      props: {
        actionable: true,
        error: {
          code: 'provider-model-not-found',
          message: 'OpenAI does not offer this model to your account.',
          providerId: 'openai',
        },
      },
    })

    await wrapper.get('[data-testid="chat-error-action"]').trigger('click')

    expect(isPickerOpened).toBe(true)
  })
})
