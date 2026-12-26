import type { OrganizationMembersPayload } from '#shared/types/organizations.d'
import { createError } from 'evlog'
import { defineEventHandler, getValidatedQuery } from 'nuxt/server'
import { z } from 'zod'
import { listOrganizationMembers } from '~~/server/utils/organizations/queries'
import {
  requireOrganizationManager,
} from '~~/server/utils/organizations/request'

const querySchema = z.object({
  page: z.coerce.number().int().min(1).max(1000).default(1),
})

/** Names and addresses, so only owners and admins see them. */
export default defineEventHandler(
  async (event): Promise<OrganizationMembersPayload> => {
    const { organization, userId } = await requireOrganizationManager(
      event,
      { isWayOut: true },
    )
    const query = await getValidatedQuery(event, querySchema.safeParse)

    if (query.error) {
      throw createError({ message: 'Invalid page', status: 400 })
    }

    return await listOrganizationMembers(useDb(), {
      organizationId: organization.id,
      userId,
      page: query.data.page,
    })
  },
)
