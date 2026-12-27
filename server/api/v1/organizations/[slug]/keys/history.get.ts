import type {
  OrganizationKeyHistoryPayload,
} from '#shared/types/organization-keys.d'
import { defineEventHandler } from 'nuxt/server'
import { listOrganizationKeyEvents } from '~~/server/utils/keys/organization-store'
import { openOrganizationKeys } from '~~/server/utils/organizations/keys'

/** The last changes of the keys: who, what and when. */
export default defineEventHandler(
  async (event): Promise<OrganizationKeyHistoryPayload> => {
    const { organization } = await openOrganizationKeys(event)

    return {
      events: await listOrganizationKeyEvents(useDb(), organization.id),
    }
  },
)
