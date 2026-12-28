import type { RequestEvent } from 'nuxt/server'
import type { OrganizationConnectorAction } from '#shared/utils/organization-connectors'
import type { OrganizationConnectorRow } from '~~/server/utils/organizations/connector-store'
import type { OrganizationPolicyChange } from '~~/server/utils/organizations/policy-store'
import type { ZodType } from 'zod'
import { createError } from 'evlog'
import { readValidatedBody } from 'nuxt/server'
import { useRequestLogger } from '~~/server/utils/logging/request-logger'
import {
  findOrganizationConnector,
} from '~~/server/utils/organizations/connector-store'
import { readIdParam } from '~~/server/utils/organizations/join-request'
import {
  openOrganizationPolicy,
  openOrganizationPolicyChange,
} from '~~/server/utils/organizations/policy-request'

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

/** Ids and counts only. The address of a connector can hold a secret. */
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
}
