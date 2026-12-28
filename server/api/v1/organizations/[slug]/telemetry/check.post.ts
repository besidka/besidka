import type {
  OrganizationTelemetryCheckResult,
} from '#shared/types/organization-telemetry.d'
import { createError } from 'evlog'
import { defineEventHandler } from 'nuxt/server'
import { useRequestLogger } from '~~/server/utils/logging/request-logger'
import { openTelemetryCheck } from '~~/server/utils/organizations/telemetry/request'
import {
  checkOrganizationTelemetry,
} from '~~/server/utils/organizations/telemetry/send'

/** Sends one test record to the saved address. A failure is an answer. */
export default defineEventHandler(
  async (event): Promise<OrganizationTelemetryCheckResult> => {
    const { organization } = await openTelemetryCheck(event)
    const result = await checkOrganizationTelemetry(useDb(), organization)

    if (!result) {
      throw createError({
        message: 'No address is saved',
        status: 404,
        fix: 'Load the page again.',
      })
    }

    useRequestLogger(event).set({
      attributes: {
        organizationTelemetry: {
          check: result.error ?? 'ok',
          organizationId: organization.id,
        },
      },
    })

    return result
  },
)
