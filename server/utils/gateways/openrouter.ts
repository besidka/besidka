import type { LanguageModel } from 'ai'
import { createOpenRouter } from '@openrouter/ai-sdk-provider'
import type { GatewayModel } from '#shared/types/gateways.d'
import type { ModelTool } from '#shared/types/providers.d'
import type { ReasoningLevel } from '#shared/types/reasoning.d'
import { parsePerTokenPrice } from '#shared/utils/gateway-pricing'
import { withOffOfferReasoning } from '#shared/utils/site-offer-tools'
import {
  NO_OFF_TOOLS,
  resolveGatewayEffort,
} from '#shared/utils/tool-switches'
import {
  findGatewayCatalogModel,
  getCachedGatewayCatalog,
} from './catalog'
import type { GatewayCallOptions, GatewayChatResult } from './index'
import { keyProviderIdForGateway } from './index'
import type { KeyUsageFeature } from '#shared/utils/key-usage'
import type { KeyScope } from '~~/server/utils/keys/resolver'
import { meterLanguageModel } from '~~/server/utils/keys/model-meter'
import { resolveKey } from '~~/server/utils/keys/resolver'
import { createMissingKeyError } from '~~/server/utils/keys/owner-copy'

const ANTHROPIC_MODEL_ID_PREFIX = 'anthropic/'

const TOKENS_PER_MILLION = 1_000_000

/**
 * OpenRouter can send a request to a provider that costs more than the price
 * of its list. On a key of the site it must not, or the spending limits would
 * reserve too little (BES-802). In USD for a million tokens.
 */
export function getOpenRouterMaxPrice(
  pricing: GatewayModel['pricing'],
): { prompt: number, completion: number } | null {
  const prompt = parsePerTokenPrice(pricing?.input)
  const completion = parsePerTokenPrice(pricing?.output)

  return prompt === null || completion === null
    ? null
    : {
      prompt: Number((prompt * TOKENS_PER_MILLION).toFixed(6)),
      completion: Number((completion * TOKENS_PER_MILLION).toFixed(6)),
    }
}

