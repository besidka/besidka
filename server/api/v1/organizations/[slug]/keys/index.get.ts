import type { OrganizationKeysPayload } from '#shared/types/organization-keys.d'
import { defineEventHandler } from 'nuxt/server'
import { FREE_ACCESS_FEATURE_KEY } from '#shared/utils/site-keys'
import { resolveSendFeatures } from '~~/server/utils/features/send-features'
import {
  listOrganizationKeys,
  readOrganizationKeySettings,
} from '~~/server/utils/keys/organization-store'
import { useRequestLogger } from '~~/server/utils/logging/request-logger'
import { openOrganizationKeys } from '~~/server/utils/organizations/keys'

/** Which keys the organization has, for its owners and admins. */
export default defineEventHandler(
  async (event): Promise<OrganizationKeysPayload> => {
    const { organization } = await openOrganizationKeys(event)
    const db = useDb()
    const settings = await readOrganizationKeySettings(db, organization.id)
    const features = await resolveSendFeatures(
      event,
      [FREE_ACCESS_FEATURE_KEY],
      organization.id,
      useRequestLogger(event),
      { recordExposure: false },
    )

    return {
      keys: await listOrganizationKeys(db, organization.id),
      isMemberKeyAllowed: settings.isMemberKeyAllowed,
      isSiteKeyAllowed: features.isFeatureActive(FREE_ACCESS_FEATURE_KEY)
        ? settings.isSiteKeyAllowed
        : null,
    }
  },
)
