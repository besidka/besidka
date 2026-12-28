import type { OrganizationSsoPayload } from '#shared/types/organization-sso.d'
import { createError } from 'evlog'
import { defineEventHandler, readValidatedBody } from 'nuxt/server'
import {
  companyProviderSchema,
  readCompanyProviderKind,
} from '#shared/utils/organization-sso'
import { useRequestLogger } from '~~/server/utils/logging/request-logger'
import {
  logOrganizationJoinChange,
  openDomainChange,
} from '~~/server/utils/organizations/join-request'
import {
  discoverCompanyProvider,
} from '~~/server/utils/organizations/sso-discovery'
import { readOrganizationSso } from '~~/server/utils/organizations/sso-payload'
import { saveCompanyProvider } from '~~/server/utils/organizations/sso-store'

/**
 * Saves the identity provider of the organization. The secret is always part
 * of it: with a saved one, another address could be given to receive it.
 */
export default defineEventHandler(
  async (event): Promise<OrganizationSsoPayload> => {
    const { organization, userId } = await openDomainChange(event)
    const body = await readValidatedBody(event, companyProviderSchema.safeParse)

    if (!body.success) {
      throw createError({
        message: 'Enter the issuer, the client ID and the client secret',
        status: 400,
      })
    }

    const config = await discoverCompanyProvider(
      body.data,
      useRequestLogger(event),
    )

    await saveCompanyProvider(useDb(), organization.id, config)
    logOrganizationJoinChange(event, {
      action: 'company-sign-in-save',
      userId,
      organizationId: organization.id,
    }, { providerKind: readCompanyProviderKind(config.issuer) })

    return await readOrganizationSso(event, organization.id)
  },
)
