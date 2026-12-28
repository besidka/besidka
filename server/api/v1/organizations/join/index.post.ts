import type { OrganizationJoinResult } from '#shared/types/organization-domains.d'
import { createError } from 'evlog'
import { eq } from 'drizzle-orm'
import { defineEventHandler, readValidatedBody } from 'nuxt/server'
import { z } from 'zod'
import * as schema from '~~/server/db/schema'
import {
  isOrganizationFull,
  joinOrganization,
  requestToJoin,
} from '~~/server/utils/organizations/join'
import { sendJoinRequestEmail } from '~~/server/utils/organizations/join-emails'
import {
  createNoSeatsError,
  limitJoinChanges,
  logOrganizationJoin,
  requireJoinableOrganization,
  requireJoiner,
} from '~~/server/utils/organizations/join-request'
import { reportAdminChange } from '~~/server/utils/organizations/telemetry/record'

const bodySchema = z.strictObject({
  organizationId: z.string().regex(/^[1-9]\d{0,14}$/),
})

/**
 * Joins the organization of the person's work email, or asks to, as its owner
 * chose. The body names the organization that the person saw, so a domain
 * that moved in between cannot put them somewhere else.
 */
export default defineEventHandler(
  async (event): Promise<OrganizationJoinResult> => {
    const joiner = await requireJoiner(event)

    await limitJoinChanges(event, joiner.userId)

    const body = await readValidatedBody(event, bodySchema.safeParse)

    if (body.error) {
      throw createError({
        message: 'Invalid request body',
        status: 400,
        why: body.error.message,
      })
    }

    const target = await requireJoinableOrganization(joiner)

    if (target.organizationId !== body.data.organizationId) {
      throw createError({
        message: 'Your email address opens another organization now',
        status: 409,
        fix: 'Load the page again.',
      })
    }

    if (target.requestState === 'declined') {
      throw createError({
        message: 'Your request to join was declined',
        status: 403,
        code: 'JOIN_REQUEST_DECLINED',
        fix: 'Ask an owner or admin for an invitation.',
      })
    }

    const db = useDb()
    const organizationId = Number(target.organizationId)
    const isJoining = target.joinMode === 'join'

    logOrganizationJoin(event, {
      action: isJoining ? 'join-by-domain' : 'join-request',
      userId: joiner.userId,
      organizationId,
    }, { domain: target.domain })

    if (isJoining) {
      if (await joinOrganization(db, joiner, organizationId)) {
        reportAdminChange(event, {
          organizationId,
          actorUserId: joiner.userId,
        }, 'member-join', { role: 'member', domain: target.domain })

        return { state: 'joined' }
      }

      if (await isOrganizationFull(db, organizationId, joiner.email)) {
        throw createNoSeatsError('Ask an owner or admin to free a seat.')
      }

      throw createChangedError()
    }

    const requestId = await requestToJoin(db, joiner, organizationId)

    if (requestId === null) {
      throw createChangedError()
    }

    const [[organization], [person]] = await db.batch([
      db
        .select({
          id: schema.organizations.id,
          name: schema.organizations.name,
          slug: schema.organizations.slug,
        })
        .from(schema.organizations)
        .where(eq(schema.organizations.id, organizationId)),
      db
        .select({ name: schema.users.name, email: schema.users.email })
        .from(schema.users)
        .where(eq(schema.users.id, joiner.userId)),
    ])

    if (organization && person) {
      await sendJoinRequestEmail(event, { organization, requestId, person })
    }

    return { state: 'requested' }
  },
)

function createChangedError() {
  return createError({
    message: 'You cannot join this organization any more',
    status: 409,
    fix: 'Load the page again.',
  })
}
