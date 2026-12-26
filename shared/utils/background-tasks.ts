import type {
  BackgroundCostLimitUsd,
  BackgroundRunStatus,
  BackgroundRunView,
  BackgroundTaskSettings,
} from '#shared/types/background-tasks.d'

export const BACKGROUND_TASKS_FEATURE_KEY = 'tool-approvals.background'

/**
 * The states of the background part of a chat reply (BES-418):
 * - `handover`: the page left and its request finishes the current step;
 * - `waiting`: the reply is stored and the next round can start;
 * - `running`: the background Worker runs a round;
 * - `claimed`: the page came back in time and runs the round itself;
 * - `needs-approval`: the reply waits for the user's answer;
 * - `paused`: a limit was reached, the user can continue;
 * - `stopped`: the user pressed Stop.
 */
export const BACKGROUND_RUN_STATUSES = [
  'handover',
  'waiting',
  'running',
  'claimed',
  'needs-approval',
  'paused',
  'stopped',
  'completed',
  'failed',
] as const

export const ACTIVE_BACKGROUND_RUN_STATUSES = [
  'handover',
  'waiting',
  'running',
] as const satisfies readonly BackgroundRunStatus[]

export const BACKGROUND_RUN_REASONS = [
  'cost-limit',
  'unknown-price',
  'round-limit',
  'feature-off',
  'interrupted',
  'error',
] as const

export const BACKGROUND_COST_LIMITS_USD = [0.5, 1, 2, 5, 10] as const

export const DEFAULT_BACKGROUND_COST_LIMIT_USD: BackgroundCostLimitUsd = 2

/**
 * How many rounds may run in the background when the price of the model is
 * not known, so the cost limit cannot be checked.
 */
export const BACKGROUND_ROUNDS_WITHOUT_PRICE = 3

export function isBackgroundRunActive(
  status: BackgroundRunStatus | undefined,
): boolean {
  return status !== undefined
    && (ACTIVE_BACKGROUND_RUN_STATUSES as readonly BackgroundRunStatus[])
      .includes(status)
}

function isCostLimit(value: unknown): value is BackgroundCostLimitUsd {
  return (BACKGROUND_COST_LIMITS_USD as readonly unknown[]).includes(value)
}

export function resolveBackgroundTaskSettings(
  stored: Partial<BackgroundTaskSettings> | null | undefined,
): BackgroundTaskSettings {
  return {
    costLimitUsd: isCostLimit(stored?.costLimitUsd)
      ? stored.costLimitUsd
      : DEFAULT_BACKGROUND_COST_LIMIT_USD,
  }
}

export function formatBackgroundCostLimit(costLimitUsd: number): string {
  return Number.isInteger(costLimitUsd)
    ? `$${costLimitUsd}`
    : `$${costLimitUsd.toFixed(2)}`
}

/**
 * Why a task that ran in the background waits for the user, for the chat, or
 * null when the reply itself says enough.
 */
export function describeBackgroundPause(
  run: Pick<BackgroundRunView, 'status' | 'reason' | 'costLimitUsd'>,
): string | null {
  if (run.status === 'failed') {
    return 'Something interrupted this task in the background.'
  }

  if (run.status !== 'paused') {
    return null
  }

  if (run.reason === 'cost-limit') {
    const limit = formatBackgroundCostLimit(run.costLimitUsd)

    return `Paused at your background cost limit of ${limit}.`
  }

  if (run.reason === 'unknown-price') {
    return 'Paused in the background, because the price of this model is '
      + 'not known.'
  }

  return null
}
