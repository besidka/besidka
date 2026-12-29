import { createError } from 'evlog'
import type {
  GatewayModel,
  GatewayReasoning,
  GatewayReasoningEffort,
} from '#shared/types/gateways.d'
import {
  deriveGatewayImageGenerationSupport,
  isOpenRouterMetaRouterModelId,
  resolveGatewayWebSearchSupport,
} from '#shared/utils/gateway-capabilities'
import { GATEWAY_REASONING_EFFORTS } from '#shared/utils/tool-switches'
import { exceptionMessage } from '~~/server/utils/evlog-attributes'

const VERCEL_GATEWAY_MODELS_URL = 'https://ai-gateway.vercel.sh/v1/models'
const OPENROUTER_MODELS_URL = 'https://openrouter.ai/api/v1/models'
const CLOUDFLARE_ACCOUNTS_URL = 'https://api.cloudflare.com/client/v4/accounts'
const CLOUDFLARE_MODEL_SEARCH_PAGE_SIZE = 1000
const GATEWAY_CATALOG_FETCH_TIMEOUT_MS = 15_000
const TOKENS_PER_MILLION = 1_000_000
const GATEWAY_CATALOG_CACHE_TTL_MS = 60 * 60 * 1000
/**
 * Bump whenever `GatewayModel`'s shape changes in a way old cached entries
 * don't carry (e.g. round 4 added `supportsImageGeneration` and changed
 * `supportsWebSearch` from a boolean to a resolution string; this
 * restoration's own round added the required `toolCall` field, which older
 * cached entries never wrote at all; this round forces
 * `supportsImageGeneration` to `false` for OpenRouter meta-router ids like
 * `openrouter/auto`, which a `v3` cache entry may have written as `true` —
 * see `isOpenRouterMetaRouterModelId`; `v5` reads Cloudflare's flat
 * `max_output_length`, which a `v4` entry stored as a missing
 * `maxOutputTokens`; `v6` adds `reasoning`; `v7` adds `pricing.highest` and
 * `pricing.variesByProvider`; `v8` adds `hasAnswerLimit`) — a KV entry
 * written under the old schema would otherwise keep serving stale-shaped data
 * for up to
 * `GATEWAY_CATALOG_CACHE_TTL_MS` after deploy.
 */
const GATEWAY_CATALOG_SCHEMA_VERSION = 'v8'
/**
 * Cloudflare's catalog is a per-account resource (it requires the caller's
 * own account id + token), not a shared public one like Vercel's or
 * OpenRouter's — a much shorter freshness window bounds how long a user
 * would see a stale model list after adding a model to their own Workers AI
 * account, without reducing this to an uncached passthrough on every picker
 * open.
 */
const CLOUDFLARE_GATEWAY_CATALOG_CACHE_TTL_MS = 15 * 60 * 1000

interface VercelGatewayPriceStep {
  cost?: string
  min?: number
}

interface VercelGatewayPricing {
  input?: string
  output?: string
  input_cache_write?: string
  input_tiers?: VercelGatewayPriceStep[]
  output_tiers?: VercelGatewayPriceStep[]
  input_cache_write_tiers?: VercelGatewayPriceStep[]
  varies_by_provider?: boolean
}

interface VercelGatewayModalities {
  input: string[]
  output: string[]
}

interface VercelGatewayRawModel {
  id: string
  name: string
  description?: string
  context_window?: number
  max_tokens?: number
  type: string
  modalities?: VercelGatewayModalities
  supported_parameters?: string[]
  pricing?: VercelGatewayPricing
  tags?: string[]
  reasoning_options?: VercelGatewayReasoningOption[] | null
}

interface VercelGatewayReasoningOption {
  type: string
  values?: string[]
}

interface VercelGatewayModelsResponse {
  data: VercelGatewayRawModel[]
}

interface OpenRouterTokenPrices {
  prompt?: string
  completion?: string
  image_token?: string
  input_cache_write?: string
  input_cache_write_1h?: string
  internal_reasoning?: string
}

/** Another price for a long prompt, or for some hours of the day. */
interface OpenRouterPriceOverride extends OpenRouterTokenPrices {
  min_prompt_tokens?: number
}

interface OpenRouterPricing extends OpenRouterTokenPrices {
  request?: string
  overrides?: OpenRouterPriceOverride[]
}

interface OpenRouterArchitecture {
  input_modalities?: string[]
  output_modalities?: string[]
}

interface OpenRouterTopProvider {
  max_completion_tokens?: number | null
}

interface OpenRouterRawModel {
  id: string
  name: string
  description?: string
  context_length?: number
  architecture?: OpenRouterArchitecture
  pricing?: OpenRouterPricing
  supported_parameters?: string[]
  top_provider?: OpenRouterTopProvider
  reasoning?: OpenRouterReasoning | null
}

interface OpenRouterReasoning {
  supported_efforts?: string[] | null
  default_effort?: string | null
}

interface OpenRouterModelsResponse {
  data: OpenRouterRawModel[]
}

/**
 * Both Vercel AI Gateway and OpenRouter report `pricing` as per-token decimal
 * strings (e.g. `"0.0000025"`), unlike this app's curated static catalog,
 * which displays per-million-token strings. `GatewayModel.pricing` passes
 * each gateway's raw per-token strings through unchanged rather than
 * converting between the two conventions.
 */
export async function fetchVercelGatewayCatalog(): Promise<GatewayModel[]> {
  const response = await fetch(VERCEL_GATEWAY_MODELS_URL, {
    signal: AbortSignal.timeout(GATEWAY_CATALOG_FETCH_TIMEOUT_MS),
  })

  if (!response.ok) {
    throw createError({
      message: 'Failed to fetch Vercel AI Gateway model catalog',
      status: 502,
      why: `Vercel AI Gateway returned HTTP ${response.status}`,
      fix: 'Retry later or check https://ai-gateway.vercel.sh status',
    })
  }

  const payload = await response.json() as VercelGatewayModelsResponse

  return payload.data
    .filter(model => model.type === 'language')
    .map(normalizeVercelGatewayModel)
}

