import type { ReasoningCapability } from '../shared/types/reasoning.d'
import type { ModelResearchConfig } from '../shared/types/research.d'
import type {
  Model,
  ModelImageGenerationCapability,
  ModelLongPromptPrice,
  ModelPrice,
  ModelPriceChange,
  ModelPriceTier,
  ModelTool,
  Provider,
} from '../shared/types/providers.d'
import type { TranscriptionModel } from '../shared/types/voice-input.d'
import {
  resolveTranscriptionPerMinute,
  resolveTranscriptionPriceTier,
} from '../shared/utils/voice-input-price.ts'

export interface CuratedModelPrice {
  tokens: number
  input?: string
  output?: string
  display?: string
}

export interface CuratedModelCost {
  input: number
  output: number
  cacheRead?: number
  cacheWrite?: number
}

export interface CuratedModelCostChange extends Partial<CuratedModelCost> {
  from: string
}

export interface CuratedModel {
  id: string
  name?: string
  description?: string
  contextLength?: number
  maxOutputTokens?: number
  releaseDate?: string
  status?: 'deprecated' | 'beta' | 'alpha' | 'active'
  retiredAt?: string
  /**
   * Id of the curated model that takes the place of this one. A saved
   * selection moves to it once this model is legacy. With `status:
   * 'deprecated'` the provider itself answers this id with it. With only a
   * `retiredAt` the provider shuts this id down on that day, and its own
   * deprecation page names the replacement.
   */
  replacedBy?: string
  price: CuratedModelPrice
  /**
   * Per-million-token cost verified on the provider's own price page. It
   * replaces the fetched models.dev cost field by field, so the weekly
   * snapshot refresh cannot bring back a promo or wrong price.
   */
  pinnedCost?: CuratedModelCost
  /**
   * Prices the provider has announced for a later date, verified on its own
   * price page. Each change replaces the cost after `pinnedCost` field by
   * field from its `from` day (`YYYY-MM-DD`, UTC). The merged model keeps
   * today's price in `price` and lists the changes in `priceChanges`, which
   * `withActivePrice()` applies at run time, so the new price starts on its
   * day without a deploy.
   */
  pinnedCostChanges?: CuratedModelCostChange[]
  modalities?: Model['modalities']
  tools: ModelTool[]
  toolCall?: boolean
  default?: boolean
  forProjectMemory?: boolean
  imageGeneration?: ModelImageGenerationCapability
  reasoning?: ReasoningCapability
  reasoningAlwaysOn?: true
  research?: ModelResearchConfig
}

export interface CuratedProvider {
  id: string
  name: string
  /**
   * Overrides the models.dev top-level catalog key looked up by
   * `scripts/fetch-models-metadata.mjs` when it diverges from `id` — for
   * example this app's `qwen` provider id vs. models.dev's `alibaba` key.
   * Defaults to `id` when omitted.
   */
  modelsDevKey?: string
  /**
   * Input modalities removed from every merged model's `modalities.input`,
   * overriding both the models.dev snapshot and curated `modalities`. For a
   * delivery-pipeline limit the models themselves do not have — for example
   * xAI's Responses API rejects inline (data URL) PDFs, so Grok models read
   * PDFs on the xAI side but cannot receive them from this app.
   */
  excludedInputModalities?: string[]
  /**
   * Extra input modalities granted to every merged model whose input includes
   * the key (`{ image: ['pdf'] }`: a model that reads images also reads PDFs).
   * For a provider rule the models.dev catalog under-reports, applied before
   * `excludedInputModalities`.
   */
  impliedInputModalities?: Record<string, string[]>
  models: CuratedModel[]
  /**
   * Speech-to-text models for voice input. Fully hand-curated: models.dev has
   * no usable data for them, so `scripts/fetch-models-metadata.mjs` never
   * reads this list and no chat-model consumer ever sees it.
   */
  transcriptionModels?: CuratedTranscriptionModel[]
}

export type CuratedTranscriptionModel = Omit<TranscriptionModel, 'priceTier'>

export interface ModelSnapshotEntry {
  name: string
  description: string
  releaseDate?: string
  /**
   * The release date this id had before models.dev moved it to a newer
   * checkpoint under the same id (and a new name). Kept by
   * `scripts/fetch-models-metadata.mjs`; see `withFirstReleaseDate`.
   */
  firstReleaseDate?: string
  status?: 'deprecated' | 'beta' | 'alpha'
  toolCall?: boolean
  limit: {
    context: number
    /** The provider's own input limit, when it is lower than `context`. */
    input?: number
    output: number
  }
  modalities: {
    input: string[]
    output: string[]
  }
  cost: {
    input: number
    output: number
    cacheRead?: number
    cacheWrite?: number
    /** What a prompt from this number of tokens on costs, by rising length. */
    longPrompt?: {
      from: number
      input: number
      output: number
      cacheWrite?: number
    }[]
  }
}

