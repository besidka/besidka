import type { GatewayModel } from '#shared/types/gateways.d'
import type { ModelPrice } from '#shared/types/providers.d'
import { parsePerTokenPrice } from '#shared/utils/gateway-pricing'

/**
 * How much a free offer may cost and how long a free request may be (BES-802).
 * See "Spending limits" in `docs/site-keys-and-default-models.md`.
 */

const TOKENS_PER_MILLION = 1_000_000

/** In USD. The page starts a new offer with these two. */
export const DEFAULT_PERSON_DAILY_LIMIT = 0.05
export const DEFAULT_SITE_DAILY_LIMIT = 2

export const MIN_OFFER_LIMIT = 0.01
export const MAX_OFFER_LIMIT = 10_000

/** The owner gets an email when this part of a limit is spent. */
export const LIMIT_ALERT_SHARE = 0.8

/**
 * The input of a free request stays below this number of tokens, counted at
 * their highest: one for each byte of text. It is where the price of Claude
 * Haiku 5.5 goes up.
 */
export const FREE_INPUT_TOKENS = 100_000

/** The answer of one request to a model, with its reasoning. */
export const FREE_OUTPUT_TOKENS = 16_000

/** More than any provider counts for one image in its best quality. */
export const FREE_IMAGE_TOKENS = 12_000

/**
 * The instructions, the tools and a short chat of an ordinary message, and the
 * title that is written at the same time. With all tools of Besidka on, an
 * empty chat has about 40,000 (2026-12-29).
 */
const ORDINARY_INPUT_TOKENS = 60_000

/** Why Besidka stopped an offer by itself. */
export type OfferStopReason = 'total-limit' | 'billing'

export const FREE_ACCESS_LIMIT_CODE = 'free-access-limit'
export const FREE_ACCESS_TOO_LONG_CODE = 'free-access-too-long'
export const FREE_ACCESS_BUSY_CODE = 'free-access-busy'

/** In USD, of one token. */
export interface HighestRates {
  input: number
  output: number
}

function parsePrice(price: string): number | null {
  const amount = Number(price.replace(/^from /, '').replace(/[$,]/g, ''))

  return price && Number.isFinite(amount) ? amount : null
}

/** The most that the tokens of a direct model cost in a prompt this long. */
export function getHighestModelRates(
  price: ModelPrice,
  inputTokens: number,
): HighestRates | null {
  const input = parsePrice(price.input)
  const output = parsePrice(price.output)

  if (
    input === null
    || output === null
    || price.tokens !== TOKENS_PER_MILLION
  ) {
    return null
  }

  const steps = (price.longPrompt ?? []).filter(({ from }) => {
    return from <= inputTokens
  })
  const inputFactor = Math.max(1, ...steps.map(step => step.inputFactor))
  const outputFactor = Math.max(1, ...steps.map(step => step.outputFactor))
  const highestInput = Math.max(
    input,
    price.cacheWrite ?? 0,
    price.cacheRead ?? 0,
  )

  return {
    input: highestInput * inputFactor / TOKENS_PER_MILLION,
    output: output * outputFactor / TOKENS_PER_MILLION,
  }
}

/** Null without one known price that holds for every provider behind it. */
export function getHighestGatewayRates(
  pricing: GatewayModel['pricing'],
  inputTokens: number,
): HighestRates | null {
  const input = parsePerTokenPrice(pricing?.input)
  const output = parsePerTokenPrice(pricing?.output)

  if (
    input === null
    || output === null
    || pricing?.request
    || pricing?.variesByProvider
  ) {
    return null
  }

  const steps = (pricing?.highest ?? []).filter(({ from }) => {
    return from <= inputTokens
  })

  return {
    input: Math.max(input, ...steps.map(step => step.input)),
    output: Math.max(output, ...steps.map(step => step.output)),
  }
}

/** Without the rounding errors of a sum, or $0.31 would not fit into $0.31. */
export function getHighestCost(
  rates: HighestRates,
  inputTokens: number,
  outputTokens: number = FREE_OUTPUT_TOKENS,
): number {
  const cost = rates.input * inputTokens + rates.output * outputTokens

  return Number(cost.toFixed(10))
}

/**
 * What an ordinary message holds back while it runs. A limit below it would
 * refuse every message.
 */
export function getOrdinaryMessageHold(
  getRates: (inputTokens: number) => HighestRates | null,
): number | null {
  const rates = getRates(ORDINARY_INPUT_TOKENS)

  return rates && getHighestCost(rates, ORDINARY_INPUT_TOKENS)
}

/** `$0.05`, `$12.50` and `$0.004`: a small amount is never `$0.00`. */
export function formatOfferAmount(amount: number): string {
  return amount.toLocaleString('en-US', {
    style: 'currency',
    currency: 'USD',
    maximumFractionDigits: amount > 0 && amount < 0.1 ? 4 : 2,
  })
}