type HighestPrice = NonNullable<
  NonNullable<GatewayModel['pricing']>['highest']
>[number]

function getHighestPrice(prices: (string | undefined)[]): number {
  return Math.max(0, ...prices.map(price => Number(price ?? 0) || 0))
}

/** Nothing when no step costs more than the plain price of a token. */
function toHighestPrices(
  steps: HighestPrice[],
  plain: { input?: string, output?: string },
): { highest?: HighestPrice[] } {
  const isHigher = steps.some((step) => {
    return step.input > getHighestPrice([plain.input])
      || step.output > getHighestPrice([plain.output])
  })

  return isHigher
    ? { highest: steps.sort((first, second) => first.from - second.from) }
    : {}
}

function readVercelPricing(
  pricing: VercelGatewayPricing | undefined,
): GatewayModel['pricing'] {
  if (!pricing?.input || !pricing.output) {
    return undefined
  }

  const inputSteps = [
    { cost: pricing.input },
    { cost: pricing.input_cache_write },
    ...(pricing.input_tiers ?? []),
    ...(pricing.input_cache_write_tiers ?? []),
  ]
  const outputSteps = [
    { cost: pricing.output },
    ...(pricing.output_tiers ?? []),
  ]
  const starts = new Set([...inputSteps, ...outputSteps].map((step) => {
    return 'min' in step ? step.min ?? 0 : 0
  }))

  function getPriceFrom(steps: VercelGatewayPriceStep[], from: number) {
    return getHighestPrice(steps
      .filter(step => (step.min ?? 0) <= from)
      .map(step => step.cost))
  }

  const highest = [...starts].map((from) => {
    return {
      from,
      input: getPriceFrom(inputSteps, from),
      output: getPriceFrom(outputSteps, from),
    }
  })

  return {
    input: pricing.input,
    output: pricing.output,
    ...toHighestPrices(highest, pricing),
    ...(pricing.varies_by_provider ? { variesByProvider: true } : {}),
  }
}

function readOpenRouterHighestPrices(
  pricing: OpenRouterPricing,
): { highest?: HighestPrice[] } {
  const steps = [pricing, ...(pricing.overrides ?? [])]
    .map((prices: OpenRouterPriceOverride) => {
      return {
        from: prices.min_prompt_tokens ?? 0,
        input: getHighestPrice([
          prices.prompt,
          prices.image_token,
          prices.input_cache_write,
          prices.input_cache_write_1h,
        ]),
        output: getHighestPrice([
          prices.completion,
          prices.internal_reasoning,
        ]),
      }
    })

  return toHighestPrices(steps, {
    input: pricing.prompt,
    output: pricing.completion,
  })
}

function isReasoningEffort(value: unknown): value is GatewayReasoningEffort {
  return GATEWAY_REASONING_EFFORTS.some(effort => effort === value)
}

/**
 * Efforts that the list of Vercel gets wrong, checked with live sends. Its
 * entry of Mistral Large 4 says `none` and `high`, but the model refuses
 * `none` and answers with low, medium and high as what it supports.
 */
const VERCEL_EFFORT_CORRECTIONS: Readonly<
  Record<string, readonly GatewayReasoningEffort[]>
> = {
  'mistral/mistral-large-4': ['low', 'medium', 'high'],
}

/** Vercel names the efforts, but not the default one. */
function readVercelReasoning(
  model: VercelGatewayRawModel,
): GatewayReasoning | undefined {
  const correction = VERCEL_EFFORT_CORRECTIONS[model.id]

  if (correction) {
    return { efforts: [...correction] }
  }

  const options = model.reasoning_options ?? []
  const values = options.find(({ type }) => type === 'effort')?.values ?? []
  const efforts = values.filter(isReasoningEffort)

  if (efforts.length === 0) {
    return undefined
  }

  const canStop = options.some(({ type }) => type === 'toggle')

  return {
    efforts: canStop && !efforts.includes('none')
      ? ['none', ...efforts]
      : efforts,
  }
}

/**
 * A router of OpenRouter takes an effort, but its entry cannot say how the
 * model that it picks reasons, so it counts as one with the usual levels and
 * an unknown default.
 */
function readOpenRouterReasoning(
  model: OpenRouterRawModel,
): GatewayReasoning | undefined {
  if (!model.reasoning) {
    return model.supported_parameters?.includes('reasoning')
      ? { efforts: ['low', 'medium', 'high'] }
      : undefined
  }

  const { default_effort: defaultEffort, supported_efforts } = model.reasoning
  const efforts = (supported_efforts ?? []).filter(isReasoningEffort)

  if (efforts.length === 0) {
    return undefined
  }

  return {
    efforts,
    ...(isReasoningEffort(defaultEffort) ? { defaultEffort } : {}),
  }
}

/**
 * `tags` is Vercel's own coarse capability roster (also carries `'free'`,
 * `'vision'`, `'tool-use'`, …) and the only field that surfaces *native*
 * web-search support — `supported_parameters` never includes a web-search
 * entry, unlike OpenRouter's `web_search_options`. Absent a native tag,
 * every Vercel model (short of a confirmed image-generation one) resolves to
 * `'universal'`: Vercel's gateway-executed search tools
 * (`perplexitySearch()` and friends) work regardless of the underlying
 * model — see `resolveGatewayWebSearchSupport`.
 */
