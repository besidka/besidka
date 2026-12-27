import type { shipWideEventToAxiom } from '~~/server/utils/evlog-drains'
import { createRequestLogger } from 'evlog'
import { exceptionMessage } from '~~/server/utils/evlog-attributes'
import { emitScheduledJobEvent } from '~~/server/utils/scheduled-job-logger'

const SWEEP_CRON = '0 * * * *'
const SWEEP_MAX_DOMAINS = 25

interface RunOrganizationDomainSweepInput {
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

    await runOrganizationDomainSweep({
      controller: {
        cron: controller.cron,
        scheduledTime: controller.scheduledTime,
      },
    })
  })
})

/**
 * Reads the DNS record of every verified domain once a day (BES-766), and
 * takes the verification from domains whose record is gone for days.
 */
export async function runOrganizationDomainSweep(
  input: RunOrganizationDomainSweepInput,
): Promise<void> {
  const { scheduledTime } = input.controller
  const logger = (input.createLogger ?? createRequestLogger)({
    method: 'CRON',
    path: '/internal/jobs/organization-domain-sweep',
    requestId: `organization-domain-sweep-${scheduledTime}`,
  })
  let status = 200

  try {
    const { sweepOrganizationDomains } = await import(
      '~~/server/utils/organizations/domains'
    )
    const result = await sweepOrganizationDomains(
      input.db ?? useDb(),
      new Date(scheduledTime),
      SWEEP_MAX_DOMAINS,
    )

    logger.set({ attributes: { organizationDomainSweep: result } })
  } catch (exception) {
    status = 500
    logger.set({
      attributes: {
        organizationDomainSweep: { error: exceptionMessage(exception) },
      },
    })
  }

  await emitScheduledJobEvent(logger, status, input.shipWideEvent)
}
