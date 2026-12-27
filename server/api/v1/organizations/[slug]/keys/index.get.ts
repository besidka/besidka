import type { OrganizationKeysPayload } from '#shared/types/organization-keys.d'
import { defineEventHandler } from 'nuxt/server'
import {
  listOrganizationKeys,
  readOrganizationMemberKeysSetting,
} from '~~/server/utils/keys/organization-store'
import { openOrganizationKeys } from '~~/server/utils/organizations/keys'

/** Which keys the organization has, for its owners and admins. */
export default defineEventHandler(
  async (event): Promise<OrganizationKeysPayload> => {
    const { organization } = await openOrganizationKeys(event)
    const db = useDb()

    return {
      keys: await listOrganizationKeys(db, organization.id),
      isMemberKeyAllowed: await readOrganizationMemberKeysSetting(
        db,
        organization.id,
      ),
    }
  },
)
