import type {
  OrganizationAppearanceHistoryPayload,
} from '#shared/types/organization-appearance.d'
import { defineEventHandler } from 'nuxt/server'
import { COLOR_THEMES_FEATURE_KEY } from '#shared/utils/color-themes'
import { requireFeature } from '~~/server/utils/features/guards'
import {
  listOrganizationAppearanceEvents,
} from '~~/server/utils/organizations/appearance'
import { openOrganizationPolicy } from '~~/server/utils/organizations/policy-request'

/** The last changes of the colors: who, what and when. */
export default defineEventHandler(
  async (event): Promise<OrganizationAppearanceHistoryPayload> => {
    const { organization } = await openOrganizationPolicy(event)

    await requireFeature(event, COLOR_THEMES_FEATURE_KEY, null)

    return {
      events: await listOrganizationAppearanceEvents(
        useDb(),
        organization.id,
      ),
    }
  },
)
