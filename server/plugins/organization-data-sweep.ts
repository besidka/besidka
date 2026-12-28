import type { shipWideEventToAxiom } from '~~/server/utils/evlog-drains'
import type { OrganizationCopySweep } from '~~/server/utils/skills/organization-copies'
import { createRequestLogger } from 'evlog'
import { exceptionMessage } from '~~/server/utils/evlog-attributes'
import { emitScheduledJobEvent } from '~~/server/utils/scheduled-job-logger'

const SWEEP_CRON = '0 * * * *'
const SWEEP_MAX_OWNERS = 25
const SWEEP_MAX_BATCHES = 25

interface RunOrganizationDataSweepInput {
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

    await runOrganizationDataSweep({
      controller: {
        cron: controller.cron,
        scheduledTime: controller.scheduledTime,
      },
    })
  })
})

/**
 * Deletes the keys, chats, projects and files of organizations that do not
 * exist any more, and the copies of skills at Anthropic that must go. Nobody
 * can open the data from the moment the organization is deleted; a big
 * organization takes several runs. One person whose data cannot be deleted does
 * not stop the others. Old numbers of the usage of keys and telemetry that
 * nobody took go here too, and the sign-ins to connectors and Google that
 * nobody may use any more, and old answers to requests for connectors. It also
 * sends the daily email about new requests.
 */
export async function runOrganizationDataSweep(
  input: RunOrganizationDataSweepInput,
): Promise<void> {
  const logger = (input.createLogger ?? createRequestLogger)({
    method: 'CRON',
    path: '/internal/jobs/organization-data-sweep',
    requestId: `organization-data-sweep-${input.controller.scheduledTime}`,
  })
  const deleted = {
    chats: 0,
    projects: 0,
    artifacts: 0,
    files: 0,
    memoryEntries: 0,
    keys: 0,
  }
  const errors: string[] = []
  let batches = 0
  let skillCopies: OrganizationCopySweep | undefined

  try {
    const { deleteLeftDataBatch, findDeletedOrganizationsData } = await import(
      '~~/server/utils/spaces/left-data'
    )
    const { deleteOrphanedOrganizationKeys } = await import(
      '~~/server/utils/keys/organization-store'
    )
    const { deleteOrphanedOrganizationPolicyEvents } = await import(
      '~~/server/utils/organizations/policy-store'
    )
    const { deleteOldKeyUsage } = await import(
      '~~/server/utils/keys/usage'
    )
    const { deleteOldTelemetry } = await import(
      '~~/server/utils/organizations/telemetry/store'
    )
    const { deleteOrphanedOrganizationJoinData } = await import(
      '~~/server/utils/organizations/domains'
    )
    const { deleteOrphanedCompanySignIn } = await import(
      '~~/server/utils/organizations/sso-store'
    )
    const { deleteOrphanedOrganizationConnectors } = await import(
      '~~/server/utils/organizations/connector-store'
    )
    const { deleteOldConnectorRequests } = await import(
      '~~/server/utils/organizations/requested-connectors'
    )
    const { sendConnectorRequestEmails } = await import(
      '~~/server/utils/organizations/requested-connectors-notify'
    )
    const { endOrganizationConnections } = await import(
      '~~/server/utils/organizations/connections'
    )
    const { endOrganizationGoogleConnections } = await import(
      '~~/server/utils/google/organization-connections'
    )
    const { deleteOrphanedShares } = await import(
      '~~/server/utils/projects/share-cleanup'
    )
    const { deleteOrphanedSpaceShares } = await import(
      '~~/server/utils/space-shares/cleanup'
    )
    const { sweepOrganizationCopies } = await import(
      '~~/server/utils/skills/organization-copies'
    )
    const db = input.db ?? useDb()
    const now = new Date(input.controller.scheduledTime)

    // Before the keys: the last copy of a deleted organization frees its key.
    try {
      skillCopies = await sweepOrganizationCopies({ db, logger })
    } catch (exception) {
      errors.push(exceptionMessage(exception))
    }

    deleted.keys = await deleteOrphanedOrganizationKeys(db)
    await deleteOrphanedOrganizationPolicyEvents(db)
    await deleteOldKeyUsage(db, now)
    await deleteOldTelemetry(db, now)
    await deleteOrphanedOrganizationJoinData(db)
    await deleteOrphanedCompanySignIn(db)
    await deleteOrphanedOrganizationConnectors(db)
    await deleteOldConnectorRequests(db, now)
    await endOrganizationConnections(db, { isStrandedOnly: true }, logger)
    await endOrganizationGoogleConnections(
      db,
      { isStrandedOnly: true },
      logger,
    )
    await deleteOrphanedShares(db)
    await deleteOrphanedSpaceShares(db)

    try {
      await sendConnectorRequestEmails(db, {
        origin: String(useRuntimeConfig().public.baseUrl).replace(/\/$/, ''),
        now,
      })
    } catch (exception) {
      errors.push(exceptionMessage(exception))
    }

    for (const owner of await findDeletedOrganizationsData(
      db,
      SWEEP_MAX_OWNERS,
    )) {
      let hasMore = true

      try {
        while (hasMore && batches < SWEEP_MAX_BATCHES) {
          const batch = await deleteLeftDataBatch(db, owner, logger)

          batches += 1
          deleted.chats += batch.chats
          deleted.projects += batch.projects
          deleted.artifacts += batch.artifacts
          deleted.files += batch.files
          deleted.memoryEntries += batch.memoryEntries
          hasMore = batch.hasMore
        }
      } catch (exception) {
        errors.push(exceptionMessage(exception))
      }
    }
  } catch (exception) {
    errors.push(exceptionMessage(exception))
  }

  logger.set({
    attributes: {
      organizationDataSweep: {
        ...deleted,
        batches,
        ...(skillCopies ? { skillCopies } : {}),
        ...(errors.length > 0 ? { errors } : {}),
      },
    },
  })

  await emitScheduledJobEvent(
    logger,
    errors.length > 0 ? 500 : 200,
    input.shipWideEvent,
  )
}
