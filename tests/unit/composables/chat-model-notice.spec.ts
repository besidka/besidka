import type { ClientSpace } from '#shared/types/features.d'
import type { ModelLimits } from '../../../shared/utils/allowed-models'
import { mockNuxtImport } from '@nuxt/test-utils/runtime'
import { beforeEach, describe, expect, it } from 'vitest'
import { shallowRef } from 'vue'
import {
  useChatModelNotice,
} from '../../../app/composables/chat-model-notice'
import { useStandInModel } from '../../../app/composables/model'
import {
  useOpenChatModelState,
} from '../../../app/composables/open-chat-model'
import { isAllowedModel } from '../../../shared/utils/allowed-models'

const space = shallowRef<Partial<ClientSpace> | null>(null)
const modelLimits = shallowRef<ModelLimits | null>(null)

mockNuxtImport('useSpacePolicy', () => () => ({
  space,
  modelLimits,
  isModelAllowed: (model: { modelId: string }) => {
    return isAllowedModel(modelLimits.value, model)
  },
}))

const savedKeyProviderIds = shallowRef<string[] | null>(null)

mockNuxtImport('useUserKeys', () => () => ({ savedKeyProviderIds }))

const FABLE = { source: 'provider', modelId: 'claude-fable-5-2' } as const
const HAIKU = { source: 'provider', modelId: 'claude-haiku-5-5' } as const

function openChat(model: typeof FABLE | typeof HAIKU | null): void {
  useOpenChatModelState().openChat.value = {
    chatSlug: 'chat-a', selection: model, lastReplySelection: model,
  }
}

describe('useChatModelNotice', () => {
  beforeEach(() => {
    localStorage.clear()
    clearNuxtState([
      'open-chat-model',
      'open-chat-model:picks',
      'chat-model-notice:dismissed',
    ])
    useStandInModel().value = HAIKU.modelId
    space.value = { name: 'Acme' }
    savedKeyProviderIds.value = ['anthropic']
    modelLimits.value = {
      allowedModels: null,
      hiddenProviders: new Set(),
      highestPrice: '$$$',
      offTools: new Set(),
    }
  })

  it('names the model that is gone and the one that goes on', () => {
    openChat(FABLE)

    expect(useChatModelNotice().notice.value).toBe(
      'Acme no longer offers Claude Fable 5.2. '
      + 'This chat goes on with Claude Haiku 5.5.',
    )
  })

  it('asks for a model when nothing can stand in', () => {
    useStandInModel().value = null
    localStorage.setItem('model', FABLE.modelId)
    openChat(FABLE)

    expect(useChatModelNotice().notice.value).toMatch(/Pick another model/)
  })

  it('is quiet for an allowed model, a new chat and the personal space', () => {
    openChat(HAIKU)
    expect(useChatModelNotice().notice.value).toBeNull()

    openChat(null)
    expect(useChatModelNotice().notice.value).toBeNull()

    openChat(FABLE)
    space.value = null
    modelLimits.value = null
    expect(useChatModelNotice().notice.value).toBeNull()
  })

  it('waits until it knows what can stand in', () => {
    savedKeyProviderIds.value = null
    openChat(FABLE)

    const { notice } = useChatModelNotice()

    expect(notice.value).toBeNull()

    savedKeyProviderIds.value = ['anthropic']
    expect(notice.value).not.toBeNull()
  })

  it('goes away once it is closed or a model is picked', () => {
    openChat(FABLE)

    const { notice, dismiss } = useChatModelNotice()

    useOpenChatModelState().pick(HAIKU)
    expect(notice.value).toBeNull()

    clearNuxtState(['open-chat-model:picks'])
    expect(notice.value).not.toBeNull()

    dismiss()
    expect(notice.value).toBeNull()
  })
})
