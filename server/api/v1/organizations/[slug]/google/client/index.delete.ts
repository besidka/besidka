import { defineEventHandler } from 'nuxt/server'
import {
  endOrganizationGoogleConnections,
} from '~~/server/utils/google/organization-connections'
import { useRequestLogger } from '~~/server/utils/logging/request-logger'
import {
  logOrganizationConnectorChange,
} from '~~/server/utils/organizations/connector-request'
import {
  deleteOrganizationGoogleClient,
} from '~~/server/utils/organizations/google-client'
import {
  openOrganizationPolicyChange,
} from '~~/server/utils/organizations/policy-request'

/** Deletes the client with its rules, and ends what members made with it. */
export default defineEventHandler(async (event) => {
  const change = await openOrganizationPolicyChange(event)
  const db = useDb()

  await deleteOrganizationGoogleClient(db, change)
  await endOrganizationGoogleConnections(db, {
    organizationId: change.organizationId,
    isStrandedOnly: true,
  }, useRequestLogger(event))
  logOrganizationConnectorChange(event, change, 'app-deleted', {
    subject: 'google',
    feature: 'google',
  })

  return { success: true }
})
