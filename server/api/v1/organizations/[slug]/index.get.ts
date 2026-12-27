import type { OrganizationDetail } from '#shared/types/organizations.d'
import { defineEventHandler } from 'nuxt/server'
import { isOrganizationManagerRole } from '#shared/utils/organizations'
import {
  readOrganizationSeatsUsage,
  toOrganizationSummary,
} from '~~/server/utils/organizations/queries'
import {
  requireOrganizationMember,
} from '~~/server/utils/organizations/request'

export default defineEventHandler(
  async (event): Promise<OrganizationDetail> => {
    const { access, organization } = await requireOrganizationMember(
      event,
      { isWayOut: true },
    )
    const canSeeSeats = isOrganizationManagerRole(organization.role)
      && !access.isTwoFactorMissing

    return {
      ...toOrganizationSummary(organization),
      canUse: access.canUse && organization.suspendedAt === null,
      isTwoFactorMissing: access.isTwoFactorMissing,
      seats: canSeeSeats
        ? await readOrganizationSeatsUsage(useDb(), organization)
        : null,
    }
  },
)
