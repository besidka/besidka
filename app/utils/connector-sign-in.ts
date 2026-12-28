import type { ConnectorPageItem } from '#shared/types/connectors.d'
import type {
  OrganizationConnectorNotice,
  OrganizationListedConnector,
} from '#shared/types/organization-connectors.d'

const RETURN_KEY = 'connector-sign-in:return'
const RETURN_PATH_PATTERN
  = /^\/(?:chats\/(?:new|[0-9a-z]{26})|organizations\/[a-z0-9-]{1,64}\/connectors)$/i

/**
 * The connectors that an organization set up for this person and that wait
 * for a sign-in: a first one, or a new one because the old one ended. One that
 * uses the account of the organization never waits.
 */
export function getWaitingConnectors(
  notice: OrganizationConnectorNotice | null,
  connectors: readonly Pick<ConnectorPageItem, 'id' | 'status'>[],
): OrganizationListedConnector[] {
  return (notice?.listed ?? []).filter(({ connectionId, isShared }) => {
    const connection = connectors.find(({ id }) => id === connectionId)

    return !isShared
      && (!connection || connection.status === 'needs-auth')
  })
}

/**
 * The Connectors page with the sign-in to a connector of an organization
 * open. `returnTo` is where the person goes once it is done. `spaceId` is for
 * a page that is open in every space, such as the organization's own.
 */
export function buildConnectorSignInPath(
  organizationConnectorId: string,
  options: { returnTo?: string, spaceId?: string } = {},
): string {
  const query = new URLSearchParams({ 'sign-in': organizationConnectorId })

  if (options.returnTo) {
    query.set('return', options.returnTo)
  }

  if (options.spaceId) {
    query.set('space', options.spaceId)
  }

  return `/chats/connectors?${query}`
}

/** Only a chat or the connectors page of an organization, never elsewhere. */
export function readConnectorReturnPath(value: unknown): string | null {
  return typeof value === 'string' && RETURN_PATH_PATTERN.test(value)
    ? value
    : null
}

/**
 * Remembers where to go after the sign-in, because the page of the service
 * opens in between. It counts only for this connector.
 */
export function saveConnectorReturn(
  organizationConnectorId: string,
  path: string | null,
): void {
  try {
    if (path) {
      sessionStorage.setItem(
        RETURN_KEY,
        JSON.stringify([organizationConnectorId, path]),
      )
    } else {
      sessionStorage.removeItem(RETURN_KEY)
    }
  } catch {
    return
  }
}

export function takeConnectorReturn(
  organizationConnectorId: string | null,
): string | null {
  try {
    const [savedId, path] = JSON.parse(
      sessionStorage.getItem(RETURN_KEY) ?? '[]',
    ) as unknown[]

    sessionStorage.removeItem(RETURN_KEY)

    return organizationConnectorId !== null
      && savedId === organizationConnectorId
      ? readConnectorReturnPath(path)
      : null
  } catch {
    return null
  }
}
