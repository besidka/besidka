import type { OrganizationDomainItem } from '#shared/types/organization-domains.d'
import { createError } from 'evlog'
import { defineEventHandler } from 'nuxt/server'
import {
  ORGANIZATION_DOMAIN_GRACE_DAYS,
} from '#shared/utils/organization-domains'
import {
  checkOrganizationDomain,
  findOrganizationDomain,
  toOrganizationDomainItem,
} from '~~/server/utils/organizations/domains'
import {
  logOrganizationJoinChange,
  openSavedDomainChange,
} from '~~/server/utils/organizations/join-request'

/**
 * Looks for the DNS record now. A record that is not there is an answer and
 * not an error: the page shows the state of the domain.
 */
export default defineEventHandler(
  async (event): Promise<OrganizationDomainItem> => {
    const { domain, organization, userId } = await openSavedDomainChange(event)
    const db = useDb()
    const result = await checkOrganizationDomain(db, domain)

    logOrganizationJoinChange(event, {
      action: 'domain-check',
      userId,
      organizationId: organization.id,
    }, { domain: domain.domain, result })

    if (result === 'unknown') {
      throw createError({
        message: `The DNS of ${domain.domain} did not answer`,
        status: 503,
        fix: 'Try again in a few minutes.',
      })
    }

    if (result === 'taken') {
      throw createError({
        message: `Another organization uses ${domain.domain}`,
        status: 409,
        code: 'DOMAIN_TAKEN',
        why: 'A domain belongs to one organization.',
        fix: 'Delete it there, or delete the DNS record of that organization '
          + `and check again after ${ORGANIZATION_DOMAIN_GRACE_DAYS} days.`,
      })
    }

    const row = await findOrganizationDomain(db, organization.id, domain.id)

    if (!row) {
      throw createError({ message: 'Domain not found', status: 404 })
    }

    return toOrganizationDomainItem(row)
  },
)
