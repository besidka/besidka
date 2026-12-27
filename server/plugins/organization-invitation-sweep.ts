import type { shipWideEventToAxiom } from '~~/server/utils/evlog-drains'
import { createRequestLogger } from 'evlog'
import { asc, inArray, lt } from 'drizzle-orm'
import {
  ORGANIZATION_INVITATION_RETENTION_DAYS,
} from '#shared/utils/organizations'
import * as schema from '~~/server/db/schema'
import { exceptionMessage } from '~~/server/utils/evlog-attributes'
import { emitScheduledJobEvent } from '~~/server/utils/scheduled-job-logger'

const SWEEP_CRON = '0 * * * *'
const SWEEP_BATCH_SIZE = 100
const SWEEP_MAX_BATCHES = 10
const MILLISECONDS_PER_DAY = 24 * 60 * 60 * 1000

interface RunOrganizationInvitationSweepInput {
  controller: { cron: string, scheduledTime: number }
  createLogger?: typeof createRequestLogger
  shipWideEvent?: typeof shipWideEventToAxiom
  db?: ReturnType<typeof useDb>
}

export default defineNitroPlugin((nitroApp) => {
  nitroApp.hooks.hook('cloudflare:scheduled', async ({ controller }) => {
    if (controller.cron !== SWEEP_CRON) {
      return
    }

    await runOrganizationInvitationSweep({
      controller: {
        cron: controller.cron,
        scheduledTime: controller.scheduledTime,
      },
    })
  })
})

async function deleteOldInvitations(
  db: ReturnType<typeof useDb>,
  cutoff: Date,
): Promise<number> {
  const { organizationInvitations } = schema
  let deleted = 0

  for (let batch = 0; batch < SWEEP_MAX_BATCHES; batch++) {
    const rows = await db
      .delete(organizationInvitations)
      .where(inArray(
        organizationInvitations.id,
        db
          .select({ id: organizationInvitations.id })
          .from(organizationInvitations)
          .where(lt(organizationInvitations.expiresAt, cutoff))
          .orderBy(asc(organizationInvitations.id))
          .limit(SWEEP_BATCH_SIZE),
      ))
      .returning({ id: organizationInvitations.id })

    deleted += rows.length

    if (rows.length < SWEEP_BATCH_SIZE) {
      break
    }
  }

  return deleted
}

/** The email limits look back one day, so older rows count for nothing. */
async function deleteOldEmailCounts(
  db: ReturnType<typeof useDb>,
  cutoff: Date,
): Promise<void> {
  const { organizationInvitationEmails } = schema

  await db
    .delete(organizationInvitationEmails)
    .where(lt(organizationInvitationEmails.createdAt, cutoff))
}

/**
 * Deletes invitations of any status once they ended long ago, and requests to
 * join that nobody answered. They belong to people who never joined.
 */
export async function runOrganizationInvitationSweep(
  input: RunOrganizationInvitationSweepInput,
): Promise<void> {
  const { scheduledTime } = input.controller
  const logger = (input.createLogger ?? createRequestLogger)({
    method: 'CRON',
    path: '/internal/jobs/organization-invitation-sweep',
    requestId: `organization-invitation-sweep-${scheduledTime}`,
  })
  const cutoff = new Date(
    scheduledTime
    - ORGANIZATION_INVITATION_RETENTION_DAYS * MILLISECONDS_PER_DAY,
  )
  let status = 200

  try {
    const { deleteOldJoinRequests } = await import(
      '~~/server/utils/organizations/join'
    )
    const db = input.db ?? useDb()
    const deleted = await deleteOldInvitations(db, cutoff)

    await deleteOldEmailCounts(
      db,
      new Date(scheduledTime - MILLISECONDS_PER_DAY),
    )

    await deleteOldJoinRequests(db, new Date(scheduledTime))

    logger.set({ attributes: { organizationInvitationSweep: { deleted } } })
  } catch (exception) {
    status = 500
    logger.set({
      attributes: {
        organizationInvitationSweep: { error: exceptionMessage(exception) },
      },
    })
  }

  await emitScheduledJobEvent(logger, status, input.shipWideEvent)
}
