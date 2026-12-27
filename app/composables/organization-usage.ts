import type { OrganizationUsagePayload } from '#shared/types/organization-usage.d'
import type { OwnMonthlyLimitInput } from '~/utils/organization-usage'

export type OrganizationUsageEditor = ReturnType<typeof useOrganizationUsage>

/** Every change of a limit adds a line to the history. */
export function getOrganizationLimitHistoryKey(slug: string): string {
  return `organization-limit-history:${slug}`
}

/**
 * What the keys of an organization cost in one month, for the page of its
 * owners and admins (BES-765). The month and the person are part of the
 * address, so "Back" and a copied link keep them.
 */
export function useOrganizationUsage(slug: string) {
  const path: `/api/${string}` = `/api/v1/organizations/${slug}/usage`
  const route = useRoute()
  const { isPending, run } = useOrganizationChange()

  function readQuery(name: 'month' | 'member') {
    const value = route.query[name]

    return typeof value === 'string' && value ? value : undefined
  }

  const query = computed(() => {
    return { month: readQuery('month'), member: readQuery('member') }
  })
  const { data: usage, status, refresh } = useLazyFetch<
    OrganizationUsagePayload
  >(() => path, { key: `organization-usage:${slug}`, query })

  async function select(
    change: Partial<Record<'month' | 'member', string | undefined>>,
  ): Promise<void> {
    await navigateTo(
      { query: { ...query.value, ...change } },
      { replace: true },
    )
  }

  async function saveLimit(
    target: string,
    limit: OwnMonthlyLimitInput,
  ): Promise<boolean> {
    const isSaved = await run(() => {
      return withAdminStepUp(() => {
        return $fetch(`${path}/${target}`, { method: 'PUT', body: { limit } })
      })
    }, 'The limit was not saved')

    await Promise.all([
      refresh(),
      ...isSaved ? [refreshNuxtData(getOrganizationLimitHistoryKey(slug))] : [],
    ])

    return isSaved
  }

  return {
    usage,
    status,
    refresh,
    isPending,
    select,
    /** Resolves to true once the limit of everybody is saved. */
    saveDefaultLimit: (limit: number | null) => saveLimit('limit', limit),
    saveMemberLimit: (userId: string, limit: OwnMonthlyLimitInput) => {
      return saveLimit(`members/${userId}`, limit)
    },
  }
}
