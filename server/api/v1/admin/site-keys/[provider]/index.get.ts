import type { CloudflareGatewayCredentials } from '~~/server/utils/gateways/cloudflare'
import { defineEventHandler } from 'nuxt/server'
import { assertSiteKeyProvider } from '~~/server/utils/admin/site-keys'
import { requireAdmin } from '~~/server/utils/features/guards'
import { parseCloudflareCredentials } from '~~/server/utils/gateways/cloudflare'
import { readSiteKeyForAdmin } from '~~/server/utils/keys/resolver'

/** A key that cannot be read any more counts as no key. */
async function readCredentials(): Promise<
  CloudflareGatewayCredentials | undefined
> {
  try {
    const value = await readSiteKeyForAdmin({ provider: 'cloudflare-gateway' })

    return value === null ? undefined : parseCloudflareCredentials(value)
  } catch {
    return undefined
  }
}

/**
 * The account and the gateway of the saved Cloudflare key, so an admin can
 * change one of them. Never the token. No other key has details.
 */
export default defineEventHandler(async (event) => {
  await requireAdmin(event)

  event.res.headers.set('Cache-Control', 'private, no-store')
  assertSiteKeyProvider(event, 'cloudflare-gateway')

  const credentials = await readCredentials()

  return {
    accountId: credentials?.accountId ?? '',
    gatewayId: credentials?.gatewayId ?? '',
    hasKey: credentials !== undefined,
  }
})
