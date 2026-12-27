import { createError } from 'evlog'
import { defineEventHandler, readValidatedBody } from 'nuxt/server'
import { z } from 'zod'
import { setOrganizationMemberKeys } from '~~/server/utils/keys/organization-store'
import {
  logOrganizationKeyChange,
  openOrganizationKeyChange,
} from '~~/server/utils/organizations/keys'

/** Lets members use their own keys where the organization has none. */
export default defineEventHandler(async (event) => {
  const change = await openOrganizationKeyChange(event)
  const body = await readValidatedBody(event, z.strictObject({
    isMemberKeyAllowed: z.boolean(),
  }).safeParse)

  if (body.error) {
    throw createError({
      message: 'Invalid request body',
      status: 400,
      why: body.error.message,
    })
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
