import type { KeyUsageTotals } from '#shared/types/organization-usage.d'
import { JEV_MODEL_ID } from '#shared/utils/jev-policy'
import { getModel } from '#shared/utils/model'
import {
  ORGANIZATION_LIMIT_MAX,
  ORGANIZATION_LIMIT_MIN,
  formatLimitAmount,
} from '#shared/utils/organization-usage'
import { getProviders } from '#shared/utils/providers'
import { resolveProviderMetaByKeyProviderId } from '#shared/utils/provider-meta'
import { findReadAloudModel } from '#shared/utils/read-aloud'
import { findVoiceChatModel } from '#shared/utils/voice-chat'
import { listTranscriptionModels } from '#shared/utils/voice-input'

/** `default` follows the organization, null is no limit. */
export type OwnMonthlyLimitInput = 'default' | number | null

export const LIMIT_HINT = `From ${formatLimitAmount(ORGANIZATION_LIMIT_MIN)} `
  + `to ${formatLimitAmount(ORGANIZATION_LIMIT_MAX)}, for example 20 or 12.50`

/** Null for what the server would refuse. */
export function parseLimitAmount(value: number | string): number | null {
  const amount = Number(value)
  const isAmount = value !== ''
    && Number.isFinite(amount)
    && amount >= ORGANIZATION_LIMIT_MIN
    && amount <= ORGANIZATION_LIMIT_MAX

  return isAmount && Number(amount.toFixed(2)) === amount ? amount : null
}

/** An id that the app does not know stays as the provider wrote it. */
export function getUsageModelName(modelId: string): string {
  if (modelId === 'search') {
    return 'Web search'
  }

  if (modelId === JEV_MODEL_ID) {
    return 'Jev'
  }

  return getModel(modelId).model?.name
    ?? findVoiceChatModel(modelId)?.name
    ?? findReadAloudModel(modelId)?.name
    ?? listTranscriptionModels(getProviders().providers)
      .find(({ model }) => model.id === modelId)?.model.name
      ?? modelId
}

export function getUsageProviderName(keyProviderId: string): string {
  return resolveProviderMetaByKeyProviderId(keyProviderId)?.label
    ?? keyProviderId
}

export function describeRequests(requests: number): string {
  return `${requests.toLocaleString('en-US')} `
    + (requests === 1 ? 'request' : 'requests')
}

/** What the cost leaves out or guesses. Null when it is exact. */
export function describeUsageGaps(
  { estimatedRequests, unpricedRequests }: Pick<
    KeyUsageTotals,
    'estimatedRequests' | 'unpricedRequests'
  >,
): string | null {
  const parts = [
    ...estimatedRequests > 0
      ? [`The cost of ${describeRequests(estimatedRequests)} is an estimate.`]
      : [],
    ...unpricedRequests > 0
      ? [
        `The price of ${describeRequests(unpricedRequests)} is unknown, so `
        + 'the cost leaves them out.',
      ]
      : [],
  ]

  return parts.length > 0 ? parts.join(' ') : null
}
