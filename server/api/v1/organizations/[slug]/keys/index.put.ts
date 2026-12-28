import { createError } from 'evlog'
import { defineEventHandler, readValidatedBody } from 'nuxt/server'
import { z } from 'zod'
import { FREE_ACCESS_FEATURE_KEY } from '#shared/utils/site-keys'
import { requireFeature } from '~~/server/utils/features/guards'
import {
  setOrganizationMemberKeys,
  setOrganizationSiteKeys,
} from '~~/server/utils/keys/organization-store'
import {
  logOrganizationKeyChange,
  openOrganizationKeyChange,
} from '~~/server/utils/organizations/keys'

/**
 * What may pay for a chat where the organization has no key: the own keys of
 * its members, and the keys of the site. One switch in each request.
 */
export default defineEventHandler(async (event) => {
  const change = await openOrganizationKeyChange(event)
  const body = await readValidatedBody(event, z.union([
    z.strictObject({ isMemberKeyAllowed: z.boolean() }),
    z.strictObject({ isSiteKeyAllowed: z.boolean() }),
  ]).safeParse)

  if (body.error) {
    throw createError({
      message: 'Invalid request body',
      status: 400,
      why: body.error.message,
    })
  }

  if ('isSiteKeyAllowed' in body.data) {
    const { isSiteKeyAllowed } = body.data

    await requireFeature(event, FREE_ACCESS_FEATURE_KEY, change.organizationId)
    await setOrganizationSiteKeys(useDb(), change, isSiteKeyAllowed)
    logOrganizationKeyChange(
      event,
      change,
      isSiteKeyAllowed ? 'site-keys-allowed' : 'site-keys-blocked',
    )

    return { isSiteKeyAllowed }
  }

  const { isMemberKeyAllowed } = body.data

  await setOrganizationMemberKeys(useDb(), change, isMemberKeyAllowed)
  logOrganizationKeyChange(
    event,
    change,
    isMemberKeyAllowed ? 'member-keys-allowed' : 'member-keys-blocked',
  )

  return { isMemberKeyAllowed }
})
