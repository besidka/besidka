import type { JoinableOrganization } from '#shared/types/organization-domains.d'
import { defineEventHandler } from 'nuxt/server'
import {
  requireJoinableOrganization,
  requireJoiner,
} from '~~/server/utils/organizations/join-request'

/** The organization that the address of the signed-in person opens. */
export default defineEventHandler(
  async (event): Promise<JoinableOrganization> => {
    return await requireJoinableOrganization(await requireJoiner(event))
  },
)
