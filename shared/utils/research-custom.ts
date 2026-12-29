import type { GatewayId, GatewayModel } from '#shared/types/gateways.d'
import type { Model } from '#shared/types/providers.d'
import type { ReasoningLevel } from '#shared/types/reasoning.d'
import type {
  ResearchBudgetCaps,
  ResearchCostEstimate,
  ResearchKeySearchProvider,
  ResearchPreset,
  ResearchSearchProvider,
  ResearchSettings,
} from '#shared/types/research-custom.d'
import type { OffTools } from '#shared/utils/tool-switches'
import { isModelLegacy } from '#shared/utils/model-lifecycle'
import {
  getGatewayReasoningControlState,
  getReasoningCapability,
  resolveSupportedReasoningLevel,
} from '#shared/utils/reasoning'
import { isDeepResearchModel } from '#shared/utils/research'
import {
  NO_OFF_TOOLS,
  limitReasoningCapability,
  limitReasoningLevel,
} from '#shared/utils/tool-switches'

const MINUTE_MS = 60_000

export const RESEARCH_PRESETS = [
  'quick',
  'standard',
  'max',
] as const satisfies readonly ResearchPreset[]

export const DEFAULT_RESEARCH_PRESET: ResearchPreset = 'standard'

export const RESEARCH_KEY_SEARCH_PROVIDERS = [
  'exa',
  'brave',
] as const satisfies readonly ResearchKeySearchProvider[]

export const RESEARCH_SEARCH_PROVIDERS = [
  ...RESEARCH_KEY_SEARCH_PROVIDERS,
  'native',
] as const satisfies readonly ResearchSearchProvider[]

/**
 * How a provider searches with the key of its model. A `hosted` search runs
 * inside the answer of the model, so Besidka cannot stop it in the middle. An
 * `api` search is a separate service that Besidka calls for every search.
 */
export type NativeResearchSearchKind = 'hosted' | 'api'

const NATIVE_SEARCH_KINDS: Readonly<
  Record<string, NativeResearchSearchKind | undefined>
> = {
  anthropic: 'hosted',
  google: 'hosted',
  openai: 'hosted',
  xai: 'hosted',
  qwen: 'hosted',
  deepseek: 'api',
  moonshotai: 'api',
}

/**
 * Qwen returns the addresses of its search only through its Responses API,
 * and not every model works there. The chat uses another API, so the
 * `web_search` tool of the catalog does not answer this.
 * @see https://www.alibabacloud.com/help/en/model-studio/web-search
 */
export const QWEN_RESPONSES_SEARCH_MODEL_IDS: ReadonlySet<string> = new Set([
  'qwen4-max',
  'qwen4-35b-a3b',
  'qwen3.8-max',
  'qwen3.8-flash',
  'qwen3.8-omni-flash',
  'qwen3.7-max',
  'qwen3.7-plus',
  'qwen3.7-flash',
  'qwen3.6-plus',
  'qwen3.6-flash',
  'qwen3.6-35b-a3b',
  'qwen3.5-plus',
  'qwen3.5-flash',
  'qwen3.5-397b-a17b',
  'qwen3.5-122b-a10b',
  'qwen3.5-27b',
  'qwen3.5-35b-a3b',
])

export const RESEARCH_PRESET_CAPS: Record<
  ResearchPreset,
  ResearchBudgetCaps
> = {
  quick: {
    searchCalls: 12,
    pageReads: 20,
    sources: 60,
    segments: 4,
    wallClockMs: 4 * MINUTE_MS,
    hardWallClockMs: 9 * MINUTE_MS,
  },
  standard: {
    searchCalls: 24,
    pageReads: 40,
    sources: 120,
    segments: 8,
    wallClockMs: 7 * MINUTE_MS,
    hardWallClockMs: 12 * MINUTE_MS,
  },
  max: {
    searchCalls: 40,
    pageReads: 60,
    sources: 200,
    segments: 12,
    wallClockMs: 10 * MINUTE_MS,
    hardWallClockMs: 15 * MINUTE_MS,
  },
}

/** Reasoning makes every answer slower, so a run gets more time for it. */
const REASONING_TIME_FACTORS: Record<ReasoningLevel, number> = {
  off: 1,
  low: 1,
  medium: 1.25,
  high: 1.5,
}

export const RESEARCH_MIN_COST_CAP_USD = 0.05

export const RESEARCH_MAX_COST_CAP_USD = 25

const COST_CAP_STEP_USD = 0.05

const ROUNDING_EPSILON = 1e-9

/**
 * A custom run needs a model that writes text and calls tools. The picker, the
 * composer and the server ask here, so the icon never promises a model that
 * the start then refuses.
 */
export function isCustomResearchModel(model: Model): boolean {
  return model.toolCall
    && model.modalities.output.includes('text')
    && !model.imageGeneration
    && !isDeepResearchModel(model)
    && !isModelLegacy(model)
}

/** A gateway that does not report tool calling is treated as without it. */
export function isCustomResearchGatewayModel(model: GatewayModel): boolean {
  const outputs = model.modalities?.output
  const writesText = outputs
    ? outputs.includes('text')
    : model.supportsImageGeneration !== true

  return model.toolCall === true && writesText
}

/**
 * Whether a run can use the web search of the model's own provider, so it
 * needs no key of a search provider. A gateway model never can.
 */
