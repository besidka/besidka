import { createError } from 'evlog'
import type { SharedV2ProviderOptions } from '@ai-sdk/provider'
import type { Tools } from '#shared/types/chats.d'
import type { ReasoningLevel } from '#shared/types/reasoning.d'
import type { FormattedTools } from '~~/server/types/tools.d'
import { createOpenAI } from '@ai-sdk/openai'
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

const DEFAULT_IMAGE_MODEL_ID = 'gpt-image-2.6-flare'

const IMAGE_CONTROLLERS_SUPPORTING_NO_REASONING = new Set<string>([
  'gpt-6-sol',
  'gpt-6-luna',
])

export async function useOpenAI(
  scope: KeyScope,
  model: string,
  requestedTools: Tools,
  requestedReasoning: ReasoningLevel,
  cacheKey?: string,
  codeInterpreterFileIds: string[] = [],
) {
  const { model: modelData } = getModel(model)
  const controllerModelId = modelData
    ? getControllerModelId(modelData)
    : model
  const key = await resolveKey({
    scope,
    provider: 'openai',
    modelId: controllerModelId,
    tools: requestedTools,
  })

  if (!key) {
    throw createMissingKeyError(scope, 'OpenAI', {
      message: 'OpenAI API key not found. Please set it up in the settings.',
      status: 401,
    })
  }

  const openai = createOpenAI({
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
    DEFAULT_IMAGE_MODEL_ID,
  )

  function getInstance(feature?: KeyUsageFeature) {
    return meterLanguageModel(openai.responses(controllerModelId), {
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

    return openai.image(imageModelId)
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

      result.tools['web_search_preview'] = openai.tools.webSearch({})

      if (!requestedTools.includes('code_execution')) {
        result.toolChoice = {
          type: 'tool',
          toolName: 'web_search_preview',
        }
      }
    }

    if (requestedTools.includes('code_execution')) {
      result.tools = {
        ...result.tools,
        [CODE_EXECUTION_TOOL_NAME]: openai.tools.codeInterpreter(
          codeInterpreterFileIds.length > 0
            ? { container: { fileIds: codeInterpreterFileIds } }
            : {},
        ),
      }
    }

    return result
  }

  const reasoningLevel = resolveReasoningLevelForModel(
    modelData,
    requestedReasoning,
  )

  function shouldDisableImageControllerReasoning(): boolean {
    return requestedTools.includes('image_generation')
      && reasoningLevel === 'off'
      && IMAGE_CONTROLLERS_SUPPORTING_NO_REASONING.has(controllerModelId)
  }

  function getProviderOptions(): SharedV2ProviderOptions {
    const result: SharedV2ProviderOptions = {}

    if (reasoningLevel !== 'off') {
      /**
       * Reasoning effort is set provider-agnostically via the top-level
       * `reasoning` option on streamText (AI SDK v7). providerOptions only
       * carries the output flag, because the SDK never enables reasoning
       * summaries on its own.
       * @see https://ai-sdk.dev/providers/ai-sdk-providers/openai#reasoning
       */
      Object.assign(result, {
        reasoningSummary: 'detailed',
      })
    }

    if (shouldDisableImageControllerReasoning()) {
      Object.assign(result, {
        reasoningEffort: 'none',
      })
    }

    if (cacheKey) {
      Object.assign(result, {
        promptCacheKey: cacheKey,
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
