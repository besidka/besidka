import { describe, expect, it, vi } from 'vitest'
import type { BackgroundRunRow } from '~~/server/utils/chats/background/runs'
import type { BackgroundReplyState } from '~~/server/utils/chats/background/advance'

vi.mock('~~/server/utils/custom-db-types', async () => {
  const { publicIdMockFactory } = await import(
    '../../../../../setup/helpers/public-id-mock'
  )

  return await publicIdMockFactory()
})

const {
  BACKGROUND_HANDOVER_LIMIT_MS,
  BACKGROUND_PAGE_GRACE_MS,
  decideBackgroundStep,
} = await import('~~/server/utils/chats/background/advance')
const { describeBackgroundRunEnd } = await import(
  '~~/server/utils/chats/background/notify',
)
const { getUsageCostUsd } = await import(
  '~~/server/utils/chats/background/runs',
)

const NOW = Date.UTC(2026, 11, 26, 12)

function budgetPart(round: number, reason = 'paused') {
  return {
    type: 'data-tool-budget',
    id: `tool-budget-${round}`,
    data: {
      round,
      maxRounds: 10,
      reason,
      model: 'gpt-5-mini',
      gateway: null,
      reasoning: 'off',
      connectorIds: ['conn-linear'],
    },
  }
}

function createRun(overrides: Partial<BackgroundRunRow> = {}) {
  return {
    id: 'run-1',
    chatId: 'chat-1',
    userId: 1,
    sourceRunId: 'page-run',
    messageId: 'assistant-1',
    origin: 'disconnect',
    status: 'waiting',
    reason: null,
    error: null,
    round: 1,
    roundsRun: 0,
    currentRunId: null,
    costLimitUsd: 2,
    startCostUsd: 0,
    appOrigin: null,
    timeZone: null,
    workflowInstanceId: null,
    stepTokenHash: null,
    readyAt: new Date(NOW),
    endedAt: null,
    createdAt: new Date(NOW),
    updatedAt: new Date(NOW),
    ...overrides,
  } as BackgroundRunRow
}

function createReply(
  overrides: Partial<BackgroundReplyState> = {},
): BackgroundReplyState {
  return {
    parts: [{ type: 'text', text: 'Working.' }, budgetPart(1)],
    usage: { totalCost: 0.1 } as BackgroundReplyState['usage'],
    isNextStepClaimed: false,
    isLeaseLive: false,
    ...overrides,
  }
}

function decide(
  run: Partial<BackgroundRunRow> = {},
  reply: Partial<BackgroundReplyState> = {},
  now = NOW,
) {
  return decideBackgroundStep({
    run: createRun(run),
    reply: createReply(reply),
    now,
  })
}

