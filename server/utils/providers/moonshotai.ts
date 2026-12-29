import { createError } from 'evlog'
import type { SharedV2ProviderOptions } from '@ai-sdk/provider'
import type { Tools } from '#shared/types/chats.d'
import type { ReasoningLevel } from '#shared/types/reasoning.d'
import type { FormattedTools } from '~~/server/types/tools.d'
import type { LoggerLike } from '~~/server/utils/files/logger'
import { createMoonshotAI } from '@ai-sdk/moonshotai'
import { getMoonshotWebSearchTools } from './moonshotai-web-search'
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

const LEVELS_MODEL_TITLE_REASONING = 'low'

export async function useMoonshotAi(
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
    provider: 'moonshotai',
    modelId: controllerModelId,
    tools: requestedTools,
  })

  if (!key) {
    throw createMissingKeyError(scope, 'Moonshot AI', {
      message: 'Moonshot AI API key not found. Please set it up in the settings.',
      status: 401,
    })
  }

  const apiKey = await key.decrypt()
  const moonshotai = createMoonshotAI({ apiKey })

  if (!modelData) {
    throw createError({
      message: 'Unsupported model.',
      status: 400,
    })
  }

  const isLevelsCapability = modelData.reasoning?.mode === 'levels'

  function getInstance(feature?: KeyUsageFeature) {
    return meterLanguageModel(moonshotai(controllerModelId), {
      scope,
      key: key!,
      modelId: controllerModelId,
      feature,
    })
  }

  async function generateChatTitle(message: string) {
    if (isLevelsCapability) {
      return await useChatTitle(
        getInstance('titles'),
        message,
        undefined,
        LEVELS_MODEL_TITLE_REASONING,
      )
    }

    return await useChatTitle(
      getInstance('titles'),
      message,
    )
  }

  async function getTools(): Promise<FormattedTools> {
    if (!requestedTools.includes('web_search')) {
      return {}
    }

    return meterSearchTools(
      await getMoonshotWebSearchTools(apiKey, logger),
      { scope, key: key! },
    )
  }

  const reasoningLevel = resolveReasoningLevelForModel(
    modelData,
    requestedReasoning,
  )
  const isToggleCapability = modelData.reasoning?.mode === 'toggle'

  /**
   * kimi-k2.6 is curated with a toggle and gets its `thinking` param set
   * explicitly here: Moonshot's API rejects a request that sends `thinking`
   * together with `reasoning_effort`, which the installed provider would
   * otherwise derive from the top-level `reasoning` option. The K3 models
   * (kimi-k3, kimi-k3.1-pro, kimi-k3.2-flash) are curated with levels low/high
   * and cannot be disabled; they are driven by the top-level `reasoning`
   * option, which the installed provider sends as `reasoning_effort`
   * (Moonshot's default is max; Besidka caps at high). They never get
   * `thinking`, which they do not support. The kimi-k2.7-code variants always
   * reason and accept no effort field, so they send neither.
   */
  function getProviderOptions(): SharedV2ProviderOptions {
    if (!isToggleCapability) {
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
    tools: await getTools(),
    providerOptions: getProviderOptions(),
    reasoning: isToggleCapability
      ? undefined
      : toReasoningEffort(reasoningLevel),
  }
}