function normalizeVercelGatewayModel(
  model: VercelGatewayRawModel,
): GatewayModel {
  const supportsImageGeneration = deriveGatewayImageGenerationSupport(
    model.modalities?.output,
  )

  return {
    id: model.id,
    name: model.name,
    description: model.description,
    contextLength: model.context_window,
    maxOutputTokens: model.max_tokens,
    pricing: readVercelPricing(model.pricing),
    modalities: model.modalities,
    hasAnswerLimit: hasAnswerLimit(model.supported_parameters),
    supportsTools: model.supported_parameters?.includes('tools'),
    supportsReasoning: model.tags?.includes('reasoning'),
    reasoning: readVercelReasoning(model),
    supportsWebSearch: resolveGatewayWebSearchSupport({
      gatewayId: 'vercel',
      hasNativeSignal: Boolean(model.tags?.includes('web-search')),
      isImageGenerationModel: supportsImageGeneration,
    }),
    supportsImageGeneration,
    /**
     * Deliberately read from the `tool-use` tag rather than
     * `supported_parameters.includes('tools')` (which `supportsTools`
     * above already uses) — the Brave/Exa gate wants the same
     * coarse-but-curated capability roster `supportsReasoning` and
     * `supportsWebSearch`'s native signal read from, not the raw
     * per-request parameter list, so all three stay sourced from the same
     * kind of field. Verified against a live fetch: every one of 246
     * language models carrying `'tool-use'` in `tags` also carries `'tools'`
     * in `supported_parameters` in the current catalog, so the two sources
     * agree today — this picks the one specified for a gateway-model
     * `toolCall` gate.
     */
    toolCall: Boolean(model.tags?.includes('tool-use')),
  }
}

/**
 * The two names of the limit on an answer. OpenRouter turns one into the other
 * for the models of OpenAI.
 */
function hasAnswerLimit(parameters: string[] | undefined): boolean {
  return ['max_tokens', 'max_completion_tokens'].some((name) => {
    return parameters?.includes(name)
  })
}

export async function fetchOpenRouterCatalog(): Promise<GatewayModel[]> {
  const response = await fetch(OPENROUTER_MODELS_URL, {
    signal: AbortSignal.timeout(GATEWAY_CATALOG_FETCH_TIMEOUT_MS),
  })

  if (!response.ok) {
    throw createError({
      message: 'Failed to fetch OpenRouter model catalog',
      status: 502,
      why: `OpenRouter returned HTTP ${response.status}`,
      fix: 'Retry later or check https://openrouter.ai status',
    })
  }

  const payload = await response.json() as OpenRouterModelsResponse

  return payload.data.map(normalizeOpenRouterModel)
}

/**
 * `web_search_options` is documented as a native-search context-size
 * parameter (`low`/`medium`/`high`), i.e. "this model's own provider offers
 * server-side search" — a `'native'` signal, not "can this model search at
 * all". OpenRouter's universal `web` plugin (`plugins: [{ id: 'web' }]`)
 * works on any routed model regardless of that flag, so every model short
 * of a confirmed image-generation one resolves to at least `'universal'`.
 */
function normalizeOpenRouterModel(model: OpenRouterRawModel): GatewayModel {
  const supportsImageGeneration = isOpenRouterMetaRouterModelId(model.id)
    ? false
    : deriveGatewayImageGenerationSupport(
      model.architecture?.output_modalities,
    )

  return {
    id: model.id,
    name: model.name,
    description: model.description,
    contextLength: model.context_length,
    maxOutputTokens: model.top_provider?.max_completion_tokens ?? undefined,
    pricing: model.pricing?.prompt && model.pricing?.completion
      ? {
        input: model.pricing.prompt,
        output: model.pricing.completion,
        ...(Number(model.pricing.request ?? 0) !== 0 && {
          request: model.pricing.request,
        }),
        ...readOpenRouterHighestPrices(model.pricing),
      }
      : undefined,
    modalities: model.architecture
      ? {
        input: model.architecture.input_modalities ?? [],
        output: model.architecture.output_modalities ?? [],
      }
      : undefined,
    hasAnswerLimit: hasAnswerLimit(model.supported_parameters),
    supportsTools: model.supported_parameters?.includes('tools'),
    supportsReasoning: model.supported_parameters?.includes('reasoning'),
    reasoning: readOpenRouterReasoning(model),
    supportsWebSearch: resolveGatewayWebSearchSupport({
      gatewayId: 'openrouter',
      hasNativeSignal: Boolean(model.supported_parameters?.includes(
        'web_search_options',
      )),
      isImageGenerationModel: supportsImageGeneration,
    }),
    supportsImageGeneration,
    /**
     * `tool_choice` is checked alongside `tools` because OpenRouter's own
     * schema lists both as independent `supported_parameters` entries — a
     * live fetch confirmed every model carrying `tool_choice` also carries
     * `tools` today, but the two are documented as separate capabilities and
     * this reads both rather than relying on that being permanently true.
     */
    toolCall: Boolean(
      model.supported_parameters?.includes('tools')
      || model.supported_parameters?.includes('tool_choice'),
    ),
  }
}

export interface CloudflareGatewayCatalogCredentials {
  accountId: string
  apiKey: string
}

interface CloudflareGatewayLimit {
  value?: number
  unit?: string
}

interface CloudflareGatewayPricingEntry {
  type?: string
  unit?: string
  cost_usd?: string
}

interface CloudflareGatewayInputModality {
  type?: string
  supported_inputs?: {
    max_context_length?: CloudflareGatewayLimit
    max_prompt_length?: CloudflareGatewayLimit
  }
  pricing?: CloudflareGatewayPricingEntry[]
}

interface CloudflareGatewayOutputModality {
  type?: string
  max_length?: CloudflareGatewayLimit
  supported_parameters?: Record<string, unknown>
  pricing?: CloudflareGatewayPricingEntry[]
}

