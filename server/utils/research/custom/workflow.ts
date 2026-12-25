import { createError } from 'evlog'
// @ts-ignore
import { env } from 'cloudflare:workers'
import type { LoggerLike } from '~~/server/utils/files/logger'
import {
  RESEARCH_PROTOCOL_VERSION,
  type ResearchWorkflowParams,
} from '#shared/utils/research-workflow-protocol'
import { exceptionMessage } from '~~/server/utils/evlog-attributes'

export interface ResearchWorkflowBinding {
  create: (options: {
    id: string
    params: ResearchWorkflowParams
  }) => Promise<unknown>
  get: (id: string) => Promise<{ terminate: () => Promise<void> }>
}

/** `null` in `nuxt dev` and in the local Workers runtime. */
export function getResearchWorkflow(): ResearchWorkflowBinding | null {
  const bindings = env as unknown as {
    RESEARCH_WORKFLOW?: ResearchWorkflowBinding
  } | undefined

  return bindings?.RESEARCH_WORKFLOW ?? null
}

export function createResearchWorkflowMissingError() {
  return createError({
    message: 'Custom deep research is not available here.',
    status: 503,
    why: 'This server has no background worker for research.',
    fix: 'Deploy workers/research-orchestrator and bind RESEARCH_WORKFLOW.',
  })
}

export async function startResearchWorkflow(
  workflow: ResearchWorkflowBinding,
  instanceId: string,
  params: Omit<ResearchWorkflowParams, 'version'>,
): Promise<void> {
  await workflow.create({
    id: instanceId,
    params: { version: RESEARCH_PROTOCOL_VERSION, ...params },
  })
}

/**
 * Stops the background run of a job that has ended. The job row already
 * refuses its steps, so a failure here costs nothing and is only logged.
 */
export async function terminateResearchWorkflow(
  instanceId: string | null,
  logger?: LoggerLike,
): Promise<void> {
  const workflow = getResearchWorkflow()

  if (!instanceId || !workflow) {
    return
  }

  try {
    const instance = await workflow.get(instanceId)

    await instance.terminate()
  } catch (exception) {
    logger?.set({
      research: { phase: 'workflow-terminate' },
      attributes: { research: { error: exceptionMessage(exception) } },
    })
  }
}
