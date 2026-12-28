import { createError } from 'evlog'
import type { SharedV2ProviderOptions } from '@ai-sdk/provider'
import type { Tools } from '#shared/types/chats.d'
import type { ReasoningLevel } from '#shared/types/reasoning.d'
import type { FormattedTools } from '~~/server/types/tools.d'
import type { LoggerLike } from '~~/server/utils/files/logger'
import { createDeepSeek } from '@ai-sdk/deepseek'
import { getDeepSeekWebSearchTools } from '~~/server/utils/providers/deepseek-web-search'
import {
  resolveReasoningLevelForModel,
  toReasoningEffort,
} from './reasoning'
import type { KeyUsageFeature } from '#shared/utils/key-usage'
import type { KeyScope } from '~~/server/utils/keys/resolver'
import { meterLanguageModel } from '~~/server/utils/keys/model-meter'
import { resolveKey } from '~~/server/utils/keys/resolver'
import { meterSearchTools } from '~~/server/utils/keys/search-meter'
import { createMissingKeyError } from '~~/server/utils/keys/owner-copy'

export async function useDeepSeek(
  scope: KeyScope,
  model: string,
  requestedTools: Tools,
  requestedReasoning: ReasoningLevel,
  logger?: LoggerLike,
) {
  const { model: modelData } = getModel(model)
  const controllerModelId = modelData
    ? getControllerModelId(modelData)
    : model
  const key = await resolveKey({
    scope,
    provider: 'deepseek',
    modelId: controllerModelId,
    tools: requestedTools,
  })

  if (!key) {
    throw createMissingKeyError(scope, 'DeepSeek', {
      message: 'DeepSeek API key not found. Please set it up in the settings.',
      status: 401,
    })
  }

  const apiKey = await key.decrypt()
  const deepseek = createDeepSeek({ apiKey })

  if (!modelData) {
    throw createError({
      message: 'Unsupported model.',
      status: 400,
    })
  }

  function getInstance(feature?: KeyUsageFeature) {
    return meterLanguageModel(deepseek(controllerModelId), {
      scope,
      key: key!,
      modelId: controllerModelId,
      feature,
    })
  }

  async function generateChatTitle(message: string) {
    return await useChatTitle(
      getInstance('titles'),
      message,
    )
  }

  function getTools(): FormattedTools {
    if (
      !requestedTools.includes('web_search')
      || !modelData?.tools.includes('web_search')
    ) {
      return {}
    }

    return meterSearchTools(
      getDeepSeekWebSearchTools(apiKey, undefined, logger),
      { scope, key: key! },
    )
  }

  const reasoningLevel = resolveReasoningLevelForModel(
    modelData,
    requestedReasoning,
  )
  const hasReasoningCapability = !!modelData.reasoning

  /**
   * `thinking` is sent explicitly for every reasoning model, including `off`:
   * the installed provider treats V4 models as thinking-enabled whenever no
   * explicit `thinking` is sent, so leaving it out for `off` would keep
   * thinking on. The top-level `reasoning` option carries the effort: the
   * provider maps low to low, high to high and medium to high (DeepSeek
   * documents low and high, with max left unused here), and omits
   * `reasoning_effort` when thinking is disabled.
   * @see https://api-docs.deepseek.com/guides/reasoning_model
   */
  function getProviderOptions(): SharedV2ProviderOptions {
    if (!hasReasoningCapability) {
      return {}
    }

    return {
      thinking: {
        type: reasoningLevel === 'off' ? 'disabled' : 'enabled',
      },
    }
  }

  return {
    instance: getInstance(),
    generateChatTitle,
    tools: getTools(),
    providerOptions: getProviderOptions(),
    reasoning: toReasoningEffort(reasoningLevel),
  }
}
