import type { ModelPriceTier } from '../types/providers.d'
import type { VoiceInputPrice } from '../types/voice-input.d'

/**
 * Per-minute ceilings of the voice model price tiers. Shared by the curated
 * direct catalog (`providers/merge.ts`) and the gateway voice catalog
 * (`shared/utils/voice-input-gateway-models.ts`), so a model costs the same
 * number of `$` signs on every route. Relative imports only: the providers
 * folder is also loaded by scripts outside Nuxt.
 */
const tierCeilingsPerMinute: [number, ModelPriceTier][] = [
  [0.005, '$'],
  [0.012, '$$'],
  [0.03, '$$$'],
]

export function resolveTranscriptionPerMinute(price: VoiceInputPrice): number {
  return price.unit === 'minute' ? price.perMinute : price.estimatedPerMinute
}

export function resolveTranscriptionPriceTier(
  price: VoiceInputPrice,
): ModelPriceTier {
  const perMinute = resolveTranscriptionPerMinute(price)

  for (const [ceiling, tier] of tierCeilingsPerMinute) {
    if (perMinute <= ceiling) {
      return tier
    }
  }

  return '$$$+'
}

function formatUsd(amount: number): string {
  return `$${Number(amount.toPrecision(3))}`
}

export function perMinutePrice(perMinute: number): VoiceInputPrice {
  return {
    unit: 'minute',
    perMinute,
    display: `${formatUsd(perMinute)} / minute`,
  }
}

export function tokenPrice(
  audioInputPerMillion: number,
  textOutputPerMillion: number,
  audioTokensPerSecond: number,
  estimatedPerMinute: number,
): VoiceInputPrice {
  return {
    unit: 'tokens',
    audioInputPerMillion,
    textOutputPerMillion,
    audioTokensPerSecond,
    estimatedPerMinute,
    display: `~${formatUsd(estimatedPerMinute)} / minute`,
  }
}
