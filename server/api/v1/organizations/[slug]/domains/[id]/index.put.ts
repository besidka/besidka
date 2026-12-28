import { createError } from 'evlog'
import { defineEventHandler, readValidatedBody } from 'nuxt/server'
import { z } from 'zod'
import { ORGANIZATION_JOIN_MODES } from '#shared/utils/organization-domains'
import {
  setOrganizationDomainJoinMode,
} from '~~/server/utils/organizations/domains'
import {
  logOrganizationJoinChange,
  openSavedDomainChange,
} from '~~/server/utils/organizations/join-request'

const bodySchema = z.strictObject({ joinMode: z.enum(ORGANIZATION_JOIN_MODES) })

/** Chooses if people on the domain join at once or wait for an approval. */
export default defineEventHandler(async (event) => {
  const { domain, organization, userId } = await openSavedDomainChange(event)
  const body = await readValidatedBody(event, bodySchema.safeParse)

  if (body.error) {
    throw createError({
      message: 'Invalid request body',
      status: 400,
      why: body.error.message,
    })
  }

  const { joinMode } = body.data

  await setOrganizationDomainJoinMode(useDb(), domain, joinMode)
  logOrganizationJoinChange(event, {
    action: 'domain-join-mode',
    userId,
    organizationId: organization.id,
  }, { domain: domain.domain, joinMode })

  return { joinMode }
})
