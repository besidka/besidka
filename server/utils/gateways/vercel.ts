import { createGateway, type GatewayProvider } from '@ai-sdk/gateway'
import { eq } from 'drizzle-orm'
import type { ModelTool } from '#shared/types/providers.d'
import type { ReasoningLevel } from '#shared/types/reasoning.d'
import { withOffOfferReasoning } from '#shared/utils/site-offer-tools'
import type { FormattedTools } from '~~/server/types/tools.d'
import * as schema from '~~/server/db/schema'
import { exceptionMessage } from '~~/server/utils/evlog-attributes'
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

const GENERATION_INFO_RETRY_DELAY_MS = 2000
const GENERATION_INFO_MAX_ATTEMPTS = 8

/**
 * Prompt caching is never sent with image generation. A call that may carry
 * Google data also asks Vercel for zero-data-retention routing, the
 * condition of the Google data allow-list.
 */
export function buildVercelProviderOptions(input: {
  isImageGenerationRequested: boolean
  googleDataSafeguards: boolean
}): GatewayChatResult['providerOptions'] {
  const gateway = {
    ...(input.isImageGenerationRequested ? {} : { caching: 'auto' }),
    ...(input.googleDataSafeguards ? { zeroDataRetention: true } : {}),
  }

  return Object.keys(gateway).length > 0 ? { gateway } : {}
}

export async function useVercelGateway(
  scope: KeyScope,
  model: string,
  requestedTools: ModelTool[],
  requestedReasoning: ReasoningLevel,
  logger?: { set: (fields: Record<string, unknown>) => void },
  options: GatewayCallOptions = {},
): Promise<GatewayChatResult> {
  const key = await resolveKey({
    scope,
    provider: keyProviderIdForGateway('vercel'),
    modelId: model,
    tools: requestedTools,
  })

  if (!key) {
    throw createMissingKeyError(scope, 'Vercel AI Gateway', {
      message: 'Vercel AI Gateway API key not found',
      status: 401,
      why: 'No Vercel AI Gateway API key is set up for this account.',
      fix: 'Add your Vercel AI Gateway key in Profile → Keys.',
    })
  }

  const client = createGateway({
    apiKey: await key.decrypt(),
  })
  const catalogModel = await findGatewayCatalogModel(
    () => getCachedGatewayCatalog('vercel', { logger }),
    model,
    logger,
  )
  const isImageGenerationRequested = requestedTools.includes(
    'image_generation',
  )
  const offTools = withOffOfferReasoning(
    options.offTools ?? NO_OFF_TOOLS,
    key.offOfferTools,
  )

  function getInstance(feature?: KeyUsageFeature) {
    return meterLanguageModel(client(model), {
      scope,
      key: key!,
      modelId: model,
      gatewayId: 'vercel',
      pricing: catalogModel?.pricing,
      feature,
    })
  }

  async function generateChatTitle(message: string) {
    return await useChatTitle(
      getInstance('titles'),
      message,
      catalogModel?.maxOutputTokens,
      resolveGatewayEffort('off', catalogModel?.reasoning, offTools),
    )
  }

  /**
   * Vercel's gateway-executed search tools run provider-side within the same
   * generation step — `client.tools.perplexitySearch()` is a
   * `ProviderExecutedTool`, built with no `supportsDeferredResults` flag
   * (defaults `false`), so its result returns in the same turn rather than
   * requiring a follow-up step. No `toolChoice` is set, matching the
   * "let the model decide whether to search" policy the Qwen/OpenRouter
   * integrations already use. Defaults to Perplexity per the product
   * decision recorded in docs/providers/gateways.md — Vercel's own lead option.
   */
  function getTools(): FormattedTools {
    if (!requestedTools.includes('web_search')) {
      return {}
    }

    return {
      tools: {
        web_search: client.tools.perplexitySearch(),
      },
    }
  }

  return {
    instance: getInstance(),
    generateChatTitle,
    tools: getTools(),
    providerOptions: buildVercelProviderOptions({
      isImageGenerationRequested,
      googleDataSafeguards: options.googleDataSafeguards === true,
    }),
    client,
    maxOutputTokens: catalogModel?.maxOutputTokens,
    toolCall: catalogModel?.toolCall,
    contextLength: catalogModel?.contextLength,
    catalogMaxOutputTokens: catalogModel?.maxOutputTokens,
    /**
     * Unlike OpenRouter, Vercel AI Gateway needs no per-provider
     * `providerOptions` mapping here at all. `@ai-sdk/gateway`'s
     * `GatewayLanguageModel` is a transparent proxy — `doStream()`/
     * `doGenerate()` forward the entire standardized call-options object
     * (including the top-level `reasoning` field `index.post.ts` already
     * passes to every `streamText()` call) straight to Vercel's backend as
     * the request body (verified in the installed `@ai-sdk/gateway` package
     * source: `getArgs()` returns `optionsWithoutSignal` untouched). Vercel's
     * own backend — not this npm package — translates that single effort
     * level into each routed provider's native reasoning shape
     * (`reasoningEffort` for OpenAI, `thinking`/adaptive effort for
     * Anthropic, `thinkingLevel`/`thinkingBudget` for Google). See
     * docs/providers/gateways.md's "Gateway reasoning" section.
     *
     * Never sent alongside image generation. Live incident: Gemini via
     * Vercel AI Gateway with `reasoning: high` narrated its image generation
     * through `reasoning-file` content parts, an inline `data:` blob the
     * persistence pipeline didn't yet recognize, which overflowed D1's row
     * size limit and threw `message-persist-failed` (see
     * `assistant-files.ts`'s `stripUndeliveredInlineDataParts`, the general
     * fix for that class of bug). The client already hides the reasoning
     * toggle in image mode, so this only guards a stale client or a direct
     * API caller from reaching the same untested combination.
     */
    reasoning: isImageGenerationRequested
      ? undefined
      : resolveGatewayEffort(
        requestedReasoning,
        catalogModel?.reasoning,
        offTools,
      ),
  }
}

