import { CONNECTOR_CALL_LOG_MAX } from '#shared/utils/connectors-errors'
import { deleteCatalogSnapshot } from '~~/server/utils/connectors/tool-cache'
import {
  CONNECTOR_REVOKE_DEADLINE_MS,
} from '#shared/utils/connectors-policy'
import { deleteConnectorIconCache } from '~~/server/utils/connectors/icon'
import { revokeCredentialsBatch } from '~~/server/utils/connectors/revoke'
import {
  deleteConnector,
  getConnector,
  isConnectorIdDecodable,
  readConnectorCredentials,
} from '~~/server/utils/connectors/store'
import type { ConnectorCredentials } from '~~/server/utils/connectors/store'
import type { LoggerLike } from '~~/server/utils/files/logger'

type DbClient = ReturnType<typeof useDb>

export interface DeleteConnectorsResult {
  deleted: string[]
  notFound: string[]
}

/**
 * Deletes connectors for the app route and for the MCP tool alike. The
 * owned connectors and their credentials are read first; their tokens are
 * then revoked best effort, at most four connectors at a time under a 10 s
 * deadline, and the rows, credentials and settings are removed one by one;
 * audit rows stay. Deleting withdraws the consent, which is logged with the
 * hosts. An id that is not the user's, or not of the given space, is reported
 * as not found, never why. So is a connection that uses the account of an
 * organization, because it would come back at once: the person turns it off.
 */
export async function deleteConnectorsWithRevocation(
  db: DbClient,
  userId: number,
  connectorIds: readonly string[],
  logger: LoggerLike,
  spaceId?: number | null,
): Promise<DeleteConnectorsResult> {
  const kv = useKV()
  const deleted: string[] = []
  const notFound: string[] = []
  const withdrawnHosts: string[] = []
  const owned: Array<{
    id: string
    host: string
    consented: boolean
    directoryId: string
    authType: string
  }> = []
  const lifecycle: Array<{
    action: 'delete'
    directoryId: string
    authType: string
  }> = []
  const credentials: ConnectorCredentials[] = []

  for (const connectorId of new Set(connectorIds)) {
    if (!isConnectorIdDecodable(connectorId)) {
      notFound.push(connectorId)

      continue
    }

    const connector = await getConnector(
      db,
      userId,
      connectorId,
      spaceId,
    )

    if (!connector || connector.authType === 'shared') {
      notFound.push(connectorId)

      continue
    }

    owned.push({
      id: connectorId,
      host: new URL(connector.origin).host,
      consented: connector.consentedAt !== null,
      directoryId: connector.presetId ?? 'custom',
      authType: connector.authType ?? 'none',
    })

    const stored = await readConnectorCredentials(db, userId, connectorId)

    if (stored) {
      credentials.push(stored)
    }
  }

  const revocationDeadline = new AbortController()
  const timer = setTimeout(() => {
    revocationDeadline.abort()
  }, CONNECTOR_REVOKE_DEADLINE_MS)

  try {
    await revokeCredentialsBatch(db, credentials, {
      signal: revocationDeadline.signal,
    })
  } finally {
    clearTimeout(timer)
  }

  for (const connector of owned) {
    const result = await deleteConnector(db, userId, connector.id)

    if (!result.connectorDeleted) {
      notFound.push(connector.id)

      continue
    }

    deleted.push(connector.id)
    lifecycle.push({
      action: 'delete',
      directoryId: connector.directoryId,
      authType: connector.authType,
    })
    await deleteConnectorIconCache(kv, connector.id)
    await deleteCatalogSnapshot(kv, connector.id)

    if (connector.consented) {
      withdrawnHosts.push(connector.host)
    }
  }

  if (withdrawnHosts.length > 0) {
    logger.set({
      attributes: {
        legalConsent: {
          action: 'connector-withdrawn',
          reason: 'deleted',
          hosts: withdrawnHosts,
        },
      },
    })
  }

  logger.set({
    attributes: {
      connectors: {
        step: 'delete',
        ids: deleted,
        deleted: deleted.length,
        lifecycle: lifecycle.slice(0, CONNECTOR_CALL_LOG_MAX),
      },
    },
  })

  return { deleted, notFound }
}