export type ModelSnapshot = Record<string, ModelSnapshotEntry>

const highestPriceTier: ModelPriceTier = '$$$+'

export const tierCeilingsPerMillionTokens: [number, ModelPriceTier][] = [
  [0.5, '$'],
  [2, '$$'],
  [5, '$$$'],
]

const researchTierCeilingsPerTask: [number, ModelPriceTier][] = [
  [2, '$$'],
  [8, '$$$'],
]

const tierCeilingsPerImage: [number, ModelPriceTier][] = [
  [0.05, '$'],
  [0.1, '$$'],
  [0.25, '$$$'],
]

function resolveTier(
  amount: number,
  ceilings: [number, ModelPriceTier][],
): ModelPriceTier {
  for (const [ceiling, tier] of ceilings) {
    if (amount <= ceiling) {
      return tier
    }
  }

  return highestPriceTier
}

/**
 * Resolves a per-million-token USD amount against
 * `tierCeilingsPerMillionTokens`, the single source of truth for provider
 * pricing tiers.
 */
export function resolvePriceTierFromPerMillion(
  amount: number,
): ModelPriceTier {
  return resolveTier(amount, tierCeilingsPerMillionTokens)
}

/**
 * Read the upper bound out of a human price string such as `'$3–7 / task'`,
 * `'$0.041–$0.053 / medium image'`, `'~$10 / task'` or `'$0.25'`. Only
 * digits attached to a `$` count, so trailing units ("/ 1K image") never
 * leak into the number. The second bound's `$` is optional so both range
 * spellings (one leading `$`, or one per number) resolve the same way.
 */
export function parseUpperBoundPrice(value: string): number | null {
  const match = value.match(
    /\$\s*(\d+(?:\.\d+)?)(?:\s*[–—-]\s*\$?\s*(\d+(?:\.\d+)?))?/,
  )
  const upperBound = match?.[2] ?? match?.[1]

  if (upperBound === undefined) {
    return null
  }

  return Number(upperBound)
}

/**
 * Render a per-million-token dollar amount for display without losing
 * precision: `parsePrice()` in `server/utils/ai/cost-map.ts` reads these
 * strings back as billing input, so a fixed two-decimal round would
 * silently change costs for models priced at fractions of a cent. The
 * `from` prefix marks context-tiered pricing, where the number is the
 * cheapest tier rather than the only one.
 */
export function formatPrice(amount: number, tiered?: boolean): string {
  const isRoundedToCents = Number.isInteger(amount * 100)
  const formatted = isRoundedToCents ? amount.toFixed(2) : String(amount)

  return tiered ? `from $${formatted}` : `$${formatted}`
}

function resolvePriceTier(
  curated: CuratedModel,
  snapshot: ModelSnapshotEntry | undefined,
): ModelPriceTier {
  if (curated.research) {
    const costPerTask = parseUpperBoundPrice(curated.research.costEstimate)

    if (costPerTask !== null) {
      return resolveTier(costPerTask, researchTierCeilingsPerTask)
    }
  }

  if (curated.imageGeneration) {
    const costPerImage = parseUpperBoundPrice(
      curated.imageGeneration.costEstimate ?? curated.price.display ?? '',
    )

    if (costPerImage !== null) {
      return resolveTier(costPerImage, tierCeilingsPerImage)
    }
  }

  if (snapshot) {
    return resolvePriceTierFromPerMillion(snapshot.cost.input)
  }

  const curatedInput = parseUpperBoundPrice(curated.price.input ?? '')

  if (curatedInput !== null) {
    return resolveTier(curatedInput, tierCeilingsPerMillionTokens)
  }

  return highestPriceTier
}

function resolvePriceChanges(
  curated: CuratedModel,
  pricedSnapshot: ModelSnapshotEntry,
): { priceChanges?: ModelPriceChange[] } {
  if (!curated.pinnedCostChanges?.length) {
    return {}
  }

  const changes = [...curated.pinnedCostChanges].sort((first, second) => {
    return first.from.localeCompare(second.from)
  })
  const priceChanges = changes.map(({ from, ...changedCost }) => {
    const cost = { ...pricedSnapshot.cost, ...changedCost }

    return {
      from,
      price: mergedPrice(
        curated.price,
        formatPrice(cost.input, Boolean(cost.longPrompt)),
        formatPrice(cost.output, Boolean(cost.longPrompt)),
        cost,
      ),
      priceTier: resolvePriceTier(curated, { ...pricedSnapshot, cost }),
    }
  })

  return { priceChanges }
}

