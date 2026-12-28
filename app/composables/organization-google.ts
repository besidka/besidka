import type { OrganizationGooglePayload } from '#shared/types/organization-google.d'

export type OrganizationGoogleEditor = ReturnType<typeof useOrganizationGoogle>

/**
 * The Google client of an organization, for the page of its owners and admins
 * (BES-828). A change asks for a fresh authenticator code when the server
 * wants one, and counts for the next call of a tool at once.
 */
export function useOrganizationGoogle(slug: string) {
  const path: `/api/v1/organizations/${string}`
    = `/api/v1/organizations/${slug}/google`
  const { isPending, run } = useOrganizationChange()
  const { data, status, refresh } = useLazyFetch<OrganizationGooglePayload>(
    () => path as `/api/${string}`,
    { key: `organization-google:${slug}` },
  )

  /** Resolves to true once the change is saved. */
  async function change(
    subpath: string,
    method: 'PUT' | 'DELETE',
    failureMessage: string,
    body?: Record<string, unknown>,
  ): Promise<boolean> {
    const isSaved = await run(() => {
      return changeOrganization(`${path}${subpath}`, method, body)
    }, failureMessage)

    await Promise.all([
      refresh(),
      ...isSaved
        ? [refreshNuxtData(getOrganizationConnectorHistoryKey(slug))]
        : [],
    ])

    return isSaved
  }

  return { data, status, refresh, isPending, change }
}
