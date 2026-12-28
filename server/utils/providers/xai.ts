import { createError } from 'evlog'
import type { SharedV2ProviderOptions } from '@ai-sdk/provider'
import type { Tools } from '#shared/types/chats.d'
import type { ReasoningLevel } from '#shared/types/reasoning.d'
import { getReasoningControlState } from '#shared/utils/reasoning'
import type { FormattedTools } from '~~/server/types/tools.d'
import { createXai } from '@ai-sdk/xai'
import {
  resolveReasoningLevelForModel,
  toReasoningEffort,
} from './reasoning'
import type { KeyUsageFeature } from '#shared/utils/key-usage'
import type { KeyScope } from '~~/server/utils/keys/resolver'
import { meterLanguageModel } from '~~/server/utils/keys/model-meter'
import { resolveKey } from '~~/server/utils/keys/resolver'
import { createMissingKeyError } from '~~/server/utils/keys/owner-copy'

export async function useXai(
  scope: KeyScope,
  model: string,
  requestedTools: Tools,
  requestedReasoning: ReasoningLevel,
  cacheKey?: string,
) {
  const { model: modelData } = getModel(model)
  const controllerModelId = modelData
    ? getControllerModelId(modelData)
    : model
  const key = await resolveKey({
    scope,
    provider: 'xai',
    modelId: controllerModelId,
    tools: requestedTools,
  })

  if (!key) {
    throw createMissingKeyError(scope, 'xAI', {
      message: 'xAI API key not found. Please set it up in the settings.',
      status: 401,
    })
  }

  const xai = createXai({
    apiKey: await key.decrypt(),
    ...(cacheKey ? { headers: { 'x-grok-conv-id': cacheKey } } : {}),
  })

  if (!modelData) {
    throw createError({
      message: 'Unsupported model.',
      status: 400,
    })
  }

  const imageModelId = getImageGenerationModelId(
    modelData,
    'grok-imagine-image-2.0',
  )

  function getInstance(feature?: KeyUsageFeature) {
    return meterLanguageModel(xai(controllerModelId), {
      scope,
      key: key!,
      modelId: controllerModelId,
      feature,
    })
  }

  function getImageModel() {
    if (!requestedTools.includes('image_generation')) {
      return undefined
    }

    return xai.image(imageModelId)
  }

  async function generateChatTitle(message: string) {
    return await useChatTitle(
      getInstance('titles'),
      message,
    )
  }

  const reasoningLevel = resolveReasoningLevelForModel(
    modelData,
    requestedReasoning,
  )
  const reasoningAlwaysOn = getReasoningControlState(modelData) === 'always-on'

  function getTools(): FormattedTools {
    if (
      !requestedTools?.length
      || requestedTools.includes('image_generation')
    ) {
      return {}
    }

    const result: FormattedTools = {}

    if (requestedTools.includes('web_search')) {
      if (!result.tools) {
        result.tools = {}
      }

      result.tools['web_search_preview'] = xai.tools.webSearch({})

      if (reasoningLevel === 'off') {
        result.exclusiveNativeWebSearch = true
      }
    }

    return result
  }

  function getProviderOptions(): SharedV2ProviderOptions {
    const result: SharedV2ProviderOptions = {}

    /**
     * `reasoningSummary` is deprecated in @ai-sdk/xai 5 and no longer sent on
     * the wire (vercel/ai PR #21410): xAI documents `reasoning.summary` as
     * compatibility-only. xAI documents readable reasoning summaries only for
     * `grok-4.7`. `grok-4.20-0309-reasoning` and `grok-4.5` were observed
     * reporting reasoning tokens with no readable text, which the chat UI
     * shows as a compact "Reasoned" indicator. Kept only as a harmless
     * no-op that records the request intent. See docs/providers/xai.md
     * "Reasoning output".
     * @see https://docs.x.ai/developers/model-capabilities/text/reasoning
     */
    if (reasoningLevel !== 'off' || reasoningAlwaysOn) {
      Object.assign(result, {
        reasoningSummary: 'detailed',
      })
    }

    return result
  }

  return {
    instance: getInstance(),
    imageModel: getImageModel(),
    imageModelId,
    generateChatTitle,
    tools: getTools(),
    providerOptions: getProviderOptions(),
    reasoning: toReasoningEffort(reasoningLevel),
  }
}