/**
 * Optional fields are omitted rather than set to `undefined`: the merged
 * catalog is injected into `runtimeConfig.public`, and Nuxt serializes an
 * `undefined` config value as an empty string — which would make
 * `price.display ?? …` resolve to `''` instead of falling through.
 */
function curatedCapabilities(curated: CuratedModel) {
  return {
    tools: curated.tools,
    ...(curated.default ? { default: curated.default } : {}),
    ...(curated.forProjectMemory
      ? { forProjectMemory: curated.forProjectMemory }
      : {}),
    ...(curated.imageGeneration
      ? { imageGeneration: curated.imageGeneration }
      : {}),
    ...(curated.reasoning ? { reasoning: curated.reasoning } : {}),
    ...(curated.reasoningAlwaysOn
      ? { reasoningAlwaysOn: curated.reasoningAlwaysOn }
      : {}),
    ...(curated.research ? { research: curated.research } : {}),
  }
}

function mergedPrice(
  curated: CuratedModelPrice,
  input: string,
  output: string,
  cost: Partial<ModelSnapshotEntry['cost']> = {},
): ModelPrice {
  return {
    tokens: curated.tokens,
    input,
    output,
    ...(curated.display ? { display: curated.display } : {}),
    ...(cost.cacheRead === undefined
      ? {}
      : { cacheRead: cost.cacheRead }),
    ...(cost.cacheWrite === undefined
      ? {}
      : { cacheWrite: cost.cacheWrite }),
    ...(cost.longPrompt
      ? { longPrompt: toLongPromptFactors(cost) }
      : {}),
  }
}

function getFactor(price: number | undefined, base: number | undefined) {
  return price && base ? price / base : 1
}

/**
 * As factors of the price of a short prompt, so that a price that Besidka
 * pins or a dated change keeps its higher step.
 */
function toLongPromptFactors(
  cost: Partial<ModelSnapshotEntry['cost']>,
): ModelLongPromptPrice[] {
  return (cost.longPrompt ?? []).map((step) => {
    return {
      from: step.from,
      inputFactor: Math.max(
        getFactor(step.input, cost.input),
        getFactor(step.cacheWrite, cost.cacheWrite),
      ),
      outputFactor: getFactor(step.output, cost.output),
    }
  })
}

function resolveMergedStatus(
  curated: CuratedModel,
  snapshot: ModelSnapshotEntry,
) {
  if (curated.status === 'active') {
    return {}
  }

  const status = curated.status ?? snapshot.status

  return status ? { status } : {}
}

function resolveReleaseDate(
  curated: CuratedModel,
  snapshot: ModelSnapshotEntry,
) {
  const releaseDate = curated.releaseDate
    ?? snapshot.firstReleaseDate
    ?? snapshot.releaseDate

  if (!releaseDate) {
    return {}
  }

  if (
    snapshot.releaseDate
    && snapshot.releaseDate.slice(0, 7) > releaseDate.slice(0, 7)
  ) {
    return { releaseDate, updatedOn: snapshot.releaseDate }
  }

  return { releaseDate }
}

function toFullyCuratedModel(curated: CuratedModel): Model {
  const {
    id,
    name,
    description,
    contextLength,
    maxOutputTokens,
    modalities,
    toolCall,
  } = curated

  if (
    name === undefined
    || description === undefined
    || contextLength === undefined
    || maxOutputTokens === undefined
    || modalities === undefined
    || toolCall === undefined
  ) {
    throw new Error(
      `Model "${id}" has no models.dev snapshot entry. Run `
      + '`pnpm run models:fetch`, or curate name, description, '
      + 'contextLength, maxOutputTokens, modalities and toolCall for it '
      + 'the way EXEMPT_IDS models are curated.',
    )
  }

  return {
    id,
    name,
    description,
    contextLength,
    maxOutputTokens,
    ...(curated.releaseDate ? { releaseDate: curated.releaseDate } : {}),
    ...(curated.status && curated.status !== 'active'
      ? { status: curated.status }
      : {}),
    ...(curated.retiredAt ? { retiredAt: curated.retiredAt } : {}),
    ...(curated.replacedBy ? { replacedBy: curated.replacedBy } : {}),
    price: mergedPrice(
      curated.price,
      curated.price.input ?? '',
      curated.price.output ?? '',
    ),
    priceTier: resolvePriceTier(curated, undefined),
    modalities,
    toolCall,
    ...curatedCapabilities(curated),
  }
}