describe('decideBackgroundStep', () => {
  it('runs the round after the one that is stored', () => {
    expect(decide()).toEqual({ kind: 'run', round: 2, spentUsd: 0.1 })
  })

  it('waits while the request of the page finishes its step', () => {
    expect(decide({ status: 'handover' }, { parts: null }))
      .toMatchObject({ kind: 'wait' })
  })

  it('goes on from the stored reply when that request is gone', () => {
    const now = NOW + BACKGROUND_HANDOVER_LIMIT_MS + 1

    expect(decide({ status: 'handover' }, {}, now))
      .toMatchObject({ kind: 'run', round: 2 })
    expect(decide({ status: 'handover' }, { parts: null }, now))
      .toEqual({ kind: 'end', status: 'failed', reason: 'interrupted' })
  })

  it('gives an open page time to start the round itself', () => {
    const run = { origin: 'round-end' as const }

    expect(decide(run)).toEqual({ kind: 'wait', seconds: 25 })
    expect(decide(run, {}, NOW + BACKGROUND_PAGE_GRACE_MS))
      .toMatchObject({ kind: 'run', round: 2 })
    expect(decide({ ...run, roundsRun: 1 }))
      .toMatchObject({ kind: 'run', round: 2 })
  })

  it('never repeats a round that started and stored nothing', () => {
    expect(decide({ status: 'running', round: 2 }))
      .toEqual({ kind: 'end', status: 'failed', reason: 'interrupted' })
    expect(decide({}, { isNextStepClaimed: true }))
      .toEqual({ kind: 'end', status: 'failed', reason: 'interrupted' })
  })

  it('waits while such a round is still alive', () => {
    expect(decide({ status: 'running', round: 2 }, { isLeaseLive: true }))
      .toMatchObject({ kind: 'wait' })
    expect(decide({}, { isNextStepClaimed: true, isLeaseLive: true }))
      .toMatchObject({ kind: 'wait' })
  })

  it('goes on after a round whose answer to the Worker was lost', () => {
    expect(decide(
      { status: 'running', round: 2, roundsRun: 1 },
      { parts: [budgetPart(2)] },
    )).toMatchObject({ kind: 'run', round: 3 })
  })

  it('stops for an approval and never runs a round past it', () => {
    expect(decide({}, {
      parts: [
        {
          type: 'dynamic-tool',
          toolName: 'mcp__linear__create_issue',
          toolCallId: 'call-1',
          state: 'approval-requested',
          input: {},
          approval: { id: 'approval-1' },
        },
      ],
    })).toEqual({ kind: 'end', status: 'needs-approval' })
  })

  it('ends when the reply is complete or used every round', () => {
    expect(decide({}, { parts: [{ type: 'text', text: 'Done.' }] }))
      .toEqual({ kind: 'end', status: 'completed' })
    expect(decide({}, { parts: [budgetPart(10, 'steps')] }))
      .toEqual({ kind: 'end', status: 'paused', reason: 'round-limit' })
  })

  it('counts only what was spent after the page left', () => {
    const usage = { totalCost: 3 } as BackgroundReplyState['usage']

    expect(decide({ startCostUsd: 2.5 }, { usage }))
      .toMatchObject({ kind: 'run', spentUsd: 0.5 })
    expect(decide({ startCostUsd: 1 }, { usage }))
      .toEqual({ kind: 'end', status: 'paused', reason: 'cost-limit' })
  })

  it('limits the rounds when the price of the model is not known', () => {
    expect(decide({ roundsRun: 2 }, { usage: null }))
      .toMatchObject({ kind: 'run', spentUsd: null })
    expect(decide({ roundsRun: 3 }, { usage: null }))
      .toEqual({ kind: 'end', status: 'paused', reason: 'unknown-price' })
  })
})

describe('getUsageCostUsd', () => {
  it('adds the searches to the tokens and tells an unknown price', () => {
    expect(getUsageCostUsd({ totalCost: 1, searchCost: 0.25 } as never))
      .toBe(1.25)
    expect(getUsageCostUsd({ inputCost: 1, outputCost: 2 } as never)).toBe(3)
    expect(getUsageCostUsd({ inputTokens: 5 } as never)).toBeNull()
    expect(getUsageCostUsd(null)).toBeNull()
  })
})

describe('describeBackgroundRunEnd', () => {
  it('tells the user what the task needs', () => {
    expect(describeBackgroundRunEnd({ status: 'completed', reason: null }))
      .toMatchObject({ title: 'Your response is ready' })
    expect(describeBackgroundRunEnd({
      status: 'needs-approval',
      reason: null,
    })).toMatchObject({ title: 'Your task needs your approval' })
    expect(describeBackgroundRunEnd({
      status: 'paused',
      reason: 'cost-limit',
    })?.body).toContain('your cost limit')
  })

  it('says nothing after a Stop, a claim or a switched off feature', () => {
    expect(describeBackgroundRunEnd({ status: 'stopped', reason: null }))
      .toBeNull()
    expect(describeBackgroundRunEnd({ status: 'claimed', reason: null }))
      .toBeNull()
    expect(describeBackgroundRunEnd({
      status: 'paused',
      reason: 'feature-off',
    })).toBeNull()
  })
})
