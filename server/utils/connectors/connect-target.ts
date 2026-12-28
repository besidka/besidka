import { createError } from 'evlog'
import type { RequestEvent } from 'nuxt/server'
import { z } from 'zod'
import {
  CONNECTOR_CONSENT_VERSION,
  CONNECTOR_ISSUER_HOST_MAX_LENGTH,
  CONNECTOR_TITLE_MAX_LENGTH,
  CONNECTOR_TOOL_MODES,
  CONNECTOR_URL_MAX_LENGTH,
} from '#shared/utils/connectors-policy'
import {
  findActiveRegistryEntry,
  resolveConnectorTarget,
} from '~~/server/utils/connectors/add'
import type {
  ResolvedConnectorTarget,
} from '~~/server/utils/connectors/add'
import { createConnectorError } from '~~/server/utils/connectors/errors'
import { assertConnectorCapacity } from '~~/server/utils/connectors/store'
import { requireFeature } from '~~/server/utils/features/guards'
import {
  resolveOrganizationTarget,
} from '~~/server/utils/organizations/connections'
import { resolveRequestSpace } from '~~/server/utils/spaces/request'

type DbClient = ReturnType<typeof useDb>

const REGISTRY_ENTRY_ID_MAX_LENGTH = 300
const HOST_PATTERN = /^[a-z0-9.-]+(?::\d{1,5})?$/

export const connectorTargetShape = {
  url: z.string().min(1).max(CONNECTOR_URL_MAX_LENGTH).optional(),
  title: z.string().max(CONNECTOR_TITLE_MAX_LENGTH).optional(),
  presetId: z.string().min(1).max(32).optional(),
  registryId: z.string().min(1).max(REGISTRY_ENTRY_ID_MAX_LENGTH).optional(),
}

export const connectorTargetSchema = z.object(connectorTargetShape)

/** Also a connector on the list of the organization of the request. */
export const connectTargetShape = {
  ...connectorTargetShape,
  organizationConnectorId: z.string().regex(/^[1-9]\d{0,14}$/).optional(),
}

export const connectTargetSchema = z.object(connectTargetShape)

export const connectorConsentSchema = z.object({
  accepted: z.literal(true),
  version: z.string().min(1).max(32),
  issuerHost: z.string().max(CONNECTOR_ISSUER_HOST_MAX_LENGTH)
    .regex(HOST_PATTERN)
    .nullable(),
})

export const connectorToolModeSchema = z.enum(CONNECTOR_TOOL_MODES)

export type ConnectorTargetBody = z.infer<typeof connectorTargetSchema>
export type ConnectTargetBody = z.infer<typeof connectTargetSchema>
export type ConnectorConsentBody = z.infer<typeof connectorConsentSchema>

/**
 * Reads the address of the connector the user is about to connect: a preset
 * id, a directory entry id (looked up in the local MCP Registry copy, which
 * needs `connectors.registry`) or a typed address. Pure apart from that one
 * lookup: nothing is stored and no request goes to the server.
 */
export async function resolveConnectTarget(
  event: RequestEvent,
  db: DbClient,
  body: ConnectorTargetBody,
): Promise<ResolvedConnectorTarget> {
  if (!body.registryId || body.presetId) {
    return resolveConnectorTarget({
      url: body.url,
      title: body.title,
      presetId: body.presetId,
      source: { via: 'app' },
    })
  }

  await requireFeature(event, 'connectors.registry', null)

  const entry = await findActiveRegistryEntry(db, body.registryId)

  if (!entry) {
    throw createError({
      message: 'Unknown directory entry',
      status: 400,
      why: 'No active entry of the MCP Registry copy has this id',
      fix: 'Search the directory again',
    })
  }

  return resolveConnectorTarget({
    url: body.url,
    title: body.title,
    source: { via: 'registry', entry },
  })
}

/**
 * The target of a new connection of this person: their own choice, or a
 * connector on the list of the organization that the request names. The
 * check that a new connection fits runs here too, before any request goes
 * out: the cap for a personal one, the rules of the list for the other.
 */
export async function resolveNewConnection(
  event: RequestEvent,
  db: DbClient,
  userId: number,
  body: ConnectTargetBody,
): Promise<ResolvedConnectorTarget> {
  const { organizationConnectorId, ...target } = body

  if (organizationConnectorId === undefined) {
    const resolved = await resolveConnectTarget(event, db, target)

    await assertConnectorCapacity(db, userId)

    return resolved
  }

  const organizationId = await resolveRequestSpace(event, userId)

  if (organizationId === null) {
    throw createConnectorError('CONNECTOR_ORGANIZATION_REFUSED')
  }

  return await resolveOrganizationTarget(db, userId, {
    organizationId,
    organizationConnectorId: Number(organizationConnectorId),
  })
}

export function assertCurrentConsentVersion(
  consent: ConnectorConsentBody,
): void {
  if (consent.version !== CONNECTOR_CONSENT_VERSION) {
    throw createConnectorError('CONNECTOR_CONSENT_OUTDATED')
  }
}
