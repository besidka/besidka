import type {
  OrganizationConnectorItem,
  OrganizationConnectorsPayload,
} from '#shared/types/organization-connectors.d'

export type OrganizationConnectorsEditor = ReturnType<
  typeof useOrganizationConnectors
>

/** Every change of the connectors adds a line to the history. */
export function getOrganizationConnectorHistoryKey(slug: string): string {
  return `organization-connector-history:${slug}`
}

/**
 * The connectors that an organization allows, for the page of its owners and
 * admins (BES-817). A change asks for a fresh authenticator code when the
 * server wants one, and counts for the next call of a tool at once.
 */
export function useOrganizationConnectors(slug: string) {
  const path: `/api/v1/organizations/${string}`
    = `/api/v1/organizations/${slug}/connectors`
  const { isPending, run } = useOrganizationChange()
  const { data, status, refresh } = useLazyFetch<
    OrganizationConnectorsPayload
  >(() => path as `/api/${string}`, { key: `organization-connectors:${slug}` })

  /** Resolves to true once the change is saved. */
  async function change(
    subpath: string,
    method: 'POST' | 'PUT' | 'DELETE',
    failureMessage: string,
    body?: Record<string, unknown>,
  ): Promise<boolean> {
    const isSaved = await run(() => {
      return changeOrganization(`${path}${subpath}`, method, body)
    }, failureMessage)

    await Promise.all([
      refresh(),
      ...isSaved
        ? [
          refreshNuxtData(getOrganizationConnectorHistoryKey(slug)),
          refreshNuxtData(CONNECTORS_LIBRARY_KEY),
        ]
        : [],
    ])

    return isSaved
  }

  /** The new connector on the list, or null when it was not added. */
  async function add(
    subpath: string,
    body: Record<string, unknown>,
  ): Promise<OrganizationConnectorItem | null> {
    const knownIds = new Set(data.value?.connectors.map(({ id }) => id))
    const isAdded = await change(
      subpath,
      'POST',
      'The connector was not added',
      body,
    )
    const added = isAdded
      ? data.value?.connectors.find(({ id }) => !knownIds.has(id)) ?? null
      : null

    if (added) {
      useSuccessMessage(
        `${added.title} is on the list`,
        'Review its tools, they are off until then.',
      )
    }

    return added
  }

  return { path, data, status, refresh, isPending, change, add }
}
