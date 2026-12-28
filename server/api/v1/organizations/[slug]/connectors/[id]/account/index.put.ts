import { createError } from 'evlog'
import { defineEventHandler } from 'nuxt/server'
import { z } from 'zod'
import {
  ORGANIZATION_CONNECTOR_KEY_MIN_LENGTH,
} from '#shared/utils/organization-connectors'
import { readConnectorBody } from '~~/server/utils/connectors/body'
import {
  assertCurrentConsentVersion,
  connectorConsentSchema,
} from '~~/server/utils/connectors/connect-target'
import { listHeaderSecrets } from '~~/server/utils/connectors/credentials'
import { createConnectorError } from '~~/server/utils/connectors/errors'
import {
  connectorHeaderAuthSchema,
  readConnectorHeaderCredential,
} from '~~/server/utils/connectors/header-auth'
import { requireFeature } from '~~/server/utils/features/guards'
import { useRequestLogger } from '~~/server/utils/logging/request-logger'
import {
  endOrganizationConnections,
} from '~~/server/utils/organizations/connections'
import {
  saveConnectorAccount,
} from '~~/server/utils/organizations/connector-account'
import {
  logOrganizationConnectorChange,
  openOrganizationConnectorChange,
} from '~~/server/utils/organizations/connector-request'
import {
  canShareAccount,
} from '~~/server/utils/organizations/connector-store'
import {
  listAccountTools,
} from '~~/server/utils/organizations/connector-tools'

const bodySchema = z.strictObject({
  auth: connectorHeaderAuthSchema,
  consent: connectorConsentSchema,
})

/**
 * Saves the one key that everybody uses for this connector (BES-822), or puts
 * a new one in its place, after the service listed its tools with it. The
 * sign-ins of the members end. No answer and no log line ever has the key.
 */
export default defineEventHandler(async (event) => {
  const { change, connector } = await openOrganizationConnectorChange(event)
  const logger = useRequestLogger(event)
  const { auth, consent } = await readConnectorBody(event, bodySchema)

  await requireFeature(event, 'connectors', null)
  assertCurrentConsentVersion(consent)

  if (!canShareAccount(connector)) {
    throw createError({
      message: `Each person signs in to ${connector.title} themselves`,
      status: 409,
      why: 'This service has no key for everybody, or it holds the mail, '
        + 'files or messages of a person.',
    })
  }

  const credential = readConnectorHeaderCredential({ auth })

  if (!credential) {
    throw createConnectorError('CONNECTOR_HEADER_INVALID')
  }

  if (listHeaderSecrets(credential.value).some((secret) => {
    return secret.length < ORGANIZATION_CONNECTOR_KEY_MIN_LENGTH
  })) {
    throw createError({
      message: 'This key is too short',
      status: 400,
      why: 'Besidka takes the key out of the answers of the service, and '
        + 'cannot do it for a short one.',
      fix: `Use a key of at least ${ORGANIZATION_CONNECTOR_KEY_MIN_LENGTH} `
        + 'characters.',
    })
  }

  const db = useDb()
  const definitions = await listAccountTools(
    db,
    connector,
    credential,
    logger,
  )
  const isSaved = await saveConnectorAccount(db, change, connector, {
    credential,
    consentVersion: consent.version,
    definitions,
  })

  if (!isSaved) {
    throw createError({
      message: `${connector.title} is blocked or not on the list any more`,
      status: 409,
      fix: 'Reload the page. The key was not saved.',
    })
  }

  await endOrganizationConnections(db, {
    organizationId: change.organizationId,
    isStrandedOnly: true,
  }, logger)
  logOrganizationConnectorChange(event, change, 'account-saved', {
    connectorId: connector.id,
    host: connector.host,
  })
  logger.set({
    attributes: {
      legalConsent: {
        action: 'connector-granted',
        organizationConnectorId: connector.id,
        host: connector.host,
        issuerHost: '',
        version: consent.version,
      },
    },
  })

  return { success: true }
})
