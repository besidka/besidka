export function readMetadataRecord(
  value: unknown,
): Record<string, unknown> | undefined {
  return value && typeof value === 'object' && !Array.isArray(value)
    ? value as Record<string, unknown>
    : undefined
}

/**
 * OpenRouter reports its billed cost synchronously in `providerMetadata` at
 * generation end — no extra round-trip needed. Safe to call on any
 * `providerMetadata`, including a direct (non-gateway) provider's, since the
 * `openrouter` key is simply absent there. Accepts `unknown` because the
 * live stream path reads it off a UI `finish-step` chunk, whose
 * `providerMetadata` is untyped there — every access below is already
 * shape-checked, so the wider parameter costs nothing at runtime.
 */
export function readOpenRouterCost(
  providerMetadata: unknown,
): number | undefined {
  const openrouter = readMetadataRecord(
    readMetadataRecord(providerMetadata)?.openrouter,
  )
  const usage = readMetadataRecord(openrouter?.usage)
  const cost = usage?.cost

  return typeof cost === 'number' ? cost : undefined
}

/**
 * Vercel AI Gateway's own billed total for one step, reported synchronously
 * as a decimal STRING in `providerMetadata.gateway.cost` — unlike
 * OpenRouter's numeric `usage.cost`, hence the parse.
 *
 * `cost` is the field that matches `getGenerationInfo()`'s `totalCost`,
 * confirmed against the live API on a turn where the figures diverge: a
 * `perplexitySearch()` send reported `cost`/`marketCost`/`gatewayCost`
 * `0.00522065` and `inferenceCost` `0.00022065`, and the async
 * `getGenerationInfo().totalCost` came back `0.00522065`. So `cost` is the
 * charge including separately-billed gateway tools, and `inferenceCost` is
 * the token-only subset — reading the latter would silently under-report
 * every gateway-bundled search. `marketCost` and `gatewayCost` only agree
 * with `cost` while `surchargeCost` is zero, so neither is a safe stand-in.
 *
 * Returns `undefined` — never `0` — for a missing or unparseable value, so
 * an unreported cost omits `totalCost` instead of displaying a free
 * generation. Safe to call on any `providerMetadata` the same way as
 * `readOpenRouterCost`.
 */
export function readVercelGatewayCost(
  providerMetadata: unknown,
): number | undefined {
  const gateway = readMetadataRecord(
    readMetadataRecord(providerMetadata)?.gateway,
  )
  const cost = gateway?.cost

  if (typeof cost === 'number') {
    return Number.isFinite(cost) ? cost : undefined
  }

  if (typeof cost !== 'string' || cost.trim() === '') {
    return undefined
  }

  const parsed = Number(cost)

  return Number.isFinite(parsed) ? parsed : undefined
}
