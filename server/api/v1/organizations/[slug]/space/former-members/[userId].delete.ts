import type {
  OrganizationFormerMemberDeletion,
} from '#shared/types/organizations.d'
import { createError } from 'evlog'
import { defineEventHandler } from 'nuxt/server'
import { z } from 'zod'
import { getDecodedRouterParams } from '~~/server/utils/http/get-decoded-router-params'
import { useRequestLogger } from '~~/server/utils/logging/request-logger'
import { getOrganizationRole } from '~~/server/utils/organizations/access'
import {
  requireOrganizationChange,
} from '~~/server/utils/organizations/request'
import { reportAdminChange } from '~~/server/utils/organizations/telemetry/record'
import { deleteLeftDataBatch } from '~~/server/utils/spaces/left-data'

const paramsSchema = z.object({
  userId: z.coerce.number().int().positive(),
})

/**
 * Deletes what a former member left in the organization, one part a request.
 * An owner can delete it without ever seeing what it is. The id can be of
 * anybody, so only a part that deleted something is reported: the service of
 * the organization gets the address of the person.
 */
export default defineEventHandler(
  async (event): Promise<OrganizationFormerMemberDeletion> => {
    const { organization, userId } = await requireOrganizationChange(event)
    const logger = useRequestLogger(event)

    if (organization.role !== 'owner') {
      throw createError({
        message: 'Only an owner of the organization can do this',
        status: 403,
        code: 'NOT_AN_ORGANIZATION_OWNER',
      })
    }

    const params = paramsSchema.safeParse(getDecodedRouterParams(event))

    if (params.error) {
      throw createError({ message: 'Invalid user', status: 400 })
    }

    const db = useDb()
    const owner = {
      organizationId: organization.id,
      userId: params.data.userId,
    }

    if (await getOrganizationRole(db, owner.userId, owner.organizationId)) {
      throw createError({
        message: 'This person is a member of the organization',
        status: 409,
        why: 'Only the data of people who left can be deleted.',
      })
    }

    const { hasMore, ...deleted } = await deleteLeftDataBatch(
      db,
      owner,
      logger,
    )

    logger.set({
      userId,
      attributes: {
        organization: {
          action: 'former-member-data-delete',
          organizationId: organization.id,
          formerMemberId: owner.userId,
          ...deleted,
          hasMore,
        },
      },
    })

    const hasDeleted = Object.values(deleted).some(count => count > 0)

    if (hasDeleted) {
      reportAdminChange(event, {
        organizationId: organization.id,
        actorUserId: userId,
      }, 'former-member-data-delete', { memberUserId: owner.userId })
    }

    return { hasMore }
  },
)
