/** A member's requests cost the organization as much as it allows. */
export const ORGANIZATION_LIMIT_REACHED_CODE = 'organization-limit-reached'

export const ORGANIZATION_LIMIT_MIN = 0.01
export const ORGANIZATION_LIMIT_MAX = 100_000

/** `$20` or `$12.50`. */
export function formatLimitAmount(amount: number): string {
  return amount.toLocaleString('en-US', {
    style: 'currency',
    currency: 'USD',
    minimumFractionDigits: Number.isInteger(amount) ? 0 : 2,
  })
}

/** A cost in USD. A small one is never shown as nothing. */
export function formatUsageCost(cost: number): string {
  if (cost > 0 && cost < 0.01) {
    return '< $0.01'
  }

  return cost.toLocaleString('en-US', { style: 'currency', currency: 'USD' })
}

export function buildOrganizationUsagePath(slug: string): string {
  return `/organizations/${slug}/usage`
}
