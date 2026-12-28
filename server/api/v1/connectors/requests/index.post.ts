import type { RequestEvent } from 'nuxt/server'
import type { OrganizationConnectorRules } from '~~/server/utils/organizations/connector-rules'
import type { RequestedAddress } from '~~/server/utils/organizations/requested-connectors'
import { createError } from 'evlog'
import { eq } from 'drizzle-orm'
import { defineEventHandler } from 'nuxt/server'
import { z } from 'zod'
import { sanitizeConnectorText } from '#shared/utils/connectors-text'
import {
  CONNECTOR_REQUEST_REASON_MAX_LENGTH,
  MAX_OPEN_CONNECTOR_REQUESTS,
  canAskForConnector,
  getConnectorRefusalText,
} from '#shared/utils/organization-connectors'
import * as schema from '~~/server/db/schema'
import { findDirectoryAddress } from '~~/server/utils/connectors/add'
import { readConnectorBody } from '~~/server/utils/connectors/body'
import {
  connectorTargetShape,
  resolveConnectTarget,
} from '~~/server/utils/connectors/connect-target'
import { createConnectorError } from '~~/server/utils/connectors/errors'
import { requireConnectorAccess } from '~~/server/utils/connectors/route'
import { readConnectorAddress } from '~~/server/utils/connectors/store'
import { enforceKeysRateLimit } from '~~/server/utils/keys-rate-limit'
import { requireLegalConsent } from '~~/server/utils/legal/consent'
import { useRequestLogger } from '~~/server/utils/logging/request-logger'
import {
  hashConnectorAddress,
  readAddressHost,
} from '~~/server/utils/organizations/connector-address'
import {
  judgeConnector,
  loadOrganizationConnectorRules,
} from '~~/server/utils/organizations/connector-rules'
import {
  askForConnector,
} from '~~/server/utils/organizations/requested-connectors'
import {
  pushConnectorRequest,
  sendConnectorRequestEmails,
} from '~~/server/utils/organizations/requested-connectors-notify'
import { resolveRequestPublicOrigin } from '~~/server/utils/request-public-origin'
import { resolveRequestSpace } from '~~/server/utils/spaces/request'

/** Each request notifies the owners and admins, so an hour has a limit too. */
const ASK_RATE_LIMIT = { window: 3600, max: 20 }

const bodySchema = z.object({
  ...connectorTargetShape,
  connectorId: z.string().regex(/^[A-Za-z0-9]{1,64}$/).optional(),
  reason: z.string().max(CONNECTOR_REQUEST_REASON_MAX_LENGTH)
    .transform((reason) => {
      return sanitizeConnectorText(reason, CONNECTOR_REQUEST_REASON_MAX_LENGTH)
    })
    .refine(reason => reason.length > 0),
})

/**
 * The address of a connection of one's own, or what the person picked. An
 * approval gives it to the whole organization, so owners and admins read all
 * of it first. For that reason an address outside the directory has no query,
 * and one of a personal connection has to be typed: the person does not see
 * what is saved in it.
 */
async function resolveRequestedAddress(
  event: RequestEvent,
  userId: number,
  { connectorId, ...target }: Omit<z.infer<typeof bodySchema>, 'reason'>,
): Promise<RequestedAddress> {
  const db = useDb()

  if (connectorId) {
    const own = await readConnectorAddress(db, userId, connectorId, null)

    if (!own) {
      throw createConnectorError('CONNECTOR_NOT_FOUND')
    }

    const known = await findDirectoryAddress(db, own.url)

    if (!known) {
      throw createConnectorError('CONNECTOR_REQUEST_ADDRESS_NEEDED')
    }

    return { ...known, isFromDirectory: true }
  }

  const { url, title } = await resolveConnectTarget(event, db, target)
  const known = await findDirectoryAddress(db, url)

  if (known) {
    return { ...known, isFromDirectory: true }
  }

  if (new URL(url).search) {
    throw createConnectorError('CONNECTOR_REQUEST_ADDRESS_QUERY')
  }

  return { url, title, presetId: null, isFromDirectory: false }
}

async function assertCanAsk(
  rules: OrganizationConnectorRules,
  organizationId: number,
  url: string,
): Promise<void> {
  const { refusal } = judgeConnector(rules, {
    host: readAddressHost(url),
    addressHash: await hashConnectorAddress(organizationId, url),
    organizationConnectorId: null,
    isShared: false,
    appRevision: null,
  })

  if (rules.isManager && refusal !== 'closed') {
    throw createError({
      message: 'You can add connectors to the list yourself',
      status: 409,
      fix: 'Open the Connectors page of the organization.',
    })
  }

  if (canAskForConnector(refusal)) {
    return
  }

  throw createError({
    message: refusal === null
      ? `You can use this connector in ${rules.organizationName} already`
      : getConnectorRefusalText(refusal, rules.organizationName),
    status: 409,
  })
}

/**
 * Asks the owners and admins of the open space to put a connector on their
 * list, with a reason. No request goes to the server of the connector.
 */
export default defineEventHandler(async (event) => {
  const userId = await requireConnectorAccess(event)
  const body = await readConnectorBody(event, bodySchema)
  const db = useDb()

  await requireLegalConsent(userId, db)

  const organizationId = await resolveRequestSpace(event, userId)

  if (organizationId === null) {
    throw createError({
      message: 'Your personal space needs no request',
      status: 400,
      fix: 'Add the connector yourself.',
    })
  }

  const { reason, ...target } = body
  const address = await resolveRequestedAddress(event, userId, target)
  const rules = await loadOrganizationConnectorRules(db, {
    organizationId,
    userId,
    addressHashes: [],
  })

  await assertCanAsk(rules, organizationId, address.url)
  await enforceKeysRateLimit(
    event,
    String(userId),
    'connector-request-rate-limit',
    ASK_RATE_LIMIT,
  )

  const result = await askForConnector(
    db,
    { organizationId, userId },
    address,
    reason,
  )

  if (result === 'full') {
    throw createError({
      message: `You can have ${MAX_OPEN_CONNECTOR_REQUESTS} open requests`,
      status: 409,
      fix: 'Wait for an answer, or take a request back.',
    })
  }

  if (result !== 'asked') {
    throw createError({
      message: result === 'open'
        ? 'You asked for this connector already'
        : 'This connector cannot be requested now',
      status: 409,
      fix: 'Load the page again.',
    })
  }

  useRequestLogger(event).set({
    attributes: {
      organization: { action: 'connector-request', organizationId },
    },
  })

  const [organization] = await db
    .select({
      id: schema.organizations.id,
      slug: schema.organizations.slug,
    })
    .from(schema.organizations)
    .where(eq(schema.organizations.id, organizationId))

  if (organization) {
    pushConnectorRequest(event, organization)
    await sendConnectorRequestEmails(db, {
      organizationId,
      origin: resolveRequestPublicOrigin(event),
      now: new Date(),
    })
  }

  return { success: true }
})
