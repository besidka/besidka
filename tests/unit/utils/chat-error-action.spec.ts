import { describe, expect, it } from 'vitest'
import type { ChatErrorPayload } from '#shared/types/chat-errors.d'
import {
  buildChatErrorEventTarget,
  markChatErrorShown,
  resolveChatErrorAction,
} from '../../../app/utils/chat-error-action'

const context = {
  currentModelId: 'gemini-3.5-pro-preview',
  fallbackModelId: 'gemini-3.5-flash-lite',
  fallbackModelName: 'Gemini 2.5 Flash-Lite',
}

function error(
  code: ChatErrorPayload['code'],
  providerId?: ChatErrorPayload['providerId'],
): ChatErrorPayload {
  return { code, message: 'Failed.', providerId }
}

describe('resolveChatErrorAction', () => {
  it('sends a rejected key to its key card', () => {
    expect(
      resolveChatErrorAction(error('provider-auth', 'anthropic'), context),
    ).toEqual({
      kind: 'check-key',
      label: 'Check Anthropic key',
      href: '/profile/keys?provider=anthropic',
    })
  })

  it.each([
    ['provider-auth', 'anthropic'],
    ['provider-quota-exceeded', 'google'],
    ['provider-rate-limit', 'openai'],
  ] as const)('offers another model for %s on a key of the site',
    (code, providerId) => {
      expect(resolveChatErrorAction({
        ...error(code, providerId), keyOwner: 'site',
      }, context)).toEqual({
        kind: 'choose-model', label: 'Choose another model',
      })
    })

  it('offers an own key at a limit of free access', () => {
    const refusal = {
      ...error('free-access-limit', 'google'), keyOwner: 'site' as const,
    }

    expect(resolveChatErrorAction({
      ...refusal, isOwnKeyOffered: true,
    }, context)).toEqual({
      kind: 'add-key',
      label: 'Add your own key',
      href: '/profile/keys?provider=google',
    })
    expect(resolveChatErrorAction({
      ...refusal, isOwnKeyOffered: false,
    }, context)?.kind).toBe('choose-model')
  })

  it('leads a consent refusal to the panel of its connector', () => {
    expect(resolveChatErrorAction({
      ...error('connector-consent-required'),
      connectorIds: ['conn1'],
    }, context)).toEqual({
      kind: 'review-consent',
      label: 'Review consent',
      href: '/chats/connectors?connector=conn1',
    })
  })

  it('leads a consent refusal of several connectors to the list', () => {
    expect(resolveChatErrorAction({
      ...error('connector-consent-required'),
      connectorIds: ['conn1', 'conn2'],
    }, context)?.href).toBe('/chats/connectors')
  })

  it('offers no key action when the provider is unknown', () => {
    expect(resolveChatErrorAction(error('provider-auth'), context)).toBeNull()
  })

  it('offers the default model for a Google quota error', () => {
    expect(
      resolveChatErrorAction(
        error('provider-quota-exceeded', 'google'),
        context,
      ),
    ).toEqual({
      kind: 'switch-model',
      label: 'Switch to Gemini 2.5 Flash-Lite',
      modelId: 'gemini-3.5-flash-lite',
    })
  })

  it('opens the picker when Google search caused the quota error', () => {
    expect(
      resolveChatErrorAction(
        {
          ...error('provider-quota-exceeded', 'google'),
          isGoogleSearchQuota: true,
        },
        context,
      )?.kind,
    ).toBe('choose-model')
  })

  it('opens the picker when the default model itself ran out', () => {
    expect(
      resolveChatErrorAction(error('provider-quota-exceeded', 'google'), {
        ...context,
        currentModelId: 'gemini-3.5-flash-lite',
      })?.kind,
    ).toBe('choose-model')
  })

  it('opens the picker for a model the account cannot use', () => {
    expect(
      resolveChatErrorAction(
        error('provider-model-not-found', 'openai'),
        context,
      )?.label,
    ).toBe('Choose another model')
  })

  it('offers nothing for errors without a clear fix', () => {
    expect(
      resolveChatErrorAction(error('provider-unavailable', 'openai'), context),
    ).toBeNull()
  })
})

describe('buildChatErrorEventTarget', () => {
  it('joins code, provider and action', () => {
    const failure = error('provider-auth', 'openai')

    expect(buildChatErrorEventTarget(failure)).toBe('provider-auth:openai')
    expect(buildChatErrorEventTarget(failure, {
      kind: 'check-key',
      label: 'Check OpenAI key',
    })).toBe('provider-auth:openai:check-key')
    expect(buildChatErrorEventTarget(error('unknown'))).toBe('unknown:unknown')
  })
})

describe('markChatErrorShown', () => {
  it('counts a card once per page session', () => {
    expect(markChatErrorShown('req-once')).toBe(true)
    expect(markChatErrorShown('req-once')).toBe(false)
  })
})
