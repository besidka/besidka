import { createError } from 'evlog'
import type { SharedV2ProviderOptions } from '@ai-sdk/provider'
import type { Tools } from '#shared/types/chats.d'
import type { ReasoningLevel } from '#shared/types/reasoning.d'
import type { FormattedTools } from '~~/server/types/tools.d'
import { createOpenAI } from '@ai-sdk/openai'
import { createOpenAICompatible } from '@ai-sdk/openai-compatible'
import {
  resolveReasoningLevelForModel,
  toReasoningEffort,
} from './reasoning'
import type { KeyUsageFeature } from '#shared/utils/key-usage'
import type {
  KeyScope,
  ResolvedKey,
  ResolveKeyInput,
} from '~~/server/utils/keys/resolver'
import { meterLanguageModel } from '~~/server/utils/keys/model-meter'
import { resolveKey } from '~~/server/utils/keys/resolver'
import { createMissingKeyError } from '~~/server/utils/keys/owner-copy'

const QWEN_BASE_URL = 'https://dashscope-intl.aliyuncs.com/compatible-mode/v1'
const REASONING_EFFORT_DISABLED = 'none'
const LEVELS_MODEL_TITLE_REASONING = 'minimal'

async function resolveQwenKey(
  scope: KeyScope,
  request: Pick<ResolveKeyInput, 'modelId' | 'tools'>,
): Promise<ResolvedKey> {
  const key = await resolveKey({
    ...request,
    scope,
    provider: 'qwen',
  })

  if (!key) {
    throw createMissingKeyError(scope, 'Qwen', {
      message: 'Qwen API key not found. Please set it up in the settings.',
      status: 401,
    })
  }

  return key
}

/**
 * The same model through DashScope's Responses API. Only there a web search
 * returns the addresses that it found, which custom deep research needs. The
 * chat stays on chat completions, see `useQwen()`. The API copies the one of
 * OpenAI, so the OpenAI package speaks to it: its options go under `openai`.
 * Nothing is stored at Alibaba. `reasoning.effort` turns the thinking on and
 * off for every model here: `none` stops it, and it wins over
 * `enable_thinking`, which Alibaba is phasing out.
 * @see https://www.alibabacloud.com/help/en/model-studio/qwen-api-via-openai-responses
 */
export async function useQwenResponses(
  scope: KeyScope,
  modelId: string,
  reasoningLevel: ReasoningLevel = 'off',
) {
  const key = await resolveQwenKey(scope, {
    modelId,
    tools: ['web_search'],
  })
  const qwen = createOpenAI({
    name: 'qwen',
    apiKey: await key.decrypt(),
    baseURL: QWEN_BASE_URL,
  })

  return {
    instance: meterLanguageModel(qwen.responses(modelId), {
      scope,
      key,
      modelId,
    }),
    providerOptions: {
      openai: {
        store: false,
        forceReasoning: true,
        reasoningEffort: toReasoningEffort(reasoningLevel)
          ?? REASONING_EFFORT_DISABLED,
        systemMessageMode: 'system',
      },
    },
  }
}

/**
 * Alibaba's dedicated `qwen-ai-provider` package pins `zod@^3`, which
 * conflicts with this app's `zod@^4` line, so Qwen is wired through the
 * generic `@ai-sdk/openai-compatible` package instead, pointed at
 * DashScope's OpenAI-compatible base URL. DashScope's international
 * OpenAI-compatible endpoint is used rather than the newer
 * per-workspace `{WorkspaceId}.ap-southeast-1.maas.aliyuncs.com` domain
 * Alibaba now recommends for performance: the workspace-scoped domain needs
 * a Workspace ID collected as a second credential field, while the existing
 * `dashscope-intl.aliyuncs.com` domain — confirmed "fully functional" by
 * Alibaba's own docs, and independently confirmed as models.dev's own `api`
 * field for the `alibaba` provider — keeps Qwen on the single-`apiKey`-field
 * shape every other direct provider in this app uses.
 *
 * A first-party `@ai-sdk/alibaba@2.0.46` package does exist and is
 * zod-4-compatible (peer `zod: "^3.25.76 || ^4.1.8"`), but migrating to it
 * was deliberately declined: its `providerOptions.alibaba` is a closed
 * `z.object({...})` with exactly `enableThinking`, `thinkingBudget`,
 * `parallelToolCalls` and `cacheControl` and no `.passthrough()`, so Zod
 * would silently strip any unrecognized key. This app's Qwen web search
 * depends entirely on `enable_search` and
 * `search_options.search_strategy: 'agent'` being forwarded verbatim —
 * which works today only because
 * `@ai-sdk/openai-compatible` passes through unknown `providerOptions` keys.
 * Migrating would break Qwen web search with no error and no warning. Do not
 * "fix" this comment by switching to `@ai-sdk/alibaba` without first building
 * a hand-rolled Qwen web-search tool the way
 * `server/utils/providers/moonshotai-web-search.ts` already does.
 */