/**
 * A generation record is not queryable the moment its stream ends: measured
 * against the live API, `getGenerationInfo()` rejected at +0.3s, +2.5s,
 * +5.0s, +7.4s and +9.7s before succeeding at +12.0s. The original single
 * 1.5s retry therefore never saw a cost at all. Polling to roughly 15s
 * covers that with margin while staying well inside the 30s `waitUntil`
 * budget this runs under.
 */
async function fetchGenerationInfoWithRetry(
  client: GatewayProvider,
  generationId: string,
) {
  for (let attempt = 1; attempt < GENERATION_INFO_MAX_ATTEMPTS; attempt += 1) {
    try {
      return await client.getGenerationInfo({ id: generationId })
    } catch {
      await new Promise((resolve) => {
        setTimeout(resolve, GENERATION_INFO_RETRY_DELAY_MS)
      })
    }
  }

  return await client.getGenerationInfo({ id: generationId })
}

/**
 * Vercel AI Gateway only exposes the real generation cost through a
 * follow-up `getGenerationInfo()` call, keyed by a generation id that is
 * itself only known once the stream finishes — so this always runs after
 * the assistant message row already exists, as background work (see the
 * `scheduleBackgroundWork` caller in `index.post.ts`), updating the
 * already-persisted `usage` JSON column in place.
 *
 * This is now the FALLBACK path, not the primary one: the same total arrives
 * synchronously in `providerMetadata.gateway.cost`, which
 * `readVercelGatewayCost` reads and the send path persists before this ever
 * runs. So the first thing this does is re-read the row and stop if a
 * `totalCost` is already there — which also means the poll below costs
 * nothing on the normal path. It stays wired for a response that omits the
 * synchronous field, since that field's presence is observed behavior, not
 * a documented contract.
 *
 * Any failure is logged as non-fatal context, never thrown — a missing cost
 * must never surface as a chat error this long after the response already
 * streamed to the user. `db` is passed in explicitly rather than resolved
 * via `useDb()` here, since this runs as a detached background job outside
 * the request lifecycle.
 */
export async function persistVercelGenerationCost(input: {
  db: ReturnType<typeof useDb>
  client: GatewayProvider
  generationId: string
  publicId: string
  logger: { set: (fields: Record<string, unknown>) => void }
}): Promise<void> {
  try {
    const existing = await input.db.query.messages.findFirst({
      where: { publicId: input.publicId },
      columns: { usage: true },
    })

    if (!existing?.usage || existing.usage.totalCost !== undefined) {
      return
    }

    const generationInfo = await fetchGenerationInfoWithRetry(
      input.client,
      input.generationId,
    )

    await input.db.update(schema.messages)
      .set({
        usage: {
          ...existing.usage,
          totalCost: generationInfo.totalCost,
        },
      })
      .where(eq(schema.messages.publicId, input.publicId))
  } catch (exception) {
    input.logger.set({
      attributes: {
        vercelGenerationCost: {
          error: exceptionMessage(exception),
        },
      },
    })
  }
}
