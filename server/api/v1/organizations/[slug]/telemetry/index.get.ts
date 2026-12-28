import type {
  OrganizationTelemetryPayload,
} from '#shared/types/organization-telemetry.d'
import { defineEventHandler } from 'nuxt/server'
import { openOrganizationPolicy } from '~~/server/utils/organizations/policy-request'
import {
  listOrganizationTelemetryEvents,
  readOrganizationTelemetry,
} from '~~/server/utils/organizations/telemetry/store'

/** Where the telemetry goes, how the last delivery went, and who changed it. */
export default defineEventHandler(
  async (event): Promise<OrganizationTelemetryPayload> => {
    const { organization } = await openOrganizationPolicy(event)
    const db = useDb()

    return {
      telemetry: await readOrganizationTelemetry(db, organization.id),
      events: await listOrganizationTelemetryEvents(db, organization.id),
    }
  },
)