interface CloudflareGatewayRawModel {
  id: string
  name: string
  description?: string
  input_modalities?: Array<CloudflareGatewayInputModality | string>
  output_modalities?: Array<CloudflareGatewayOutputModality | string>
  context_length?: number
  max_output_length?: number
}

interface CloudflareGatewayModelsResponse {
  data: CloudflareGatewayRawModel[]
}

async function readCloudflareErrorCodes(
  response: Response,
): Promise<number[]> {
  try {
    const payload = await response.json() as {
      errors?: Array<{ code?: unknown }>
    }

    return (payload.errors ?? [])
      .map(cloudflareError => cloudflareError.code)
      .filter((code): code is number => typeof code === 'number')
  } catch {
    return []
  }
}

/**
 * Cloudflare's Workers AI REST API returns 401/403 (Cloudflare error code
 * 10000) for a token scoped for AI Gateway management only, without Workers
 * AI permission — a permissions problem on the user's own account, not an
 * outage, so it gets its own status/fix instead of collapsing into the
 * generic 502 below (which would be indistinguishable from a real outage).
 *
 * The mapped status is always 403, never 401: the client treats a 401
 * response as session death (see `app/app.vue`), and this is a per-key
 * permissions error, not an authentication failure.
 */
async function createCloudflareCatalogError(
  response: Response,
): Promise<ReturnType<typeof createError>> {
  if (response.status !== 401 && response.status !== 403) {
    return createError({
      message: 'Failed to fetch Cloudflare AI Gateway model catalog',
      status: 502,
      why: `Cloudflare returned HTTP ${response.status}`,
      fix: 'Check your Cloudflare account ID and API token, then retry',
    })
  }

  const codes = await readCloudflareErrorCodes(response)
  const codesSuffix = codes.length
    ? ` (error code ${codes.join(', ')})`
    : ''

  return createError({
    message: 'Failed to fetch Cloudflare AI Gateway model catalog',
    status: 403,
    why: `Cloudflare returned HTTP ${response.status}${codesSuffix}`,
    fix: 'API token needs Account > Workers AI > Read. Edit the token in '
      + 'the Cloudflare dashboard, then retry.',
  })
}

/**
 * Cloudflare's `format=openrouter` model search response is documented as
 * returning models "in marketplace format per OpenRouter specification" —
 * NOT the flat, consumer-facing shape `fetchOpenRouterCatalog` above parses
 * (`architecture.input_modalities: string[]`, flat `pricing.{prompt,
 * completion}`, top-level `supported_parameters: string[]`). OpenRouter's
 * "for providers" marketplace/listing format
 * (https://openrouter.ai/docs/guides/get-started/for-providers, schema
 * version 2.4, OpenAPI document at
 * https://openrouter.ai/docs/assets/provider-monitor-schema-v2.openapi.json)
 * is a structurally different, per-modality shape: `input_modalities`/
 * `output_modalities` are arrays of typed objects, each owning its own
 * `pricing` array of `{type, unit, cost_usd}` entries and its own
 * constraints (`supported_inputs.max_context_length.value` for context
 * length, `max_length.value` for max output tokens on the text output
 * modality). Tool-calling support is signaled by the presence of a `tools`
 * key in a text output modality's `supported_parameters` map, not a
 * top-level `supported_parameters: string[]` array.
 *
 * A live account (checked 2026-10-04) does NOT return that shape: it
 * returns OpenRouter's flat consumer shape instead, with string modalities
 * (`input_modalities: ['text']`), top-level `context_length` and
 * `max_output_length`, flat `pricing.{prompt,completion}` and a
 * `supported_features: string[]` list. The normalizer reads both shapes:
 * the per-modality values win when present, and the flat
 * `context_length`/`max_output_length` are the fallback. Missing
 * `maxOutputTokens` is not harmless on this gateway: the chat builder then
 * sends no `max_tokens`, Workers AI applies its 256-token default, and a
 * reasoning model such as `@cf/openai/gpt-oss-120b` spends all of it on
 * reasoning and returns `finish_reason: length` with empty content. Pricing
 * and tool support for the flat shape still come from the default-format
 * enrichment below, and the parsing stays defensive so an unexpected shape
 * degrades to a `{id, name}`-only `GatewayModel` rather than throwing.
 *
 * `supportsReasoning` is deliberately never set from this shape: unlike
 * `supportsTools`, whose `tools` key this schema documents landing in a text
 * output modality's `supported_parameters` map, nothing in the published
 * schema names a reasoning parameter key — it is backfilled from the
 * default-format `reasoning` property by `fetchCloudflareGatewayCatalog`
 * instead. `supportsWebSearch` always resolves to `undefined` here too: no
 * `@cf/` model has any web-search mechanism, native or universal (Cloudflare
 * AI Gateway itself states it provides no provider-agnostic web-search
 * abstraction) — `resolveGatewayWebSearchSupport` is still called, for the
 * same "one shared policy everywhere" reason the other two gateways use it,
 * but Cloudflare's tool policy admits no gateway-side `web_search`, so it can
 * only ever fall through to `undefined`.
 */
async function fetchCloudflareMarketplaceCatalog(
  credentials: CloudflareGatewayCatalogCredentials,
): Promise<GatewayModel[]> {
  const url = buildCloudflareModelSearchUrl(credentials.accountId, {
    format: 'openrouter',
  })
  const response = await fetch(url, {
    headers: {
      Authorization: `Bearer ${credentials.apiKey}`,
    },
    signal: AbortSignal.timeout(GATEWAY_CATALOG_FETCH_TIMEOUT_MS),
  })

  if (!response.ok) {
    throw await createCloudflareCatalogError(response)
  }

  const payload = await response.json() as CloudflareGatewayModelsResponse

  return (payload.data || []).map(normalizeCloudflareGatewayModel)
}

