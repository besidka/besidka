import type { RequestEvent } from 'nuxt/server'
import type { OrganizationSsoPayload } from '#shared/types/organization-sso.d'
import { buildCompanyCallbackPath } from '#shared/utils/organization-sso'
import {
  findOrganizationSsoProvider,
  listActiveDomainNames,
} from '~~/server/utils/organizations/sso-store'
import { resolveRequestPublicOrigin } from '~~/server/utils/request-public-origin'

export async function readOrganizationSso(
  event: RequestEvent,
  organizationId: number,
): Promise<OrganizationSsoPayload> {
  const db = useDb()
  const [provider, activeDomains] = await Promise.all([
    findOrganizationSsoProvider(db, organizationId),
    listActiveDomainNames(db, organizationId),
  ])
  const callbackPath = buildCompanyCallbackPath(organizationId)

  return {
    redirectUrl: `${resolveRequestPublicOrigin(event)}${callbackPath}`,
    activeDomains,
    provider,
  }
}
