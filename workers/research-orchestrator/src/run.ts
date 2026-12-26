import {
  RESEARCH_ADVANCE_STEP,
  RESEARCH_PROTOCOL_VERSION,
  getWorkflowTaskRoute,
  isAllowedResearchOrigin,
  parseResearchAdvanceResponse,
  type ResearchAdvanceResponse,
  type ResearchStepPlan,
  type ResearchStepRequest,
  type ResearchWorkflowParams,
} from '../../../shared/utils/research-workflow-protocol'

export interface ResearchOrchestratorEnv {
  RESEARCH_ALLOWED_ORIGINS: string
  /** Set in production only. Previews are called through their public host. */
  APP?: Pick<Fetcher, 'fetch'>
}

export interface ResearchStepConfig {
  retries: {
    limit: number
    delay: number
    backoff?: 'constant' | 'linear' | 'exponential'
  }
  timeout: number
}

export interface ResearchStepRunner {
  do: <Result extends string | ResearchAdvanceResponse>(
    name: string,
    config: ResearchStepConfig,
    callback: () => Promise<Result>,
  ) => Promise<Result>
  sleep: (name: string, durationMs: number) => Promise<void>
}

export interface RunResearchInput {
  env: ResearchOrchestratorEnv
  params: Readonly<ResearchWorkflowParams>
  step: ResearchStepRunner
}

type AppCallInput = Pick<RunResearchInput, 'env' | 'params'> & {
  route: string
}

export type ResearchStepOutcome = 'answered' | 'failed'

const ADVANCE_TIMEOUT_MS = 2 * 60 * 1000

// The step timeout of a Workflow does not close the open request, so the
// request ends itself a little earlier. Otherwise the app could still work on
// a step while the next one starts.
const STEP_TIMEOUT_MARGIN_MS = 15_000

/** "Try again later" answers, which say nothing about the run itself. */
const RETRYABLE_STATUSES = new Set([408, 425, 429])

const ADVANCE_CONFIG: ResearchStepConfig = {
  retries: { limit: 5, delay: 10_000, backoff: 'exponential' },
  timeout: ADVANCE_TIMEOUT_MS + STEP_TIMEOUT_MARGIN_MS,
}

async function callApp(
  input: AppCallInput,
  step: string,
  timeoutMs: number,
): Promise<Response> {
  const { env, params, route } = input
  const body: ResearchStepRequest = {
    version: RESEARCH_PROTOCOL_VERSION,
    jobId: params.jobId,
    token: params.token,
    step,
  }
  const request = new Request(new URL(route, params.origin), {
    method: 'POST',
    headers: { 'content-type': 'application/json' },
    body: JSON.stringify(body),
    redirect: 'manual',
    signal: AbortSignal.timeout(timeoutMs),
  })

  return env.APP ? await env.APP.fetch(request) : await fetch(request)
}

/**
 * Asks the app what to do next. A 4xx answer means that the run has no future
 * here (the job ended, its token is not valid, or the preview is gone), so it
 * ends the instance instead of using up the retries. A rate limit or a timeout
 * is not such an answer.
 */
async function advance(
  input: AppCallInput,
): Promise<ResearchAdvanceResponse> {
  const response = await callApp(
    input,
    RESEARCH_ADVANCE_STEP,
    ADVANCE_TIMEOUT_MS,
  )

  if (
    response.status >= 400
    && response.status < 500
    && !RETRYABLE_STATUSES.has(response.status)
  ) {
    await response.body?.cancel()

    return { state: 'finished' }
  }

  if (!response.ok) {
    await response.body?.cancel()

    throw new Error(`The app answered ${response.status} to advance`)
  }

  const plan = parseResearchAdvanceResponse(await response.text())

  if (!plan) {
    throw new Error('The app sent an unknown plan')
  }

  return plan
}

/**
 * Runs one step that may spend the user's money, so it gets one attempt and
 * never throws: the app records the result of the step itself, and the next
 * `advance` decides how to go on without a step that was lost.
 */
async function runStep(
  input: RunResearchInput & AppCallInput,
  plan: ResearchStepPlan,
): Promise<ResearchStepOutcome> {
  const timeoutMs = plan.timeoutSeconds * 1000

  try {
    return await input.step.do<ResearchStepOutcome>(
      plan.name,
      {
        retries: { limit: 0, delay: 0 },
        timeout: timeoutMs + STEP_TIMEOUT_MARGIN_MS,
      },
      async () => {
        const response = await callApp(input, plan.name, timeoutMs)

        await response.text()

        return response.ok ? 'answered' : 'failed'
      },
    )
  } catch {
    return 'failed'
  }
}

/**
 * Drives one research job, or the background part of one chat reply. It holds
 * no logic of either: the app names the steps of every round, does the work
 * and keeps the state. The step names come from saved step results, so a
 * replay after a restart repeats the same path.
 */
export async function runResearch(
  input: RunResearchInput,
): Promise<{ rounds: number }> {
  const { env, params, step } = input

  if (!isAllowedResearchOrigin(params.origin, env.RESEARCH_ALLOWED_ORIGINS)) {
    throw new Error('The callback origin is not allowed')
  }

  const target = getWorkflowTaskRoute(params.task)

  if (!target) {
    throw new Error('The task is not known')
  }

  const callInput = { ...input, route: target.route }

  for (let round = 1; round <= target.maxRounds; round += 1) {
    const plan = await step.do<ResearchAdvanceResponse>(
      `${RESEARCH_ADVANCE_STEP}-${round}`,
      ADVANCE_CONFIG,
      () => {
        return advance(callInput)
      },
    )

    if (plan.state === 'finished') {
      return { rounds: round }
    }

    if (plan.state === 'wait') {
      await step.sleep(`wait-${round}`, plan.seconds * 1000)

      continue
    }

    await Promise.all(plan.steps.map((stepPlan) => {
      return runStep(callInput, stepPlan)
    }))
  }

  throw new Error(`The run did not finish in ${target.maxRounds} rounds`)
}
