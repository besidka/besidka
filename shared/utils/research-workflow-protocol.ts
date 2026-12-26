/**
 * The contract between the app and the `besidka-research` orchestrator
 * Worker (`workers/research-orchestrator`). The Worker deploys from `main`
 * only, while a pull request preview runs its own app code against it, so a
 * change here must stay compatible in both directions.
 *
 * The Worker also drives the background part of a chat reply (BES-418): the
 * same loop, with another route of the app.
 */
export const RESEARCH_PROTOCOL_VERSION = 1

export const RESEARCH_STEP_ROUTE = '/api/v1/internal/research/step'

export const CHAT_BACKGROUND_STEP_ROUTE
  = '/api/v1/internal/chats/background/step'

export const RESEARCH_ADVANCE_STEP = 'advance'

export const RESEARCH_MAX_ROUNDS = 40

/** Higher than for research, because most rounds only wait a few seconds. */
export const CHAT_BACKGROUND_MAX_ROUNDS = 120

export const RESEARCH_MAX_PARALLEL_STEPS = 4

export const RESEARCH_MAX_STEP_SECONDS = 30 * 60

export const RESEARCH_MAX_WAIT_SECONDS = 5 * 60

const STEP_NAME = /^[a-z][a-z0-9-]{0,63}$/

export const WORKFLOW_TASKS = ['research', 'chat'] as const

export type WorkflowTask = typeof WORKFLOW_TASKS[number]

export interface ResearchWorkflowParams {
  version: number
  jobId: string
  /** Works for this one job and only while the job is active. */
  token: string
  /** The app host that started the run, which also runs its steps. */
  origin: string
  /** What the app runs. Missing means research. */
  task?: WorkflowTask
}

export interface ResearchStepRequest {
  version: number
  jobId: string
  token: string
  step: string
}

export interface ResearchStepPlan {
  name: string
  timeoutSeconds: number
}

export type ResearchAdvanceResponse
  = | { state: 'finished' }
    | { state: 'run', steps: ResearchStepPlan[] }
    /** Ask again later. The Workflow sleeps and holds no connection. */
    | { state: 'wait', seconds: number }

interface WorkflowTaskRoute {
  route: string
  maxRounds: number
}

const TASK_ROUTES: Record<WorkflowTask, WorkflowTaskRoute> = {
  research: { route: RESEARCH_STEP_ROUTE, maxRounds: RESEARCH_MAX_ROUNDS },
  chat: {
    route: CHAT_BACKGROUND_STEP_ROUTE,
    maxRounds: CHAT_BACKGROUND_MAX_ROUNDS,
  },
}

/** `null` for a task that this version of the Worker does not know. */
export function getWorkflowTaskRoute(
  task: string = 'research',
): WorkflowTaskRoute | null {
  return Object.hasOwn(TASK_ROUTES, task)
    ? TASK_ROUTES[task as WorkflowTask]
    : null
}

function matchesOriginPattern(origin: string, pattern: string): boolean {
  if (!pattern.includes('*')) {
    return origin === pattern
  }

  const [prefix = '', suffix = ''] = pattern.split('*', 2)

  if (
    !origin.startsWith(prefix)
    || !origin.endsWith(suffix)
    || origin.length <= prefix.length + suffix.length
  ) {
    return false
  }

  const wildcard = origin.slice(prefix.length, origin.length - suffix.length)

  return /^[a-z0-9-]+$/.test(wildcard)
}

/**
 * Checks an origin against a comma-separated list. One `*` in an entry stands
 * for a part of a single host label, as in
 * `https://*-besidka.chernenko.workers.dev`.
 */
export function isAllowedResearchOrigin(
  origin: string,
  allowedOrigins: string,
): boolean {
  return allowedOrigins
    .split(',')
    .map((pattern) => {
      return pattern.trim()
    })
    .filter(Boolean)
    .some((pattern) => {
      return matchesOriginPattern(origin, pattern)
    })
}

function isStepPlan(value: unknown): value is ResearchStepPlan {
  if (typeof value !== 'object' || value === null) {
    return false
  }

  const { name, timeoutSeconds } = value as Record<string, unknown>

  return typeof name === 'string'
    && STEP_NAME.test(name)
    && name !== RESEARCH_ADVANCE_STEP
    && typeof timeoutSeconds === 'number'
    && timeoutSeconds > 0
    && timeoutSeconds <= RESEARCH_MAX_STEP_SECONDS
}

/**
 * Reads the answer to an `advance` call. The app streams spaces while it
 * works, so the JSON can have leading whitespace. Returns `null` for anything
 * that is not a valid plan.
 */
export function parseResearchAdvanceResponse(
  text: string,
): ResearchAdvanceResponse | null {
  let value: unknown

  try {
    value = JSON.parse(text)
  } catch {
    return null
  }

  if (typeof value !== 'object' || value === null) {
    return null
  }

  const { state, steps, seconds } = value as Record<string, unknown>

  if (state === 'finished') {
    return { state }
  }

  if (state === 'wait') {
    return typeof seconds === 'number'
      && seconds > 0
      && seconds <= RESEARCH_MAX_WAIT_SECONDS
      ? { state, seconds }
      : null
  }

  if (
    state !== 'run'
    || !Array.isArray(steps)
    || steps.length === 0
    || steps.length > RESEARCH_MAX_PARALLEL_STEPS
    || !steps.every(isStepPlan)
    || new Set(steps.map(step => step.name)).size !== steps.length
  ) {
    return null
  }

  return {
    state,
    steps: steps.map(({ name, timeoutSeconds }) => {
      return { name, timeoutSeconds }
    }),
  }
}
