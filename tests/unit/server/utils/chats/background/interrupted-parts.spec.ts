import { describe, expect, it } from 'vitest'
import type { UIMessage } from 'ai'
import {
  createToolBudgetPart,
  INTERRUPTED_TOOL_CALL_ERROR,
  isEmptyPausedReply,
  settleInterruptedParts,
} from '~~/server/utils/chats/background/interrupted-parts'

type Parts = UIMessage['parts']

function settle(parts: unknown[], storedPartCount = 0) {
  return settleInterruptedParts(parts as Parts, storedPartCount)
}

function toolPart(state: string, extra: Record<string, unknown> = {}) {
  return {
    type: 'dynamic-tool',
    toolName: 'mcp__linear__create_issue',
    toolCallId: `call-${state}`,
    state,
    input: {},
    ...extra,
  }
}

const mark = createToolBudgetPart({
  round: 1,
  maxRounds: 10,
  reason: 'paused',
  model: 'gpt-5-mini',
  gateway: null,
  reasoning: 'off',
  connectorIds: [],
})

describe('settleInterruptedParts', () => {
  it('drops half a sentence so the next round starts the step again', () => {
    expect(settle([
      { type: 'step-start' },
      { type: 'text', text: 'First step.', state: 'done' },
      { type: 'step-start' },
      { type: 'reasoning', text: 'Hmm', state: 'done' },
      { type: 'text', text: 'Half of', state: 'streaming' },
    ])).toEqual([
      { type: 'step-start' },
      { type: 'text', text: 'First step.', state: 'done' },
    ])
  })

  it('keeps finished calls and marks a running one as interrupted', () => {
    const parts = settle([
      { type: 'step-start' },
      { type: 'text', text: 'Creating.', state: 'streaming' },
      toolPart('output-available', { output: 'ok' }),
      toolPart('input-available'),
      toolPart('input-streaming'),
    ])

    expect(parts).toEqual([
      { type: 'step-start' },
      { type: 'text', text: 'Creating.', state: 'done' },
      toolPart('output-available', { output: 'ok' }),
      {
        ...toolPart('input-available'),
        state: 'output-error',
        errorText: INTERRUPTED_TOOL_CALL_ERROR,
      },
    ])
  })

  it('keeps a cut phrase of a step with a call inside its line', () => {
    const call = toolPart('output-available', { output: 'ok' })

    expect(settle([
      { type: 'step-start' },
      call,
      { type: 'text', text: '- **Taste.** It has ', state: 'done' },
      { type: 'text', text: 'a more dir', state: 'streaming' },
    ])).toEqual([
      { type: 'step-start' },
      call,
      { type: 'text', text: '- **Taste.** It has a more dir', state: 'done' },
    ])
  })

  it('keeps a call that waits for approval as it is', () => {
    const waiting = toolPart('approval-requested', { approval: { id: 'a-1' } })

    expect(settle([{ type: 'step-start' }, waiting]))
      .toEqual([{ type: 'step-start' }, waiting])
  })

  it('settles answered calls of earlier rounds without running them', () => {
    expect(settle([
      toolPart('approval-responded', {
        approval: { id: 'a-1', approved: true },
      }),
      toolPart('approval-responded', {
        approval: { id: 'a-2', approved: false },
      }),
      { type: 'step-start' },
    ], 2)).toMatchObject([
      { state: 'output-error', errorText: INTERRUPTED_TOOL_CALL_ERROR },
      { state: 'output-denied' },
    ])
  })

  it('drops a search that ran inside the provider', () => {
    expect(settle([
      { type: 'step-start' },
      toolPart('input-available', { providerExecuted: true }),
    ])).toEqual([])
  })
})

describe('isEmptyPausedReply', () => {
  it('is only a reply that holds nothing but the mark', () => {
    expect(isEmptyPausedReply([mark])).toBe(true)
    expect(isEmptyPausedReply([{ type: 'step-start' }, mark])).toBe(true)
    expect(isEmptyPausedReply([{ type: 'text', text: 'Hi' }, mark]))
      .toBe(false)
    expect(isEmptyPausedReply([{ type: 'text', text: 'Hi' }])).toBe(false)
    expect(isEmptyPausedReply(null)).toBe(false)
  })
})
