import type {
  GatewayReasoning,
  GatewayReasoningEffort,
  SentReasoningEffort,
} from '#shared/types/gateways.d'
import type { ModelTool } from '#shared/types/providers.d'
import type {
  ReasoningCapability,
  ReasoningLevel,
} from '#shared/types/reasoning.d'
import { isWebSearchTool } from '#shared/utils/message-metadata'
import { getReasoningCapability } from '#shared/utils/reasoning'

/**
 * Parts of a chat that have no feature flag, but that whoever pays for the key
 * can turn off (BES-856): an organization for its members, and later the site
 * for an offer on its own key. Each caller builds a set of what is off, and
 * the functions here say what is left. An empty set changes nothing. See
 * "Tools of a chat" in `docs/organizations.md`.
 */
export const TOOL_SWITCH_KEYS = [
  'web-search',
  'image-generation',
  'high-reasoning',
] as const

export type ToolSwitchKey = typeof TOOL_SWITCH_KEYS[number]

export type OffTools = ReadonlySet<ToolSwitchKey>

export const NO_OFF_TOOLS: OffTools = new Set()

export function readOffTools(
  isOff: (key: ToolSwitchKey) => boolean,
): OffTools {
  return new Set(TOOL_SWITCH_KEYS.filter(isOff))
}

/**
 * The tools of a request or a model without what is off. A tool is left out
 * and not refused, like Run code, so a retry of an older message still works.
 */
export function withoutOffTools<Tool extends ModelTool>(
  tools: readonly Tool[],
  offTools: OffTools,
): Tool[] {
  return tools.filter((tool) => {
    return !(offTools.has('web-search') && isWebSearchTool(tool))
      && !(offTools.has('image-generation') && tool === 'image_generation')
  })
}

export function limitReasoningLevel(
  level: ReasoningLevel,
  offTools: OffTools,
): ReasoningLevel {
  return level === 'high' && offTools.has('high-reasoning') ? 'medium' : level
}

/**
 * The levels of a model without High. A model that has only High keeps it
 * when it cannot stop reasoning, and else has no reasoning to choose.
 */
export function limitReasoningCapability(
  capability: ReasoningCapability | null,
  offTools: OffTools,
): ReasoningCapability | null {
  if (capability?.mode !== 'levels' || !offTools.has('high-reasoning')) {
    return capability
  }

  const levels = capability.levels.filter(level => level !== 'high')

  if (levels.length === 0) {
    return capability.cannotDisable ? capability : null
  }

  return getReasoningCapability({ reasoning: { ...capability, levels } })
}

/** From the least to the most. */
export const GATEWAY_REASONING_EFFORTS = [
  'none', 'minimal', 'low', 'medium', 'high', 'xhigh', 'max',
] as const satisfies readonly GatewayReasoningEffort[]

function isBelowHigh(
  effort: GatewayReasoningEffort,
): effort is Exclude<SentReasoningEffort, 'high'> {
  return GATEWAY_REASONING_EFFORTS.indexOf(effort)
    < GATEWAY_REASONING_EFFORTS.indexOf('high')
}

/** A model of a gateway that reasons on High or above, whatever it is asked. */
export function isAlwaysHighReasoning(
  reasoning: GatewayReasoning | undefined,
): boolean {
  return Boolean(reasoning?.efforts.length)
    && !reasoning!.efforts.some(isBelowHigh)
}

/** Whether the model has a level to choose while High is off. */
export function hasEffortBelowHigh(
  reasoning: GatewayReasoning | undefined,
): boolean {
  return !reasoning || reasoning.efforts.some((effort) => {
    return effort !== 'none' && isBelowHigh(effort)
  })
}

/**
 * The effort to send to a gateway. Without a level the model uses its own
 * default, and that is often High or above, so with high reasoning off such a
 * model gets an effort by name. A level that the model does not have becomes
 * the nearest one below High, because the gateway could round it up.
 */
export function resolveGatewayEffort(
  requestedLevel: ReasoningLevel,
  reasoning: GatewayReasoning | undefined,
  offTools: OffTools,
): SentReasoningEffort | undefined {
  const level = limitReasoningLevel(requestedLevel, offTools)
  const requested = level === 'off' ? undefined : level

  if (!offTools.has('high-reasoning') || !reasoning) {
    return requested
  }

  const { defaultEffort, efforts } = reasoning

  if (!requested && defaultEffort && isBelowHigh(defaultEffort)) {
    return undefined
  }

  if (!requested && efforts.includes('none')) {
    return 'none'
  }

  const wanted = GATEWAY_REASONING_EFFORTS.indexOf(requested ?? 'low')
  const available = GATEWAY_REASONING_EFFORTS
    .filter(isBelowHigh)
    .filter(effort => effort !== 'none' && efforts.includes(effort))

  return available.findLast((effort) => {
    return GATEWAY_REASONING_EFFORTS.indexOf(effort) <= wanted
  }) ?? available[0] ?? (efforts.includes('none') ? 'none' : requested)
}