/**
 * Merge one hand-curated model entry with its `models.dev` snapshot entry
 * into the fully shaped `Model` every consumer reads.
 *
 * Curated wins for product decisions (capabilities, tools, defaults, the
 * structural `price.tokens` divisor, the per-image `price.display` copy) and
 * for research-agent models, whose name, description and price deliberately
 * encode per-task billing that no per-token figure can express. Retirement
 * knowledge is also curated-only: a hand-set `status` outranks the fetched
 * one and `retiredAt` exists only in curated files, because models.dev has
 * no retirement dates. Everything else objective — specs, modalities,
 * release date, remaining status values, per-token cost —
 * comes from the snapshot, unless a curated `name`, `description` or
 * `releaseDate` is explicitly set, which always wins: it means models.dev's
 * value is worse than the curated one (a placeholder equal to the bare id, a
 * stale alias suffix like `(latest)`, a dated checkpoint name and blurb on
 * an alias the provider moves in place), not that the model itself is
 * curated content.
 * A model with no snapshot entry is fully curated by necessity; see
 * `EXEMPT_IDS` in `scripts/fetch-models-metadata.mjs`.
 */
export function mergeModelMetadata(
  curated: CuratedModel,
  snapshot: ModelSnapshotEntry | undefined,
): Model {
  if (!snapshot) {
    return toFullyCuratedModel(curated)
  }

  const keepCuratedPrice = !!curated.research
  const cost = curated.pinnedCost
    ? { ...snapshot.cost, ...curated.pinnedCost }
    : snapshot.cost
  const pricedSnapshot = { ...snapshot, cost }

  return {
    id: curated.id,
    name: curated.name ?? snapshot.name,
    description: curated.description ?? snapshot.description,
    contextLength: snapshot.limit.context,
    ...(snapshot.limit.input ? { maxInputTokens: snapshot.limit.input } : {}),
    maxOutputTokens: snapshot.limit.output,
    ...resolveReleaseDate(curated, snapshot),
    ...resolveMergedStatus(curated, snapshot),
    ...(curated.retiredAt ? { retiredAt: curated.retiredAt } : {}),
    ...(curated.replacedBy ? { replacedBy: curated.replacedBy } : {}),
    price: mergedPrice(
      curated.price,
      keepCuratedPrice
        ? curated.price.input ?? ''
        : formatPrice(cost.input, Boolean(cost.longPrompt)),
      keepCuratedPrice
        ? curated.price.output ?? ''
        : formatPrice(cost.output, Boolean(cost.longPrompt)),
      keepCuratedPrice ? {} : cost,
    ),
    priceTier: resolvePriceTier(curated, pricedSnapshot),
    ...(keepCuratedPrice
      ? {}
      : resolvePriceChanges(curated, pricedSnapshot)),
    modalities: snapshot.modalities,
    toolCall: snapshot.toolCall ?? curated.toolCall ?? false,
    ...curatedCapabilities(curated),
  }
}

function adjustInputModalities(
  model: Model,
  curated: CuratedProvider,
): Model {
  const { impliedInputModalities = {}, excludedInputModalities = [] } = curated
  const inputModalities = new Set(model.modalities.input)

  for (const [modality, impliedModalities] of Object.entries(
    impliedInputModalities,
  )) {
    if (!model.modalities.input.includes(modality)) {
      continue
    }

    for (const impliedModality of impliedModalities) {
      inputModalities.add(impliedModality)
    }
  }

  return {
    ...model,
    modalities: {
      ...model.modalities,
      input: [...inputModalities].filter((modality) => {
        return !excludedInputModalities.includes(modality)
      }),
    },
  }
}

export function mergeProvider(
  curated: CuratedProvider,
  snapshot: ModelSnapshot,
): Provider {
  const hasModalityRules = !!curated.excludedInputModalities?.length
    || Object.keys(curated.impliedInputModalities ?? {}).length > 0

  return {
    id: curated.id,
    name: curated.name,
    models: curated.models.map((model) => {
      const merged = mergeModelMetadata(model, snapshot[model.id])

      return hasModalityRules
        ? adjustInputModalities(merged, curated)
        : merged
    }),
    ...(curated.transcriptionModels?.length
      ? {
        transcriptionModels: curated.transcriptionModels.map((model) => {
          return toTranscriptionModel(model)
        }),
      }
      : {}),
  }
}

export { resolveTranscriptionPerMinute }

function toTranscriptionModel(
  curated: CuratedTranscriptionModel,
): TranscriptionModel {
  return {
    ...curated,
    priceTier: resolveTranscriptionPriceTier(curated.price),
  }
}
