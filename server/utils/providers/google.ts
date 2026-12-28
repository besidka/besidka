import { createError } from 'evlog'
import type { SharedV2ProviderOptions } from '@ai-sdk/provider'
import type { Tools } from '#shared/types/chats.d'
import type { ReasoningLevel } from '#shared/types/reasoning.d'
import type { FormattedTools } from '~~/server/types/tools.d'
import { createGoogleGenerativeAI } from '@ai-sdk/google'
import { CODE_EXECUTION_TOOL_NAME } from '#shared/utils/code-execution'
import {
  resolveReasoningLevelForModel,
  toReasoningEffort,
} from './reasoning'
import type { KeyUsageFeature } from '#shared/utils/key-usage'
import type { KeyScope } from '~~/server/utils/keys/resolver'
import { meterLanguageModel } from '~~/server/utils/keys/model-meter'
import { resolveKey } from '~~/server/utils/keys/resolver'
import { createMissingKeyError } from '~~/server/utils/keys/owner-copy'

const GEMINI_2_5_MODEL_PREFIX = 'gemini-2.5'

export async function useGoogle(
  scope: KeyScope,
  model: string,
  requestedTools: Tools,
  requestedReasoning: ReasoningLevel,
) {
  const { model: modelData } = getModel(model)
  const controllerModelId = modelData
    ? getControllerModelId(modelData)
    : model
  const key = await resolveKey({
    scope,
    provider: 'google',
    modelId: controllerModelId,
    tools: requestedTools,
  })

  if (!key) {
    throw createMissingKeyError(scope, 'Google Gemini', {
      message: 'Google key not found. Please set it up in the settings.',
      status: 401,
    })
  }

  const google = createGoogleGenerativeAI({
    apiKey: await key.decrypt(),
  })

  if (!modelData) {
    throw createError({
      message: 'Unsupported model.',
      status: 400,
    })
  }

  const imageModelId = getImageGenerationModelId(
    modelData,
    'gemini-3.1-flash-image',
  )

  function getInstance(feature?: KeyUsageFeature) {
    return meterLanguageModel(google(controllerModelId), {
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

    return google.image(imageModelId)
  }

  async function generateChatTitle(message: string) {
    return await useChatTitle(
      getInstance('titles'),
      message,
    )
  }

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

      result.tools['web_search_preview'] = google.tools.googleSearch({})
      result.exclusiveNativeWebSearch = true
    }

    if (requestedTools.includes('code_execution')) {
      result.tools = {
        ...result.tools,
        [CODE_EXECUTION_TOOL_NAME]: google.tools.codeExecution({}),
      }

      if (model.startsWith(GEMINI_2_5_MODEL_PREFIX)) {
        result.exclusiveNativeWebSearch = true
      }
    }

    return result
  }

  const reasoningLevel = resolveReasoningLevelForModel(
    modelData,
    requestedReasoning,
  )

  function getProviderOptions(): SharedV2ProviderOptions {
    const result: SharedV2ProviderOptions = {}

    if (reasoningLevel !== 'off') {
      /**
       * Reasoning effort maps to the model's thinkingLevel (Gemini 3) or
       * thinkingBudget (Gemini 2.5) automatically via the top-level `reasoning`
       * option on streamText (AI SDK v7). providerOptions only carries
       * `includeThoughts`, which the SDK never sets on its own.
       * @see https://ai-sdk.dev/providers/ai-sdk-providers/google-generative-ai#thinking
       */
      Object.assign(result, {
        thinkingConfig: {
          includeThoughts: true,
        },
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
