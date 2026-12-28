import type { MaybeRefOrGetter } from 'vue'
import type { ConnectorDirectoryItem } from '#shared/types/connectors.d'
import type {
  DirectoryOrganizationState,
  MemberOrganizationConnectors,
} from '#shared/types/organization-connectors.d'
import { isConnectorSignInUnavailable } from '~~/config/connectors-catalog'
import { canAskForConnector } from '#shared/utils/organization-connectors'

/** What the member picked to ask for. Null target means "by its address". */
export interface ConnectorAsk {
  title: string
  host: string
  target: { presetId?: string, registryId?: string, connectorId?: string }
}

/**
 * Which connector the request dialog is open for. The directory, the panel of
 * an entry and the list of the page open it, and the page renders it.
 */
export function useConnectorAsk() {
  const isOpen = useState<boolean>('connectors:ask-open', () => false)
  const ask = useState<ConnectorAsk | null>('connectors:ask', () => null)

  function open(next: ConnectorAsk | null = null) {
    ask.value = next
    isOpen.value = true
  }

  function close() {
    isOpen.value = false
    ask.value = null
  }

  return { isOpen, ask, open, close }
}

export type DirectoryAction
  = | 'added'
    | 'blocked'
    | 'refused'
    | 'request'
    | 'requested'
    | 'sign-in'

/**
 * What the space of an organization changes on a card of the directory. Null
 * leaves the card as it is in the personal space.
 */
export function getDirectoryAction(
  state: DirectoryOrganizationState | null | undefined,
  organization: Pick<MemberOrganizationConnectors, 'canAsk' | 'listed'> | null,
): DirectoryAction | null {
  if (!state?.refusal || !organization || state.refusal === 'closed') {
    return null
  }

  if (state.refusal === 'blocked') {
    return 'blocked'
  }

  if (state.isRequested) {
    return 'requested'
  }

  if (canAskForConnector(state.refusal)) {
    return organization.canAsk ? 'request' : null
  }

  if (state.organizationConnectorId === null) {
    return 'refused'
  }

  const listed = organization.listed.find(({ id }) => {
    return id === state.organizationConnectorId
  })

  return listed?.isShared || listed?.connectionId ? 'added' : 'sign-in'
}

/** Nobody can sign in to such a server, so a request would not help. */
export function useDirectoryAction(
  item: MaybeRefOrGetter<ConnectorDirectoryItem | null>,
) {
  const { organization } = useConnectorsPage()

  return computed<DirectoryAction | null>(() => {
    const entry = toValue(item)
    const action = getDirectoryAction(entry?.organization, organization.value)

    return entry
      && action === 'request'
      && isConnectorSignInUnavailable(entry.host)
      ? null
      : action
  })
}

/** Changes when a request is sent, taken back or answered. */
export function getOpenRequestsKey(
  organization: Pick<MemberOrganizationConnectors, 'requests'> | null,
): string {
  return (organization?.requests ?? [])
    .map(({ id, status }) => `${id}:${status}`)
    .join()
}
