import { createError } from 'evlog'
import { defineEventHandler, readValidatedBody } from 'nuxt/server'
import { z } from 'zod'
import {
  TELEMETRY_DELIVERY_ERROR_TEXTS,
  TELEMETRY_ENDPOINT_MAX_LENGTH,
  TELEMETRY_HEADERS_MAX_LENGTH,
  normalizeTelemetryEndpoint,
  parseTelemetryHeaders,
} from '#shared/utils/organization-telemetry'
import {
  logOrganizationPolicyChange,
} from '~~/server/utils/organizations/policy-request'
import { openTelemetrySave } from '~~/server/utils/organizations/telemetry/request'
import {
  checkTelemetryTarget,
} from '~~/server/utils/organizations/telemetry/send'
import {
  readOrganizationTelemetry,
  readOrganizationTelemetryHost,
  saveOrganizationTelemetry,
} from '~~/server/utils/organizations/telemetry/store'

const bodySchema = z.strictObject({
  endpoint: z.string().max(TELEMETRY_ENDPOINT_MAX_LENGTH),
  headers: z.string().max(TELEMETRY_HEADERS_MAX_LENGTH),
})

/**
 * Saves where the telemetry goes, after one test record arrived there. The key
 * comes with every save, also with the same address.
 */
export default defineEventHandler(async (event) => {
  const { change, organization } = await openTelemetrySave(event)
  const body = await readValidatedBody(event, bodySchema.safeParse)

  if (body.error) {
    throw createError({
      message: 'Enter the address and the key of the service',
      status: 400,
    })
  }

  const endpoint = normalizeTelemetryEndpoint(body.data.endpoint)

  if (!endpoint) {
    throw createError({
      message: 'This is not an address for OpenTelemetry logs',
      status: 400,
      why: 'It starts with https:// and has no user name, question mark or '
        + 'path of another signal, such as /v1/traces.',
    })
  }

  const headers = parseTelemetryHeaders(body.data.headers)

  if (!headers) {
    throw createError({
      message: 'Enter the key as name=value',
      status: 400,
      why: 'Put a comma between two of them, for example '
        + 'Authorization=Bearer TOKEN,X-Axiom-Dataset=NAME.',
    })
  }

  const error = await checkTelemetryTarget({ endpoint, headers }, organization)

  if (error) {
    throw createError({
      message: 'Nothing is saved, because the check failed',
      status: 422,
      code: `telemetry-${error}`,
      why: TELEMETRY_DELIVERY_ERROR_TEXTS[error],
    })
  }

  const db = useDb()
  const isReplaced = await readOrganizationTelemetryHost(
    db,
    change.organizationId,
  ) !== null

  await saveOrganizationTelemetry(db, change, {
    endpoint,
    headersEncrypted: await useEncryptText(body.data.headers),
  })
  logOrganizationPolicyChange(
    event,
    change,
    isReplaced ? 'telemetry-replaced' : 'telemetry-saved',
    { host: new URL(endpoint).host },
  )

  return {
    telemetry: await readOrganizationTelemetry(db, change.organizationId),
  }
})