export async function useQwen(
  scope: KeyScope,
  model: string,
  requestedTools: Tools,
  requestedReasoning: ReasoningLevel,
) {
  const { model: modelData } = getModel(model)
  const controllerModelId = modelData
    ? getControllerModelId(modelData)
    : model
  const key = await resolveQwenKey(scope, {
    modelId: controllerModelId,
    tools: requestedTools,
  })
  const qwen = createOpenAICompatible({
    name: 'qwen',
    apiKey: await key.decrypt(),
    baseURL: QWEN_BASE_URL,
  })

  if (!modelData) {
    throw createError({
      message: 'Unsupported model.',
      status: 400,
    })
  }

  const isLevelsCapability = modelData.reasoning?.mode === 'levels'

  function getInstance(feature?: KeyUsageFeature) {
    return meterLanguageModel(qwen.chatModel(controllerModelId), {
      scope,
      key,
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

  function getTools(): FormattedTools {
    return {}
  }

  const reasoningLevel = resolveReasoningLevelForModel(
    modelData,
    requestedReasoning,
  )
  const isToggleCapability = modelData.reasoning?.mode === 'toggle'
  const isWebSearchRequested = requestedTools.includes('web_search')

  /**
   * DashScope's `enable_thinking` and `enable_search` are plain flags sent
   * directly in the request body (not OpenAI-style tool or reasoning
   * options). `@ai-sdk/openai-compatible` forwards any `providerOptions.qwen`
   * key it doesn't itself recognize (`user`, `reasoningEffort`,
   * `textVerbosity`, `strictJsonSchema`) straight into the JSON body, so
   * this is the only place that needs to know the field names. Toggle
   * models send `enable_thinking`. Models curated with `mode: 'levels'`
   * (`qwen3.8-max`, `qwen3.8-flash` and `qwen3.8-omni-flash`) do not
   * document `enable_thinking`; they are controlled through top-level
   * `reasoning_effort` instead, so they send `providerOptions.qwen.
   * reasoningEffort` (the recognized key that becomes `reasoning_effort`)
   * and never `enable_thinking`. `off` is sent as `none` because the
   * provider's own top-level `reasoning` option drops `none`, which would
   * leave the model on its default effort. Besidka's `high` is the model's
   * top tier, which Qwen names `xhigh`; `high` is forwarded as-is and
   * Alibaba maps it to `xhigh`. Every currently curated Qwen model also
   * exposes a `budget_tokens` option alongside its toggle or levels, left
   * deliberately unused here, so the top-level `reasoning` streamText option
   * is never set for this provider. Web search is pinned to
   * `search_strategy: 'agent'` because that is the only strategy Alibaba
   * documents for the Singapore region this app's `dashscope-intl` endpoint
   * resolves to (`turbo`/`max` are China-mainland-only), and `forced_search`
   * is documented as inert under the agent strategy — the toggle therefore
   * means "let the model search," not "force a search."
   * @see https://www.alibabacloud.com/help/en/model-studio/deep-thinking
   * @see https://www.alibabacloud.com/help/en/model-studio/web-search
   */
  function getProviderOptions(): SharedV2ProviderOptions {
    const result: SharedV2ProviderOptions = {}

    if (isToggleCapability) {
      Object.assign(result, {
        enable_thinking: reasoningLevel !== 'off',
      })
    }

    if (isLevelsCapability) {
      Object.assign(result, {
        reasoningEffort: reasoningLevel === 'off'
          ? REASONING_EFFORT_DISABLED
          : reasoningLevel,
      })
    }

    if (isWebSearchRequested) {
      Object.assign(result, {
        enable_search: true,
        search_options: {
          search_strategy: 'agent',
        },
      })
    }

    return result
  }

  return {
    instance: getInstance(),
    generateChatTitle,
    tools: getTools(),
    providerOptions: getProviderOptions(),
    reasoning: isToggleCapability || isLevelsCapability
      ? undefined
      : toReasoningEffort(reasoningLevel),
  }
}
