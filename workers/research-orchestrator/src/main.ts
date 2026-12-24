import {
  WorkflowEntrypoint,
  type WorkflowEvent,
  type WorkflowStep,
} from 'cloudflare:workers'
import type { ResearchWorkflowParams } from '../../../shared/utils/research-workflow-protocol'
import {
  runResearch,
  type ResearchOrchestratorEnv,
  type ResearchStepRunner,
} from './run'

export class ResearchWorkflow extends WorkflowEntrypoint<
  ResearchOrchestratorEnv,
  ResearchWorkflowParams
> {
  override async run(
    event: WorkflowEvent<ResearchWorkflowParams>,
    step: WorkflowStep,
  ): Promise<{ rounds: number }> {
    return await runResearch({
      env: this.env,
      params: event.payload,
      step: step as unknown as ResearchStepRunner,
    })
  }
}

export default {
  fetch(): Response {
    return new Response('Not found', { status: 404 })
  },
} satisfies ExportedHandler<ResearchOrchestratorEnv>
