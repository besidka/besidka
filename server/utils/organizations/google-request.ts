import type { RequestEvent } from 'nuxt/server'
import type { GoogleService } from '#shared/utils/google-tool-catalog'
import type { OrganizationPolicyChange } from '~~/server/utils/organizations/policy-store'
import { createError } from 'evlog'
import { GOOGLE_SERVICES } from '#shared/utils/google-tool-catalog'
import { createFeatureUnavailableError } from '~~/server/utils/features/guards'
import { getDecodedRouterParams } from '~~/server/utils/http/get-decoded-router-params'
import {
  openOrganizationPolicyChange,
} from '~~/server/utils/organizations/policy-request'

/** The Google service in the path, for a change of an owner or admin. */
export async function openOrganizationGoogleServiceChange(
  event: RequestEvent,
): Promise<{ change: OrganizationPolicyChange, service: GoogleService }> {
  const change = await openOrganizationPolicyChange(event)
  const { service } = getDecodedRouterParams(event)
  const known = GOOGLE_SERVICES.find(name => name === service)

  if (!known) {
    throw createFeatureUnavailableError()
  }

  return { change, service: known }
}

export function createNoGoogleClientError() {
  return createError({
    message: 'No Google client is saved',
    status: 409,
    why: 'Another owner or admin deleted it.',
    fix: 'Reload the page.',
  })
}