/**
 * Fetches Cloudflare's model catalog in both of the shapes its search
 * endpoint serves and joins them: the `format=openrouter` marketplace
 * projection the picker's model shape is built around, and Cloudflare's own
 * default format, whose `properties[]` array is the only place pricing,
 * `function_calling` and `reasoning` are exposed. See the Cloudflare
 * two-format join section in `docs/providers/gateways.md`.
 *
 * Only the marketplace fetch is load-bearing — its failure propagates so
 * `getCachedCloudflareGatewayCatalog` can still serve a stale catalog,
 * except when the failure is a 401/403 token rejection (see
 * `isCloudflareTokenRejection` there), which always propagates instead. The
 * enrichment fetch is best-effort and degrades to an unenriched catalog.
 */
export async function fetchCloudflareGatewayCatalog(
  credentials: CloudflareGatewayCatalogCredentials,
  options: GetCachedGatewayCatalogOptions = {},
): Promise<GatewayModel[]> {
  const [models, propertiesByModelName] = await Promise.all([
    fetchCloudflareMarketplaceCatalog(credentials),
    fetchCloudflareModelProperties(credentials, options),
  ])

  if (!propertiesByModelName) {
    return models
  }

  const enriched = models.map((model) => {
    return enrichCloudflareGatewayModel(model, propertiesByModelName)
  })

  options.logger?.set({
    gatewayCatalogEnrichment: {
      gateway: 'cloudflare',
      models: models.length,
      matched: models.filter((model) => {
        return propertiesByModelName.has(model.id)
      }).length,
      priced: enriched.filter(model => Boolean(model.pricing)).length,
    },
  })

  return enriched
}

function isCloudflareModalityObject<Modality extends { type?: string }>(
  modality: Modality | string,
): modality is Modality {
  return typeof modality !== 'string'
}

function readCloudflareModalityType(
  modality: { type?: string } | string,
): string | undefined {
  return isCloudflareModalityObject(modality) ? modality.type : modality
}

function readCloudflareModalityTypes(
  modalities: Array<{ type?: string } | string> | undefined,
): string[] | undefined {
  return modalities
    ?.map(readCloudflareModalityType)
    .filter((type): type is string => Boolean(type))
}

function findCloudflareTextInputModality(
  inputModalities: Array<CloudflareGatewayInputModality | string> | undefined,
): CloudflareGatewayInputModality | undefined {
  return inputModalities
    ?.filter(isCloudflareModalityObject)
    .find(modality => modality.type === 'text')
}

function findCloudflareTextOutputModality(
  outputModalities: Array<CloudflareGatewayOutputModality | string> | undefined,
): CloudflareGatewayOutputModality | undefined {
  return outputModalities
    ?.filter(isCloudflareModalityObject)
    .find(modality => modality.type === 'text')
}

function readCloudflareSupportsTools(
  outputModalities: Array<CloudflareGatewayOutputModality | string> | undefined,
): boolean | undefined {
  const modalityObjects = outputModalities?.filter(isCloudflareModalityObject)

  if (!modalityObjects?.length) {
    return undefined
  }

  return modalityObjects.some((modality) => {
    return Boolean(modality.supported_parameters?.tools)
  })
}

function findCloudflarePricingCost(
  entries: CloudflareGatewayPricingEntry[] | undefined,
  type: string,
): string | undefined {
  return entries?.find(entry => entry.type === type)?.cost_usd
}

function normalizeCloudflareGatewayModel(
  model: CloudflareGatewayRawModel,
): GatewayModel {
  const textInputModality = findCloudflareTextInputModality(
    model.input_modalities,
  )
  const textOutputModality = findCloudflareTextOutputModality(
    model.output_modalities,
  )
  const inputCost = findCloudflarePricingCost(
    textInputModality?.pricing,
    'prompt',
  )
  const outputCost = findCloudflarePricingCost(
    textOutputModality?.pricing,
    'completion',
  )
  const outputModalityTypes = readCloudflareModalityTypes(
    model.output_modalities,
  )
  const supportsImageGeneration = deriveGatewayImageGenerationSupport(
    outputModalityTypes,
  )

  return {
    id: model.id,
    name: model.name,
    description: model.description,
    contextLength: textInputModality?.supported_inputs
      ?.max_context_length?.value ?? model.context_length,
    maxOutputTokens: textOutputModality?.max_length?.value
      ?? model.max_output_length,
    pricing: inputCost && outputCost
      ? { input: inputCost, output: outputCost }
      : undefined,
    modalities: model.input_modalities || model.output_modalities
      ? {
        input: readCloudflareModalityTypes(model.input_modalities) || [],
        output: outputModalityTypes || [],
      }
      : undefined,
    /** Every text model of Workers AI takes `max_tokens`. */
    hasAnswerLimit: true,
    supportsTools: readCloudflareSupportsTools(model.output_modalities),
    supportsWebSearch: resolveGatewayWebSearchSupport({
      gatewayId: 'cloudflare',
      hasNativeSignal: false,
      isImageGenerationModel: supportsImageGeneration,
    }),
    supportsImageGeneration,
    /**
     * The marketplace shape's own `supported_parameters.tools` key (already
     * read into `supportsTools` above) is per-modality and, per this file's
     * own schema-fidelity note, absent from the flat shape a live account
     * returns. The specified source for the strict `toolCall`
     * gate is the default-format `function_calling` property instead, which
     * `enrichCloudflareGatewayModel` below fills in once the second fetch
     * resolves. `false` here is a placeholder pending that enrichment, not a
     * real "no tool support" signal — see `toolCall`'s own doc comment in
     * `shared/types/gateways.d.ts`.
     */
    toolCall: false,
  }
}

