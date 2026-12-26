import type { BackgroundRunReason } from '#shared/types/background-tasks.d'
import type { MessageUsage } from '#shared/types/message-usage.d'
import type { ResearchAdvanceResponse } from '#shared/utils/research-workflow-protocol'
import type { BackgroundRunRow } from '~~/server/utils/chats/background/runs'
import type { ResearchRuntime } from '~~/server/utils/research/runtime'
import type { LoggerLike } from '~~/server/utils/files/logger'
import { inArray } from 'drizzle-orm'
import {
  BACKGROUND_ROUNDS_WITHOUT_PRICE,
} from '#shared/utils/background-tasks'
import { hasAwaitingApprovalToolPart } from '#shared/utils/tool-approval-parts'
import { readEndingToolBudget } from '#shared/utils/tool-rounds'
import * as schema from '~~/server/db/schema'
import { toolRoundClaimId } from '~~/server/utils/ai/tool-rounds'
import { notifyBackgroundRunEnd } from '~~/server/utils/chats/background/notify'
import {
  endBackgroundRun,
  getUsageCostUsd,
} from '~~/server/utils/chats/background/runs'
import { generationInProgressKvKey } from '~~/server/utils/chats/generation-in-progress'
import { readGenerationLeaseState } from '~~/server/utils/chats/generation-lease'

type DbClient = ReturnType<typeof useDb>

/** How long the page has to start the next round itself. */
export const BACKGROUND_PAGE_GRACE_MS = 25_000

/** After this, the request that handed the reply over is gone. */
export const BACKGROUND_HANDOVER_LIMIT_MS = 60_000

const HANDOVER_CHECK_SECONDS = 10
const LEASE_CHECK_SECONDS = 20

/** A round has 9 minutes for its tool loop. The rest is to store it. */
export const BACKGROUND_ROUND_TIMEOUT_SECONDS = 12 * 60

export type BackgroundDecision
  = | { kind: 'wait', seconds: number }
    | { kind: 'run', round: number, spentUsd: number | null }
    | {
      kind: 'end'
      status: 'needs-approval' | 'paused' | 'completed' | 'failed'
      reason?: BackgroundRunReason
    }

export interface BackgroundReplyState {
  /** Null when no reply is stored. */
  parts: readonly unknown[] | null
  usage: MessageUsage | null
  /** Whether the next round, or the answer to an approval, ever started. */
  isNextStepClaimed: boolean
  isLeaseLive: boolean
}

function getElapsedMs(from: Date | null, now: number): number {
  return from ? now - from.getTime() : Number.POSITIVE_INFINITY
}

/**
 * Decides what comes next from what is stored, so a restart of the Workflow
 * or a lost answer never runs a step twice. A step that started and stored
 * nothing is not repeated: its tools may have run.
 */
export function decideBackgroundStep(input: {
  run: BackgroundRunRow
  reply: BackgroundReplyState
  now: number
}): BackgroundDecision {
  const { run, reply, now } = input

  if (
    run.status === 'handover'
    && getElapsedMs(run.createdAt, now) < BACKGROUND_HANDOVER_LIMIT_MS
  ) {
    return { kind: 'wait', seconds: HANDOVER_CHECK_SECONDS }
  }

  if (reply.isLeaseLive && (!reply.parts || reply.isNextStepClaimed)) {
    return { kind: 'wait', seconds: LEASE_CHECK_SECONDS }
  }

  if (!reply.parts || reply.isNextStepClaimed) {
    return { kind: 'end', status: 'failed', reason: 'interrupted' }
  }

  if (hasAwaitingApprovalToolPart(reply.parts)) {
    return { kind: 'end', status: 'needs-approval' }
  }

  const budget = readEndingToolBudget(reply.parts)

  if (!budget) {
    return { kind: 'end', status: 'completed' }
  }

  if (run.status === 'running' && budget.round < run.round) {
    return reply.isLeaseLive
      ? { kind: 'wait', seconds: LEASE_CHECK_SECONDS }
      : { kind: 'end', status: 'failed', reason: 'interrupted' }
  }

  if (budget.round >= budget.maxRounds) {
    return { kind: 'end', status: 'paused', reason: 'round-limit' }
  }

  const graceMs = BACKGROUND_PAGE_GRACE_MS - getElapsedMs(run.readyAt, now)

  if (run.origin === 'round-end' && run.roundsRun === 0 && graceMs > 0) {
    return { kind: 'wait', seconds: Math.ceil(graceMs / 1000) }
  }

  const costUsd = getUsageCostUsd(reply.usage)
  const spentUsd = costUsd === null
    ? null
    : Math.max(costUsd - (run.startCostUsd ?? 0), 0)

  if (spentUsd === null && run.roundsRun >= BACKGROUND_ROUNDS_WITHOUT_PRICE) {
    return { kind: 'end', status: 'paused', reason: 'unknown-price' }
  }

  if (spentUsd !== null && spentUsd >= run.costLimitUsd) {
    return { kind: 'end', status: 'paused', reason: 'cost-limit' }
  }

  return { kind: 'run', round: budget.round + 1, spentUsd }
}

