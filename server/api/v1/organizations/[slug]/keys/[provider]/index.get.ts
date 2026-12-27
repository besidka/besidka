import { defineEventHandler } from 'nuxt/server'
import { getCloudflareGatewayCredentials } from '~~/server/utils/gateways/cloudflare'
import { organizationKeyScope } from '~~/server/utils/keys/resolver'
import {
  assertOrganizationKeyProvider,
  openOrganizationKeys,
} from '~~/server/utils/organizations/keys'

/**
 * The account and the gateway of the saved Cloudflare key, so an owner or
 * admin can change one of them. Never the token. No other key has details.
 */
export default defineEventHandler(async (event) => {
  const { organization, userId } = await openOrganizationKeys(event)

  assertOrganizationKeyProvider(event, 'cloudflare-gateway')

  const credentials = await getCloudflareGatewayCredentials(
    organizationKeyScope(userId, organization.id),
  )

  return {
    accountId: credentials?.accountId ?? '',
    gatewayId: credentials?.gatewayId ?? '',
    hasKey: credentials !== undefined,
  }
})