interface CloudflareModelProperty {
  property_id?: string
  value?: unknown
}

interface CloudflareModelSearchObject {
  id?: string
  name?: string
  properties?: CloudflareModelProperty[]
}

interface CloudflareModelSearchResponse {
  result?: CloudflareModelSearchObject[]
  data?: CloudflareModelSearchObject[]
}

type CloudflareModelPropertiesByName = Map<string, CloudflareModelProperty[]>

interface CloudflareModelPriceEntry {
  unit?: unknown
  price?: unknown
  currency?: unknown
}

function buildCloudflareModelSearchUrl(
  accountId: string,
  searchParams: Record<string, string>,
): string {
  const url = new URL(
    `${CLOUDFLARE_ACCOUNTS_URL}/${accountId}/ai/models/search`,
  )

  for (const [key, value] of Object.entries(searchParams)) {
    url.searchParams.set(key, value)
  }

  return url.toString()
}

function logCloudflareEnrichmentFailure(
  reason: string,
  options: GetCachedGatewayCatalogOptions,
): void {
  options.logger?.set({
    attributes: {
      gatewayCatalogEnrichment: {
        gateway: 'cloudflare',
        error: reason,
      },
    },
  })
}

/**
 * Fetches Cloudflare's default-format model catalog, whose per-model objects
 * carry the `properties[]` array the marketplace projection drops. Keyed by
 * `name` (the `@cf/vendor/model` string) because the default format puts an
 * internal UUID in `id` — the inverse of the marketplace format, where `id`
 * holds that same `@cf/...` string. Resolves to `undefined` on any failure so
 * the caller can serve an unenriched catalog instead of failing outright.
 */
async function fetchCloudflareModelProperties(
  credentials: CloudflareGatewayCatalogCredentials,
  options: GetCachedGatewayCatalogOptions,
): Promise<CloudflareModelPropertiesByName | undefined> {
  try {
    const url = buildCloudflareModelSearchUrl(credentials.accountId, {
      per_page: String(CLOUDFLARE_MODEL_SEARCH_PAGE_SIZE),
    })
    const response = await fetch(url, {
      headers: {
        Authorization: `Bearer ${credentials.apiKey}`,
      },
      signal: AbortSignal.timeout(GATEWAY_CATALOG_FETCH_TIMEOUT_MS),
    })

    if (!response.ok) {
      logCloudflareEnrichmentFailure(
        `Cloudflare returned HTTP ${response.status}`,
        options,
      )

      return undefined
    }

    const payload = await response.json() as CloudflareModelSearchResponse
    const entries = payload?.result || payload?.data

    if (!Array.isArray(entries)) {
      logCloudflareEnrichmentFailure('Unexpected response shape', options)

      return undefined
    }

    return buildCloudflareModelPropertiesMap(entries)
  } catch (exception) {
    logCloudflareEnrichmentFailure(exceptionMessage(exception), options)

    return undefined
  }
}

function buildCloudflareModelPropertiesMap(
  entries: CloudflareModelSearchObject[],
): CloudflareModelPropertiesByName {
  const propertiesByName: CloudflareModelPropertiesByName = new Map()

  for (const entry of entries) {
    if (typeof entry?.name !== 'string' || !Array.isArray(entry.properties)) {
      continue
    }

    propertiesByName.set(entry.name, entry.properties)
  }

  return propertiesByName
}

function findCloudflarePropertyValue(
  properties: CloudflareModelProperty[],
  propertyId: string,
): unknown {
  return properties.find((property) => {
    return property?.property_id === propertyId
  })?.value
}

function isPlainObject(value: unknown): value is Record<string, unknown> {
  return typeof value === 'object' && value !== null && !Array.isArray(value)
}

/**
 * Cloudflare declares every `properties[].value` as a string, but only some
 * hold one: `context_window`, `function_calling` and `reasoning` arrive as
 * `"128000"`/`"true"`, while `price` arrives as a real JSON array. Every
 * reader below coerces rather than trusts, and returns `undefined` on
 * anything it does not positively recognize.
 */
function coerceCloudflareBoolean(value: unknown): boolean | undefined {
  if (typeof value === 'boolean') {
    return value
  }

  if (typeof value === 'number') {
    if (value !== 0 && value !== 1) {
      return undefined
    }

    return value === 1
  }

  if (typeof value !== 'string') {
    return undefined
  }

  const normalized = value.trim().toLowerCase()

  if (normalized === 'true' || normalized === '1' || normalized === 'yes') {
    return true
  }

  if (normalized === 'false' || normalized === '0' || normalized === 'no') {
    return false
  }

  return undefined
}

function coerceCloudflareNumber(value: unknown): number | undefined {
  if (typeof value === 'number') {
    return Number.isFinite(value) ? value : undefined
  }

  if (typeof value !== 'string' || !value.trim()) {
    return undefined
  }

  const amount = Number(value)

  return Number.isFinite(amount) ? amount : undefined
}

function coerceCloudflareTokenCount(value: unknown): number | undefined {
  const amount = coerceCloudflareNumber(value)

  if (amount === undefined || amount <= 0) {
    return undefined
  }

  return Math.floor(amount)
}

function parseCloudflarePriceEntries(
  value: unknown,
): CloudflareModelPriceEntry[] {
  if (Array.isArray(value)) {
    return value.filter(isPlainObject)
  }

  if (isPlainObject(value)) {
    return [value]
  }

  if (typeof value !== 'string' || !value.trim()) {
    return []
  }

  try {
    const parsed: unknown = JSON.parse(value)

    if (!Array.isArray(parsed) && !isPlainObject(parsed)) {
      return []
    }

    return parseCloudflarePriceEntries(parsed)
  } catch {
    return []
  }
}

