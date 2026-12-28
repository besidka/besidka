import { defineEventHandler } from 'nuxt/server'
import {
  logOrganizationPolicyChange,
  openOrganizationPolicyChange,
} from '~~/server/utils/organizations/policy-request'
import {
  deleteOrganizationTelemetry,
} from '~~/server/utils/organizations/telemetry/store'

/** Nothing more goes out, also not what was still waiting. */
export default defineEventHandler(async (event) => {
  const change = await openOrganizationPolicyChange(event)

  await deleteOrganizationTelemetry(useDb(), change)
  logOrganizationPolicyChange(event, change, 'telemetry-deleted')

  return { success: true }
})
