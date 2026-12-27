import type { OrganizationSpacePayload } from '#shared/types/organizations.d'
import { defineEventHandler } from 'nuxt/server'
import {
  requireOrganizationManager,
} from '~~/server/utils/organizations/request'
import {
  listFormerMembers,
  loadOrganizationTotals,
} from '~~/server/utils/organizations/space-data'

/** Counts for owners and admins, never the text of a member's chats. */
export default defineEventHandler(
  async (event): Promise<OrganizationSpacePayload> => {
    const { organization } = await requireOrganizationManager(
      event,
      { isWayOut: true },
    )
    const db = useDb()
    const totals = await loadOrganizationTotals(db, organization.id)

    return {
      totals,
      formerMembers: organization.role === 'owner'
        ? await listFormerMembers(db, organization.id)
        : [],
    }
  },
)