function resolveCloudflarePriceUnit(entry: CloudflareModelPriceEntry): string {
  return typeof entry.unit === 'string' ? entry.unit.trim().toLowerCase() : ''
}

function resolveCloudflarePriceDirection(
  entry: CloudflareModelPriceEntry,
): 'input' | 'output' | undefined {
  const unit = resolveCloudflarePriceUnit(entry)

  if (unit.includes('input') || unit.includes('prompt')) {
    return 'input'
  }

  if (unit.includes('output') || unit.includes('completion')) {
    return 'output'
  }

  return undefined
}

/**
 * Cloudflare publishes these as `"per M input tokens"` with a price of e.g.
 * `0.35`, meaning USD per million tokens, while `GatewayModel.pricing` is
 * per-token — hence the division. A unit this does not positively recognize
 * yields `undefined` rather than a guess, so an unfamiliar spelling costs a
 * missing badge instead of a price wrong by six orders of magnitude.
 */
function resolveCloudflarePricePerToken(
  entry: CloudflareModelPriceEntry,
): number | undefined {
  const amount = coerceCloudflareNumber(entry.price)
  const unit = resolveCloudflarePriceUnit(entry)

  if (amount === undefined || amount < 0 || !unit.includes('token')) {
    return undefined
  }

  if (
    typeof entry.currency === 'string'
    && entry.currency.trim().toLowerCase() !== 'usd'
  ) {
    return undefined
  }

  if (/\bper\s*1?\s*m(illion)?\b/.test(unit)) {
    return amount / TOKENS_PER_MILLION
  }

  if (/\bper\s*(1\s*)?token/.test(unit)) {
    return amount
  }

  return undefined
}

function extractCloudflarePricing(
  value: unknown,
): GatewayModel['pricing'] {
  const prices: { input?: string, output?: string } = {}

  for (const entry of parseCloudflarePriceEntries(value)) {
    const direction = resolveCloudflarePriceDirection(entry)
    const pricePerToken = resolveCloudflarePricePerToken(entry)

    if (!direction || pricePerToken === undefined || prices[direction]) {
      continue
    }

    prices[direction] = String(pricePerToken)
  }

  if (prices.input === undefined || prices.output === undefined) {
    return undefined
  }

  return { input: prices.input, output: prices.output }
}

/**
 * Backfills only what the marketplace response left `undefined` — a value the
 * primary shape already provided is never overwritten, so enrichment can add
 * signals but never contradict them.
 *
 * `toolCall` is the one exception, because it is a required, always-`false`
 * -or-`true` field rather than an optional advisory one: the marketplace
 * normalizer above can never set it to a real value (there is no reliable
 * marketplace-shape source for it), so its `false` is a placeholder, not a
 * genuine signal a `??` backfill would need to protect. This still never
 * *contradicts* a genuine signal, because there isn't one yet to contradict —
 * it resolves the field for the first time.
 */
function enrichCloudflareGatewayModel(
  model: GatewayModel,
  propertiesByModelName: CloudflareModelPropertiesByName,
): GatewayModel {
  const properties = propertiesByModelName.get(model.id)

  if (!properties) {
    return model
  }

  return {
    ...model,
    contextLength: model.contextLength ?? coerceCloudflareTokenCount(
      findCloudflarePropertyValue(properties, 'context_window'),
    ),
    pricing: model.pricing ?? extractCloudflarePricing(
      findCloudflarePropertyValue(properties, 'price'),
    ),
    supportsTools: model.supportsTools ?? coerceCloudflareBoolean(
      findCloudflarePropertyValue(properties, 'function_calling'),
    ),
    supportsReasoning: model.supportsReasoning ?? coerceCloudflareBoolean(
      findCloudflarePropertyValue(properties, 'reasoning'),
    ),
    toolCall: coerceCloudflareBoolean(
      findCloudflarePropertyValue(properties, 'function_calling'),
    ) ?? model.toolCall,
  }
}

interface CloudflareGatewayCatalogCacheEntry {
  models: GatewayModel[]
  cachedAt: number
}

async function sha256Hex(value: string): Promise<string> {
  const bytes = new TextEncoder().encode(value)
  const digest = await crypto.subtle.digest('SHA-256', bytes)

  return Array.from(new Uint8Array(digest))
    .map(byte => byte.toString(16).padStart(2, '0'))
    .join('')
}

/**
 * A 401/403 means the caller's own token lost (or never had) Workers AI
 * permission — a stale cached catalog must never mask that from the picker,
 * since the token could keep failing indefinitely while the cache keeps
 * looking healthy. Every other failure (a transient outage, a 5xx) still
 * falls back to a stale catalog below.
 */
function isCloudflareTokenRejection(exception: unknown): boolean {
  const status = (exception as { status?: unknown } | null)?.status

  return status === 401 || status === 403
}

/**
 * Cloudflare's catalog needs the caller's own account id + token, so it
 * cannot share `getCachedGatewayCatalog`'s global, zero-arg cache further
 * down in this file — each account gets its own cache entry. Mirrors the
 * same freshness/stale-fallback/non-fatal-cache-write-failure behavior as
 * the public gateways, with one deliberate exception: a fresh fetch that
 * fails with a 401/403 (the token lost, or never had, Workers AI
 * permission) always propagates instead of falling back to a stale cache
 * entry — see `isCloudflareTokenRejection`.
 *
 * The cache key includes a hash of the caller's own `apiKey`
 * (`gateway-catalog:${GATEWAY_CATALOG_SCHEMA_VERSION}:cloudflare:` +
 * `${accountId}:${sha256Hex(apiKey)}`), not just the `accountId`. The POST
 * route that saves these credentials never
 * validates the accountId+apiKey pair against Cloudflare, so a user could
 * save someone else's real (or guessed) `accountId` alongside their own
 * fake `apiKey`. Keying the cache on `accountId` alone would let that user
 * read another account's model list on a cache hit, as long as the real
 * account owner's genuine request had already populated the cache within
 * the TTL window. Hashing in the apiKey means a cache hit is only possible
 * for someone who has previously supplied that exact token for that
 * account — which requires their own prior request to have actually reached
 * Cloudflare's API with it. Only the hash is stored in the key, never the
 * raw apiKey.
 */
