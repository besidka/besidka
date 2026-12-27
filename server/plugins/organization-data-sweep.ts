import type { shipWideEventToAxiom } from '~~/server/utils/evlog-drains'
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
 * exist any more. Nobody can open them from the moment the organization is
 * deleted; a big organization takes several runs. One person whose data
 * cannot be deleted does not stop the others. Old numbers of the usage of keys
 * go here too.
 */
export async function runOrganizationDataSweep(
  input: RunOrganizationDataSweepInput,
): Promise<void> {
  const logger = (input.createLogger ?? createRequestLogger)({
    method: 'CRON',
    path: '/internal/jobs/organization-data-sweep',
    requestId: `organization-data-sweep-${input.controller.scheduledTime}`,
  })
  const deleted = { chats: 0, projects: 0, artifacts: 0, files: 0, keys: 0 }
  const errors: string[] = []
  let batches = 0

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
    const db = input.db ?? useDb()

    deleted.keys = await deleteOrphanedOrganizationKeys(db)
    await deleteOrphanedOrganizationPolicyEvents(db)
    await deleteOldKeyUsage(db, new Date(input.controller.scheduledTime))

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
