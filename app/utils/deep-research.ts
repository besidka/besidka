import type { UIMessage } from 'ai'
import type { GatewayId, GatewayModel } from '#shared/types/gateways.d'
import type {
  CustomResearchJobView,
  ResearchCostEstimate,
  ResearchPreset,
  ResearchSearchProvider,
} from '#shared/types/research-custom.d'
import type {
  ResearchJobLevel,
  ResearchMetadata,
} from '#shared/types/research.d'
import type { SegmentedOption } from '~/types/chat-input-tools'
import {
  isResearchPreset,
  RESEARCH_MAX_COST_CAP_USD,
  RESEARCH_PRESET_CAPS,
  RESEARCH_PRESETS,
} from '#shared/utils/research-custom'

export const DEEP_RESEARCH_LABEL = 'Deep research'

export const DEEP_RESEARCH_ICON = 'lucide:telescope'

export const RESEARCH_PRESET_LABELS: Record<ResearchPreset, string> = {
  quick: 'Quick',
  standard: 'Standard',
  max: 'Maximum',
}

export const RESEARCH_SEARCH_PROVIDER_LABELS: Record<
  ResearchSearchProvider,
  string
> = {
  exa: 'Exa',
  brave: 'Brave Search',
  native: 'Built-in',
}

export function getResearchPresetSegments(
  isMaxAvailable: boolean,
): SegmentedOption<ResearchPreset>[] {
  return RESEARCH_PRESETS
    .filter(preset => preset !== 'max' || isMaxAvailable)
    .map((preset) => {
      const sources = `${RESEARCH_PRESET_CAPS[preset].sources} sources`

      return {
        value: preset,
        label: RESEARCH_PRESET_LABELS[preset],
        title: `${RESEARCH_PRESET_LABELS[preset]}, up to ${sources}`,
        sub: sources,
        testId: `research-preset-${preset}`,
      }
    })
}

/** The deepest saved choice falls back when the account cannot use it. */
export function resolveAvailableResearchPreset(
  preset: ResearchPreset,
  isMaxAvailable: boolean,
): ResearchPreset {
  return preset === 'max' && !isMaxAvailable ? 'standard' : preset
}

export function formatResearchUsd(amount: number): string {
  if (amount > 0 && amount < 0.01) {
    return 'less than $0.01'
  }

  return `$${amount.toFixed(2)}`
}

export function formatResearchEstimate(
  estimate: Pick<ResearchCostEstimate, 'lowUsd' | 'highUsd'>,
): string {
  const { highUsd, lowUsd } = estimate

  if (lowUsd === null || highUsd === null) {
    return 'Unknown price'
  }

  const low = formatResearchUsd(lowUsd)
  const high = formatResearchUsd(highUsd)

  return low === high ? high : `${low} to ${high}`
}

/** The text of the message that a research job answers. */
export function getResearchQuestion(
  messages: UIMessage[],
  userMessageId: string | undefined,
): string {
  const question = messages.find(message => message.id === userMessageId)

  return question?.parts.find(part => part.type === 'text')?.text ?? ''
}

export function parseResearchCostCap(value: string): number | null {
  const amount = value.trim().replace(',', '.')

  return /^(?:\d+\.?\d*|\.\d+)$/.test(amount) ? Number(amount) : null
}

/** The first problem of a typed cost limit, or an empty string. */
export function getResearchCostCapProblem(
  costCapUsd: number | null,
  minCostCapUsd: number,
): string {
  if (costCapUsd === null) {
    return 'Enter the most this research may cost.'
  }

  if (costCapUsd < minCostCapUsd) {
    const minimum = (Math.ceil(minCostCapUsd * 100) / 100).toFixed(2)

    return `Set at least $${minimum}, or pick fewer sources or a cheaper`
      + ' model.'
  }

  return costCapUsd > RESEARCH_MAX_COST_CAP_USD
    ? `Set at most $${RESEARCH_MAX_COST_CAP_USD}.`
    : ''
}

export function getResearchLevelLabel(level: ResearchJobLevel): string {
  if (level === 'thorough') {
    return 'Thorough'
  }

  return isResearchPreset(level) ? RESEARCH_PRESET_LABELS[level] : 'Quick'
}

/** A gateway model falls back to its id until its catalog is loaded. */
export function getResearchModelName(
  modelId: string,
  gatewayId: GatewayId | null | undefined,
  gatewayCatalogs: Partial<Record<GatewayId, GatewayModel[]>>,
): string {
  if (!gatewayId) {
    return getModel(modelId).model?.name ?? modelId
  }

  return gatewayCatalogs[gatewayId]?.find(model => model.id === modelId)?.name
    ?? modelId
}

function formatCount(count: number, singular: string): string {
  return `${count} ${count === 1 ? singular : pluralizeResearchUnit(singular)}`
}

function pluralizeResearchUnit(singular: string): string {
  return singular.endsWith('ch') ? `${singular}es` : `${singular}s`
}

/** What a running research has done so far, next to its limits. */
export function formatResearchProgress(custom: CustomResearchJobView): string {
  const { caps, costCapUsd, progress } = custom

  if (!progress) {
    return ''
  }

  const spentUsd = progress.tokenCostUsd + progress.searchCostUsd
  const spent = formatResearchUsd(spentUsd)
  const cost = costCapUsd === null || progress.hasUnknownCost
    ? ''
    : `${spent} of ${formatResearchUsd(costCapUsd)}`

  return [
    `${progress.sources} of ${caps.sources} sources`,
    formatCount(progress.searchCalls, 'search'),
    cost,
  ].filter(Boolean).join(' · ')
}

export function formatResearchSummary(
  custom: NonNullable<ResearchMetadata['custom']>,
): string {
  const cost = formatResearchUsd(custom.costUsd)

  return [
    formatCount(custom.sourcesFound, 'source'),
    formatCount(custom.searchCalls, 'search'),
    custom.hasUnknownCost ? `at least ${cost}` : cost,
  ].join(' · ')
}

/** Why a report is shorter than the user may expect, or an empty string. */
export function getResearchReportNotice(
  custom: NonNullable<ResearchMetadata['custom']>,
): string {
  if (custom.stopNotice) {
    return custom.stopNotice
  }

  if (custom.isNotesOnly) {
    return 'The report could not be written, so these are the research notes.'
  }

  return custom.isTruncated
    ? 'The report was cut short by its length limit.'
    : ''
}