function getApprovalIds(parts: readonly unknown[]): string[] {
  return parts.flatMap((part) => {
    const { state, approval } = part as {
      state?: string
      approval?: { id?: unknown }
    }

    return state === 'approval-requested' && typeof approval?.id === 'string'
      ? [approval.id]
      : []
  })
}

export async function readBackgroundReply(
  db: DbClient,
  run: BackgroundRunRow,
): Promise<BackgroundReplyState> {
  const messageId = run.messageId ?? ''
  const message = await db.query.messages.findFirst({
    where: { publicId: messageId, chatId: run.chatId, role: 'assistant' },
    columns: { parts: true, usage: true },
  })
  const parts = message ? message.parts as unknown[] : null
  const budget = readEndingToolBudget(parts)
  const claimIds = [
    ...(budget ? [toolRoundClaimId(messageId, budget.round + 1)] : []),
    ...getApprovalIds(parts ?? []),
  ]
  const claims = claimIds.length > 0
    ? await db.select({ approvalId: schema.toolApprovalClaims.approvalId })
      .from(schema.toolApprovalClaims)
      .where(inArray(schema.toolApprovalClaims.approvalId, claimIds))
    : []
  const lease = await readGenerationLeaseState(
    useKV(),
    generationInProgressKvKey(run.chatId, messageId),
  )

  return {
    parts,
    usage: message?.usage ?? null,
    isNextStepClaimed: claims.length > 0,
    isLeaseLive: lease.state === 'live',
  }
}

export async function decideBackgroundRun(
  db: DbClient,
  run: BackgroundRunRow,
): Promise<BackgroundDecision> {
  return decideBackgroundStep({
    run,
    reply: await readBackgroundReply(db, run),
    now: Date.now(),
  })
}

/** Ends the run, and tells the user once. */
export async function finishBackgroundRun(input: {
  db: DbClient
  run: BackgroundRunRow
  end: Parameters<typeof endBackgroundRun>[2]
  runtime: ResearchRuntime
}): Promise<void> {
  const { db, end, run, runtime } = input

  if (!await endBackgroundRun(db, run.id, end)) {
    return
  }

  await notifyBackgroundRunEnd({
    db,
    run: { ...run, status: end.status, reason: end.reason ?? null },
    runtime,
  })
}

/** The answer to the `advance` call of the Worker. */
export async function advanceBackgroundRun(input: {
  db: DbClient
  run: BackgroundRunRow
  isFeatureActive: boolean
  runtime: ResearchRuntime
  logger?: LoggerLike
}): Promise<ResearchAdvanceResponse> {
  const { db, isFeatureActive, logger, run, runtime } = input
  const decision = await decideBackgroundRun(db, run)

  logger?.set({
    attributes: { chatBackground: { decision: decision.kind } },
  })

  if (decision.kind === 'wait') {
    return { state: 'wait', seconds: decision.seconds }
  }

  if (decision.kind === 'run' && isFeatureActive) {
    return {
      state: 'run',
      steps: [{
        name: `round-${decision.round}`,
        timeoutSeconds: BACKGROUND_ROUND_TIMEOUT_SECONDS,
      }],
    }
  }

  await finishBackgroundRun({
    db,
    run,
    end: decision.kind === 'run'
      ? { status: 'paused', reason: 'feature-off' }
      : { status: decision.status, reason: decision.reason },
    runtime,
  })

  return { state: 'finished' }
}