export async function getCachedCloudflareGatewayCatalog(
  credentials: CloudflareGatewayCatalogCredentials,
  options: GetCachedGatewayCatalogOptions = {},
): Promise<GatewayModel[]> {
  const cache = useStorage('cache')
  const apiKeyHash = await sha256Hex(credentials.apiKey)
  const cacheKey = `gateway-catalog:${GATEWAY_CATALOG_SCHEMA_VERSION}:`
    + `cloudflare:${credentials.accountId}:${apiKeyHash}`
  const cached = await cache.getItem<CloudflareGatewayCatalogCacheEntry>(
    cacheKey,
  )
  const now = Date.now()

  if (
    cached
    && now - cached.cachedAt < CLOUDFLARE_GATEWAY_CATALOG_CACHE_TTL_MS
  ) {
    return cached.models
  }

  let models: GatewayModel[]

  try {
    models = await fetchCloudflareGatewayCatalog(credentials, options)
  } catch (exception) {
    if (!cached || isCloudflareTokenRejection(exception)) {
      throw exception
    }

    options.logger?.set({
      gatewayCatalogFetch: {
        gateway: 'cloudflare',
        servedStale: true,
      },
      attributes: {
        gatewayCatalogFetch: {
          error: exceptionMessage(exception),
        },
      },
    })

    return cached.models
  }

  try {
    await cache.setItem<CloudflareGatewayCatalogCacheEntry>(cacheKey, {
      models,
      cachedAt: now,
    })
  } catch (exception) {
    options.logger?.set({
      attributes: {
        gatewayCatalogCacheWrite: {
          gateway: 'cloudflare',
          error: exceptionMessage(exception),
        },
      },
    })
  }

  return models
}

type CachedGatewayId = 'vercel' | 'openrouter'

const gatewayCatalogFetchers: Record<
  CachedGatewayId,
  () => Promise<GatewayModel[]>
> = {
  vercel: fetchVercelGatewayCatalog,
  openrouter: fetchOpenRouterCatalog,
}

interface GatewayCatalogCacheEntry {
  models: GatewayModel[]
  cachedAt: number
}

interface GetCachedGatewayCatalogOptions {
  logger?: { set: (fields: Record<string, unknown>) => void }
}

/**
 * Caches each gateway's catalog globally in KV (public data, no per-user
 * variance) with a 1-hour freshness window. The cache entry itself never
 * expires in storage — freshness is decided entirely by comparing `cachedAt`
 * against the TTL — so a stale copy always remains available as a fallback
 * if the upstream fetch fails. A cache-write failure never discards a valid
 * freshly-fetched catalog — it is logged as non-fatal context instead.
 */
export async function getCachedGatewayCatalog(
  gatewayId: CachedGatewayId,
  options: GetCachedGatewayCatalogOptions = {},
): Promise<GatewayModel[]> {
  const cache = useStorage('cache')
  const cacheKey = `gateway-catalog:${GATEWAY_CATALOG_SCHEMA_VERSION}:`
    + gatewayId
  const cached = await cache.getItem<GatewayCatalogCacheEntry>(cacheKey)
  const now = Date.now()

  if (cached && now - cached.cachedAt < GATEWAY_CATALOG_CACHE_TTL_MS) {
    return cached.models
  }

  let models: GatewayModel[]

  try {
    models = await gatewayCatalogFetchers[gatewayId]()
  } catch (exception) {
    if (!cached) {
      throw exception
    }

    options.logger?.set({
      gatewayCatalogFetch: {
        gateway: gatewayId,
        servedStale: true,
      },
      attributes: {
        gatewayCatalogFetch: {
          error: exceptionMessage(exception),
        },
      },
    })

    return cached.models
  }

  try {
    await cache.setItem<GatewayCatalogCacheEntry>(cacheKey, {
      models,
      cachedAt: now,
    })
  } catch (exception) {
    options.logger?.set({
      attributes: {
        gatewayCatalogCacheWrite: {
          gateway: gatewayId,
          error: exceptionMessage(exception),
        },
      },
    })
  }

  return models
}

/**
 * Best-effort lookup of one model's own catalog entry, used by the Vercel
 * and Cloudflare chat builders to read `maxOutputTokens`/`pricing` before
 * sending a request (see `docs/providers/gateways.md`'s max-tokens capping
 * section). `fetchCatalog` is expected to be a call to one of the two
 * `getCached*GatewayCatalog` functions above, so this is a cache hit in the
 * common case — a user only ever sends to a gateway model they already saw
 * in the picker, which just fetched the same catalog. Any failure (cold
 * cache plus an upstream outage, an unexpected response shape, etc.)
 * resolves to `undefined` rather than throwing, so a transient catalog
 * problem never blocks an otherwise-valid chat send.
 */
export async function findGatewayCatalogModel(
  fetchCatalog: () => Promise<GatewayModel[]>,
  modelId: string,
  logger?: { set: (fields: Record<string, unknown>) => void },
): Promise<GatewayModel | undefined> {
  try {
    const models = await fetchCatalog()

    return models.find(model => model.id === modelId)
  } catch (exception) {
    logger?.set({
      attributes: {
        gatewayCatalogModelLookup: {
          error: exceptionMessage(exception),
        },
      },
    })

    return undefined
  }
}
