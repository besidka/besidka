import type { RequestEvent } from 'nuxt/server'
import type { OrganizationConnectorAction } from '#shared/utils/organization-connectors'
import type { OrganizationConnectorRow } from '~~/server/utils/organizations/connector-store'
import type { OrganizationPolicyChange } from '~~/server/utils/organizations/policy-store'
import type { ConnectorRequestRow } from '~~/server/utils/organizations/requested-connectors'
import type { ZodType } from 'zod'
import { createError } from 'evlog'
import { readValidatedBody } from 'nuxt/server'
import {
  MAX_ORGANIZATION_CONNECTORS,
} from '#shared/utils/organization-connectors'
import { useRequestLogger } from '~~/server/utils/logging/request-logger'
import {
  addOrganizationConnector,
  findOrganizationConnector,
} from '~~/server/utils/organizations/connector-store'
import { readIdParam } from '~~/server/utils/organizations/join-request'
import {
  openOrganizationPolicy,
  openOrganizationPolicyChange,
} from '~~/server/utils/organizations/policy-request'
import {
  findOpenConnectorRequest,
} from '~~/server/utils/organizations/requested-connectors'
import {
  pushConnectorAnswer,
} from '~~/server/utils/organizations/requested-connectors-notify'
import { reportAdminChange } from '~~/server/utils/organizations/telemetry/record'

/** The connector in the path, or 404 when another organization has it. */
async function requireListedConnector(
  event: RequestEvent,
  organizationId: number,
): Promise<OrganizationConnectorRow> {
  const connectorId = readIdParam(event)
  const connector = connectorId === null
    ? null
    : await findOrganizationConnector(useDb(), organizationId, connectorId)

  if (!connector) {
    throw createError({
      message: 'This connector is not on the list any more',
      status: 404,
    })
  }

  return connector
}

export async function openOrganizationConnector(event: RequestEvent) {
  const { organization, userId } = await openOrganizationPolicy(event)

  return {
    connector: await requireListedConnector(event, organization.id),
    userId,
  }
}

/** Like the keys, every change asks for a fresh authenticator code. */
export async function openOrganizationConnectorChange(
  event: RequestEvent,
): Promise<{
  change: OrganizationPolicyChange
  connector: OrganizationConnectorRow
}> {
  const change = await openOrganizationPolicyChange(event)

  return {
    change,
    connector: await requireListedConnector(event, change.organizationId),
  }
}

export function createConnectorRequestGoneError() {
  return createError({
    message: 'This request is not open any more',
    status: 404,
    why: 'The member took it back, or somebody else answered it.',
  })
}

/** The open request in the path, for an owner or admin with a fresh code. */
export async function openConnectorRequestAnswer(
  event: RequestEvent,
): Promise<{
  change: OrganizationPolicyChange
  request: ConnectorRequestRow
}> {
  const change = await openOrganizationPolicyChange(event)
  const requestId = readIdParam(event)
  const request = requestId === null
    ? null
    : await findOpenConnectorRequest(
      useDb(),
      change.organizationId,
      requestId,
    )

  if (!request) {
    throw createConnectorRequestGoneError()
  }

  return { change, request }
}

export async function readConnectorChangeBody<Body>(
  event: RequestEvent,
  schema: ZodType<Body>,
): Promise<Body> {
  const body = await readValidatedBody(event, (value) => {
    return schema.safeParse(value)
  })

  if (body.error) {
    throw createError({
      message: 'Invalid request body',
      status: 400,
      why: body.error.message,
    })
  }

  return body.data
}

/**
 * Ids, counts and the host. The address of a connector can hold a secret. Call
 * it after the change: the organization's own service gets it too.
 */
export function logOrganizationConnectorChange(
  event: RequestEvent,
  change: OrganizationPolicyChange,
  action: OrganizationConnectorAction,
  details: Record<string, string | number> = {},
): void {
  useRequestLogger(event).set({
    userId: change.actorUserId,
    attributes: {
      organization: {
        action,
        organizationId: change.organizationId,
        ...details,
      },
    },
  })
  reportAdminChange(event, change, action, details)
}

/** Puts an address on the list and tells the members who asked for it. */
export async function addConnectorToList(
  event: RequestEvent,
  change: OrganizationPolicyChange,
  target: { url: string, host: string, title: string, presetId: string | null },
): Promise<void> {
  const { state, approvedUserIds } = await addOrganizationConnector(
    useDb(),
    change,
    target,
  )

  pushConnectorAnswer(event, change.organizationId, approvedUserIds)

  if (state === 'blocked') {
    throw createError({
      message: `${target.host} is blocked`,
      status: 409,
      why: 'A blocked host wins over the list.',
      fix: 'Unblock it first.',
    })
  }

  if (state !== 'added') {
    throw createError({
      message: state === 'listed'
        ? 'This connector is on the list already'
        : `The list can have ${MAX_ORGANIZATION_CONNECTORS} connectors`,
      status: 409,
    })
  }

  logOrganizationConnectorChange(event, change, 'connector-added', {
    host: target.host,
    ...(target.presetId ? { presetId: target.presetId } : {}),
  })
}
