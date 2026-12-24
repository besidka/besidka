import { effectScope, nextTick, shallowRef } from 'vue'
import type { EffectScope } from 'vue'
import { mockNuxtImport } from '@nuxt/test-utils/runtime'
import { afterEach, beforeEach, describe, expect, it } from 'vitest'
import { useUserModel } from '../../../app/composables/model'
import {
  useOpenChatModel,
  useOpenChatModelState,
} from '../../../app/composables/open-chat-model'

const savedKeyProviderIds = shallowRef<string[] | null>(null)

mockNuxtImport('useUserKeys', () => {
  return () => ({
    savedKeyProviderIds,
    hasKeyForProvider: (providerId: string) => {
      return savedKeyProviderIds.value?.includes(providerId) ?? true
    },
  })
})

const HAIKU = { source: 'provider', modelId: 'claude-haiku-4-5' }
const scopes: EffectScope[] = []

function openChat(slug: string, model?: string): EffectScope {
  const scope = effectScope()

  scope.run(() => {
    useOpenChatModel(slug, model
      ? [
        { role: 'user' },
        {
          role: 'assistant',
          usage: {
            model,
            provider: 'anthropic',
            inputTokens: 10,
            outputTokens: 5,
            totalTokens: 15,
          },
        },
      ]
      : [{ role: 'user' }])
  })
  scopes.push(scope)

  return scope
}

describe('useOpenChatModel', () => {
  beforeEach(() => {
    localStorage.clear()
    localStorage.setItem('model', 'gpt-5.4')
    savedKeyProviderIds.value = ['anthropic', 'openai']
    clearNuxtState(['open-chat-model', 'open-chat-model:picks'])
  })

  afterEach(() => {
    scopes.splice(0).forEach((scope) => {
      scope.stop()
    })
  })

  it('opens a chat with the model of its last reply and keeps the '
    + 'global preference', () => {
    const { selection } = useUserModel()

    openChat('chat-a', 'claude-haiku-4-5')

    expect(selection.value).toEqual(HAIKU)
    expect(localStorage.getItem('model')).toBe('gpt-5.4')
  })

  it('goes back to the global preference when the chat closes', () => {
    const { userModel } = useUserModel()
    const scope = openChat('chat-a', 'claude-haiku-4-5')

    scope.stop()

    expect(userModel.value).toBe('gpt-5.4')
  })

  it('keeps the next chat when the one before it closes late', () => {
    const { userModel } = useUserModel()
    const scope = openChat('chat-a', 'claude-haiku-4-5')

    openChat('chat-b', 'claude-sonnet-4-6')
    scope.stop()

    expect(userModel.value).toBe('claude-sonnet-4-6')
  })

  it('uses the global preference for a chat without a reply', () => {
    const { userModel } = useUserModel()

    openChat('chat-a')

    expect(userModel.value).toBe('gpt-5.4')
  })

  it.each([
    ['is retired without a successor', 'o3-mini'],
    ['has a successor whose provider has no key', 'gemini-3.7-flash'],
  ])('uses the global preference when the model of the last reply %s',
    (_reason, model) => {
      const { userModel } = useUserModel()

      openChat('chat-a', model)

      expect(userModel.value).toBe('gpt-5.4')
    })

  it('writes a pick to the preference and shows it again in that chat', () => {
    const { userModel } = useUserModel()
    const scope = openChat('chat-a', 'claude-haiku-4-5')

    userModel.value = 'claude-sonnet-4-6'

    expect(userModel.value).toBe('claude-sonnet-4-6')
    expect(localStorage.getItem('model')).toBe('claude-sonnet-4-6')

    scope.stop()
    userModel.value = 'gpt-5.4'
    openChat('chat-a', 'claude-haiku-4-5')

    expect(userModel.value).toBe('claude-sonnet-4-6')
  })

  it('leaves out a model whose provider has no saved key', async () => {
    savedKeyProviderIds.value = null

    const { userModel } = useUserModel()

    openChat('chat-a', 'claude-haiku-4-5')
    expect(userModel.value).toBe('claude-haiku-4-5')

    savedKeyProviderIds.value = ['openai']
    await nextTick()

    expect(userModel.value).toBe('gpt-5.4')
  })

  it('keeps no pick while no chat is open', () => {
    const { userModel } = useUserModel()
    const { selection } = useOpenChatModelState()

    userModel.value = 'claude-haiku-4-5'

    expect(selection.value).toBeNull()
  })
})