export function hasNativeResearchSearch(
  model: Model,
  providerId: string | null | undefined,
): boolean {
  if (!getNativeResearchSearchKind(providerId)) {
    return false
  }

  return providerId === 'qwen'
    ? QWEN_RESPONSES_SEARCH_MODEL_IDS.has(model.id)
    : model.tools.includes('web_search')
}

export function getNativeResearchSearchKind(
  providerId: string | null | undefined,
): NativeResearchSearchKind | null {
  return NATIVE_SEARCH_KINDS[providerId ?? ''] ?? null
}

/** Whether the searches run inside the answer, out of reach of Besidka. */
export function isHostedResearchSearch(
  searchProvider: ResearchSearchProvider,
  providerId: string | null | undefined,
): boolean {
  return searchProvider === 'native'
    && getNativeResearchSearchKind(providerId) === 'hosted'
}

function roundUpToMinute(durationMs: number): number {
  return Math.ceil(durationMs / MINUTE_MS) * MINUTE_MS
}

export function isResearchPreset(value: unknown): value is ResearchPreset {
  return typeof value === 'string'
    && (RESEARCH_PRESETS as readonly string[]).includes(value)
}

export function isResearchSearchProvider(
  value: unknown,
): value is ResearchSearchProvider {
  return typeof value === 'string'
    && (RESEARCH_SEARCH_PROVIDERS as readonly string[]).includes(value)
}

export function getResearchTimeFactor(
  reasoning: ReasoningLevel | null | undefined,
): number {
  return REASONING_TIME_FACTORS[reasoning ?? 'off']
}

/**
 * The level that a run uses, or `null` when the model gives no choice. The
 * start card and the server both ask here, so the card shows what will run.
 * OpenAI without an effort falls back to its own default, which can be higher
 * than low, so there the lowest choice is low.
 */
export function resolveResearchReasoning(
  requested: ReasoningLevel | null | undefined,
  target:
    | { gatewayId: GatewayId, supportsReasoning: boolean | undefined }
    | {
      gatewayId?: null
      providerId: string | null | undefined
      model: Pick<Model, 'reasoning'> | null | undefined
    },
  offTools: OffTools = NO_OFF_TOOLS,
): ReasoningLevel | null {
  if (!requested) {
    return null
  }

  const limited = limitReasoningLevel(requested, offTools)

  if (target.gatewayId) {
    const state = getGatewayReasoningControlState(
      target.gatewayId,
      target.supportsReasoning,
    )

    return state === 'configurable' ? limited : null
  }

  const capability = limitReasoningCapability(
    getReasoningCapability(target.model),
    offTools,
  )

  if (!capability) {
    return null
  }

  const level = limited === 'off' && target.providerId === 'openai'
    ? 'low'
    : limited

  return resolveSupportedReasoningLevel(level, capability)
}

export function getResearchCaps(
  preset: ResearchPreset,
  searchProvider: ResearchSearchProvider,
  reasoning?: ReasoningLevel | null,
): ResearchBudgetCaps {
  const caps = RESEARCH_PRESET_CAPS[preset]
  const timeFactor = getResearchTimeFactor(reasoning)

  return {
    ...caps,
    wallClockMs: roundUpToMinute(caps.wallClockMs * timeFactor),
    hardWallClockMs: roundUpToMinute(caps.hardWallClockMs * timeFactor),
    pageReads: searchProvider === 'exa' ? caps.pageReads : 0,
  }
}

/**
 * Reads the saved settings and drops anything that a newer or older version
 * of the app does not know.
 */
export function resolveResearchSettings(
  saved: Partial<ResearchSettings> | null | undefined,
): ResearchSettings {
  return {
    preset: isResearchPreset(saved?.preset)
      ? saved.preset
      : DEFAULT_RESEARCH_PRESET,
    searchProvider: isResearchSearchProvider(saved?.searchProvider)
      ? saved.searchProvider
      : null,
  }
}

/**
 * One run uses one search provider, because the terms of Exa and Brave forbid
 * mixing their results. Exa comes first: it can read whole pages. The search
 * of the model comes last: Besidka controls it the least.
 */
export function resolveResearchSearchProvider(
  preferred: ResearchSearchProvider | null,
  available: ReadonlySet<ResearchSearchProvider>,
): ResearchSearchProvider | null {
  if (preferred && available.has(preferred)) {
    return preferred
  }

  return RESEARCH_SEARCH_PROVIDERS.find((provider) => {
    return available.has(provider)
  }) ?? null
}

/** Rounds up to 5 cents, inside the limits of a cap. */
export function roundUpResearchCostCapUsd(costUsd: number): number {
  const steps = Math.ceil(costUsd / COST_CAP_STEP_USD - ROUNDING_EPSILON)
  const capUsd = Number((steps * COST_CAP_STEP_USD).toFixed(2))

  return Math.min(
    Math.max(capUsd, RESEARCH_MIN_COST_CAP_USD),
    RESEARCH_MAX_COST_CAP_USD,
  )
}

/**
 * The cost cap that the start card offers: the high end of the estimate,
 * rounded up to 5 cents. `null` when the price is unknown, so the user sets
 * the cap.
 */
export function getSuggestedResearchCostCapUsd(
  estimate: Pick<ResearchCostEstimate, 'highUsd'>,
): number | null {
  return estimate.highUsd === null
    ? null
    : roundUpResearchCostCapUsd(estimate.highUsd)
}
