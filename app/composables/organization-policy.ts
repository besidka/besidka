import type { OrganizationPolicyPayload } from '#shared/types/organization-policy.d'

export type OrganizationPolicyEditor = ReturnType<
  typeof useOrganizationPolicy
>

/** Every change of the features and models adds a line to the history. */
export function getOrganizationPolicyHistoryKey(slug: string): string {
  return `organization-policy-history:${slug}`
}

/**
 * What an organization allows its members, for the page of its owners and
 * admins (BES-763). A change asks for a fresh authenticator code when the
 * server wants one, and then shows up in the app of this person at once.
 */
export function useOrganizationPolicy(slug: string) {
  const path: `/api/${string}` = `/api/v1/organizations/${slug}/policy`
  const { refreshFeatures } = useFeatures()
  const { isPending, run } = useOrganizationChange()
  const { data: policy, status, refresh } = useLazyFetch<
    OrganizationPolicyPayload
  >(() => path, { key: `organization-policy:${slug}` })

  /** Resolves to true once the change is saved. */
  async function save(
    part: 'features' | 'models' | 'providers',
    body: Record<string, unknown>,
  ): Promise<boolean> {
    const isSaved = await run(() => {
      return withAdminStepUp(() => {
        return $fetch(`${path}/${part}`, { method: 'PUT', body })
      })
    }, 'The change was not saved')

    await Promise.all([
      refresh(),
      ...isSaved
        ? [
          refreshFeatures(),
          refreshSpaceKeys(),
          refreshNuxtData(getOrganizationPolicyHistoryKey(slug)),
        ]
        : [],
    ])

    return isSaved
  }

  return { policy, status, refresh, isPending, save }
}