export async function useOpenRouterGateway(
  scope: KeyScope,
  model: string,
  requestedTools: ModelTool[],
  requestedReasoning: ReasoningLevel,
  logger?: { set: (fields: Record<string, unknown>) => void },
  options: GatewayCallOptions = {},
): Promise<GatewayChatResult> {
  const key = await resolveKey({
    scope,
    provider: keyProviderIdForGateway('openrouter'),
    modelId: model,
    tools: requestedTools,
  })

  if (!key) {
    throw createMissingKeyError(scope, 'OpenRouter', {
      message: 'OpenRouter API key not found',
      status: 401,
      why: 'No OpenRouter API key is set up for this account.',
      fix: 'Add your OpenRouter key in Profile → Keys.',
    })
  }

  const openrouter = createOpenRouter({
    apiKey: await key.decrypt(),
    compatibility: 'strict',
  })
  const isWebSearchRequested = requestedTools.includes('web_search')
  const isImageGenerationRequested = requestedTools.includes(
    'image_generation',
  )
  const isPromptCachingEnabled = !isImageGenerationRequested
    && model.startsWith(ANTHROPIC_MODEL_ID_PREFIX)
  const offTools = withOffOfferReasoning(
    options.offTools ?? NO_OFF_TOOLS,
    key.offOfferTools,
  )
  /**
   * Resolved on every send, like the Vercel and Cloudflare builders, because
   * `toolCall` gates more than Brave/Exa: it decides whether the cross-chat
   * `search_chats`/`read_chat` tools are registered. OpenRouter's builder
   * still caps nothing and prices nothing, so the catalog entry is read only
   * for `toolCall`, for the efforts of the model and for the project
   * knowledge budget (`contextLength`, `catalogMaxOutputTokens`). The lookup
   * is a KV cache hit in the common case and never throws, so a catalog
   * outage leaves `toolCall` undefined instead of blocking the send.
   */
  const catalogModel = await findGatewayCatalogModel(
    () => getCachedGatewayCatalog('openrouter', { logger }),
    model,
    logger,
  )

  /**
   * Never sent alongside image generation. Live incident: Gemini via Vercel
   * AI Gateway with `reasoning: high` narrated its image generation through
   * `reasoning-file` content parts, an inline `data:` blob the persistence
   * pipeline didn't yet recognize, which overflowed D1's row size limit and
   * threw `message-persist-failed` (see `assistant-files.ts`'s
   * `stripUndeliveredInlineDataParts`, the general fix for that class of
   * bug). The client already hides the reasoning toggle in image mode, so
   * this only guards a stale client or a direct API caller from reaching the
   * same untested reasoning-plus-image combination through OpenRouter too.
   */
  const reasoningEffort = isImageGenerationRequested
    ? undefined
    : resolveGatewayEffort(
      requestedReasoning,
      catalogModel?.reasoning,
      offTools,
    )
  const titleEffort = resolveGatewayEffort(
    'off',
    catalogModel?.reasoning,
    offTools,
  )

  /**
   * `usage.include` turns on OpenRouter's extended usage-accounting response
   * (cost, cached tokens, etc.) — without it, `providerMetadata.openrouter.
   * usage.cost` never appears, silently leaving `totalCost` undefined. See
   * https://openrouter.ai/docs/use-cases/usage-accounting
   *
   * `plugins: [{ id: 'web' }]` is OpenRouter's universal web-search plugin —
   * it works on any routed model, not just ones with native search, and is a
   * request-body/model-setting change rather than an AI SDK tool: `tools`
   * stays `{}` on the returned `GatewayChatResult`, no `toolChoice`. No
   * explicit `engine` override is set, so the plugin uses its own
   * native-or-Exa default per
   * https://openrouter.ai/docs/features/web-search.
   *
   * `reasoning: { effort }` is the installed `@openrouter/ai-sdk-provider`'s
   * own model-setting for reasoning depth — verified in the package's
   * `dist/index.d.ts` (`OpenRouterProviderOptions.reasoning`). This is
   * deliberately NOT the top-level `streamText({ reasoning })` call option:
   * the provider's `getArgs()` never reads that standardized field at all
   * (verified in `dist/index.js`), so setting only the top-level option would
   * silently do nothing for OpenRouter. The `reasoning` returned below feeds
   * that top-level option anyway, for symmetry with every direct-provider
   * builder, but it is inert here — this settings-level field is what
   * actually reaches OpenRouter's API.
   *
   * `modalities: ['image', 'text']` is OpenRouter's chat-completions request
   * param for image output (verified against OpenRouter's current API
   * reference — `send-chat-completion-request` documents `modalities` as an
   * array of `'text' | 'image' | 'audio'`). It is not a typed field on the
   * installed `@openrouter/ai-sdk-provider@3.0.0`'s `OpenRouterChatSettings`
   * (confirmed absent from the package's `dist/index.d.ts`), so it goes
   * through `extraBody`, which the provider's `getArgs()` spreads onto the
   * outgoing request body verbatim (verified in `dist/index.js`) — the same
   * mechanism that already carries any other raw body field this typed SDK
   * doesn't model. Like `plugins`, this is a request param, not an AI SDK
   * tool: `tools` stays `{}`, no `toolChoice`. The model itself decides
   * whether to actually return an image; a non-image-capable model routed
   * with this flag simply never populates `choice.message.images`, which
   * `@openrouter/ai-sdk-provider` maps to `file` content parts (verified in
   * the installed package's `dist/index.js`) — the same generic UI file-part
   * rendering path this app already uses for attachments and direct-provider
   * generated images.
   */
  const maxPrice = key.owner.type === 'site'
    ? getOpenRouterMaxPrice(catalogModel?.pricing)
    : null
  const routing = {
    ...(options.googleDataSafeguards ? { zdr: true } : {}),
    ...(maxPrice ? { max_price: maxPrice } : {}),
  }
  const routingSettings = Object.keys(routing).length
    ? { provider: routing }
    : {}

  function meter<Model extends LanguageModel>(
    instance: Model,
    feature?: KeyUsageFeature,
  ): Model {
    return meterLanguageModel(instance, {
      scope,
      key: key!,
      modelId: model,
      gatewayId: 'openrouter',
      pricing: catalogModel?.pricing,
      feature,
    })
  }

  function getInstance() {
    return meter(openrouter.chat(model, {
      usage: { include: true },
      ...routingSettings,
      ...(isWebSearchRequested ? { plugins: [{ id: 'web' }] } : {}),
      ...(reasoningEffort ? { reasoning: { effort: reasoningEffort } } : {}),
      ...(isImageGenerationRequested
        ? { extraBody: { modalities: ['image', 'text'] } }
        : {}),
    }))
  }

  /**
   * Deliberately built without `plugins`, `reasoning` or `extraBody`, even
   * when the chat send requested web search, reasoning or image generation —
   * title generation is a separate, second billable request, and carrying
   * any of those settings there would charge an extra per-search fee, extra
   * reasoning tokens, or an unwanted generated image for a title prompt that
   * never needs any of them. Only with high reasoning off can it carry an
   * effort, so that the default of the model is not High.
   */
  function getTitleInstance() {
    return meter(openrouter.chat(model, {
      usage: { include: true },
      ...routingSettings,
      ...(titleEffort ? { reasoning: { effort: titleEffort } } : {}),
    }), 'titles')
  }

  async function generateChatTitle(message: string) {
    return await useChatTitle(getTitleInstance(), message)
  }

  return {
    instance: getInstance(),
    generateChatTitle,
    tools: {},
    providerOptions: isPromptCachingEnabled
      ? { openrouter: { cacheControl: { type: 'ephemeral' } } }
      : {},
    toolCall: catalogModel?.toolCall,
    reasoning: reasoningEffort,
    contextLength: catalogModel?.contextLength,
    catalogMaxOutputTokens: catalogModel?.maxOutputTokens,
  }
}
