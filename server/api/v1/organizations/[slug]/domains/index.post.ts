import type { OrganizationDomainItem } from '#shared/types/organization-domains.d'
import { createError } from 'evlog'
import { defineEventHandler, readValidatedBody } from 'nuxt/server'
import { z } from 'zod'
import {
  MAX_ORGANIZATION_DOMAINS,
  normalizeDomainInput,
} from '#shared/utils/organization-domains'
import {
  addOrganizationDomain,
  countOrganizationDomains,
  toOrganizationDomainItem,
} from '~~/server/utils/organizations/domains'
import {
  logOrganizationJoinChange,
  openDomainChange,
} from '~~/server/utils/organizations/join-request'
import { isPublicMailDomain } from '~~/server/utils/organizations/public-mail-domains'

const bodySchema = z.strictObject({ domain: z.string().max(300) })

/** Puts a domain on the list. It opens nothing until its record is seen. */
export default defineEventHandler(
  async (event): Promise<OrganizationDomainItem> => {
    const { organization, userId } = await openDomainChange(event)
    const body = await readValidatedBody(event, bodySchema.safeParse)
    const domain = body.success ? normalizeDomainInput(body.data.domain) : null

    if (!domain) {
      throw createError({
        message: 'Enter a domain such as example.com',
        status: 400,
      })
    }

    if (isPublicMailDomain(domain)) {
      throw createError({
        message: `Anybody can get an address at ${domain}`,
        status: 400,
        code: 'PUBLIC_MAIL_DOMAIN',
        why: 'An organization can only use a domain of its own.',
      })
    }

    const db = useDb()
    const row = await addOrganizationDomain(db, organization.id, domain)

    if (!row) {
      const total = await countOrganizationDomains(db, organization.id)

      throw createError({
        message: total >= MAX_ORGANIZATION_DOMAINS
          ? `An organization can have ${MAX_ORGANIZATION_DOMAINS} domains`
          : `${domain} is on the list already`,
        status: 409,
      })
    }

    logOrganizationJoinChange(event, {
      action: 'domain-add',
      userId,
      organizationId: organization.id,
    }, { domain })

    return toOrganizationDomainItem(row)
  },
)
