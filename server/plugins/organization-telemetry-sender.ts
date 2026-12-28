import type { shipWideEventToAxiom } from '~~/server/utils/evlog-drains'
import { createRequestLogger } from 'evlog'
import { exceptionMessage } from '~~/server/utils/evlog-attributes'
import { emitScheduledJobEvent } from '~~/server/utils/scheduled-job-logger'

const SEND_CRON = '* * * * *'
const MAX_LOGGED_DELIVERIES = 20

interface RunOrganizationTelemetryInput {
  controller: { cron: string, scheduledTime: number }
  createLogger?: typeof createRequestLogger
  shipWideEvent?: typeof shipWideEventToAxiom
  db?: ReturnType<typeof useDb>
}

export default defineNitroPlugin((nitroApp) => {
  nitroApp.hooks.hook('cloudflare:scheduled', async ({ controller }) => {
    if (controller.cron !== SEND_CRON) {
      return
    }

    await runOrganizationTelemetryJob({
      controller: {
        cron: controller.cron,
        scheduledTime: controller.scheduledTime,
      },
    })
  })
})

/**
 * Sends the telemetry of organizations to their own services (BES-849). A run
 * with nothing to send writes no event. The event names an organization, the
 * number of its events and the kind of the error, never its address.
 */
export async function runOrganizationTelemetryJob(
  input: RunOrganizationTelemetryInput,
): Promise<void> {
  const logger = (input.createLogger ?? createRequestLogger)({
    method: 'CRON',
    path: '/internal/jobs/organization-telemetry',
    requestId: `organization-telemetry-${input.controller.scheduledTime}`,
  })
  const errors: string[] = []

  try {
    const { sendDueTelemetry } = await import(
      '~~/server/utils/organizations/telemetry/send'
    )
    const { deliveries, failures } = await sendDueTelemetry(
      input.db ?? useDb(),
    )

    if (!deliveries.length && !failures.length) {
      return
    }

    errors.push(...failures.map(exceptionMessage))
    logger.set({
      attributes: {
        organizationTelemetry: {
          organizations: deliveries.length,
          events: deliveries.reduce((total, delivery) => {
            return total + delivery.events
          }, 0),
          failed: deliveries.filter(({ error }) => error).length,
          deliveries: deliveries.slice(0, MAX_LOGGED_DELIVERIES),
        },
      },
    })
  } catch (exception) {
    errors.push(exceptionMessage(exception))
  }

  if (errors.length > 0) {
    logger.set({ attributes: { organizationTelemetryError: { errors } } })
  }

  await emitScheduledJobEvent(
    logger,
    errors.length > 0 ? 500 : 200,
    input.shipWideEvent,
  )
}
