import type {
  OrganizationJoinRequestsPayload,
} from '#shared/types/organization-domains.d'
import { defineEventHandler } from 'nuxt/server'
import {
  listOpenJoinRequests,
  toJoinRequestItem,
} from '~~/server/utils/organizations/join'
import {
  requireOrganizationManager,
} from '~~/server/utils/organizations/request'

/** Names and addresses of people who asked, for owners and admins only. */
export default defineEventHandler(
  async (event): Promise<OrganizationJoinRequestsPayload> => {
    const { organization } = await requireOrganizationManager(event)
    const requests = await listOpenJoinRequests(useDb(), organization.id)

    return { requests: requests.map(toJoinRequestItem) }
  },
)
