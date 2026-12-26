import { describe, expect, it } from 'vitest'
import {
  CHAT_SEARCH_LIMIT_MESSAGE,
  consumeChatSearchCall,
  createChatSearchBudget,
} from '~~/server/utils/memory/tools/chat-search-budget'
import { CHAT_SEARCH_MAX_CALLS_PER_TURN } from '~~/server/utils/memory/tools/constants'
import {
  createApprovalState,
  recordTaint,
} from '~~/server/utils/tool-approval/state'

describe('createChatSearchBudget', () => {
  it('defaults to three calls per turn with none used', () => {
    expect(CHAT_SEARCH_MAX_CALLS_PER_TURN).toBe(3)
    expect(createChatSearchBudget(createApprovalState())).toEqual({
      maxCalls: 3,
      usedCalls: 0,
      untrustedResultSeen: false,
    })
  })

  it('accepts a custom maximum', () => {
    expect(createChatSearchBudget(createApprovalState(), 5).maxCalls).toBe(5)
  })

  it('reads the lock from the approval state of its own send', () => {
    const state = createApprovalState()
    const first = createChatSearchBudget(state)
    const second = createChatSearchBudget(createApprovalState())

    recordTaint(state, 'web')

    expect(first.untrustedResultSeen).toBe(true)
    expect(second.untrustedResultSeen).toBe(false)
  })

  it('returns an independent budget on every call', () => {
    const first = createChatSearchBudget(createApprovalState())
    const second = createChatSearchBudget(createApprovalState())

    consumeChatSearchCall(first)
    consumeChatSearchCall(first)

    expect(first.usedCalls).toBe(2)
    expect(second.usedCalls).toBe(0)
  })
})

describe('consumeChatSearchCall', () => {
  it('lets the first three calls through and counts them', () => {
    const budget = createChatSearchBudget(createApprovalState())

    for (let call = 1; call <= 3; call += 1) {
      expect(() => consumeChatSearchCall(budget)).not.toThrow()
      expect(budget.usedCalls).toBe(call)
    }
  })

  it('throws a 429 on the fourth call without spending it', () => {
    const budget = createChatSearchBudget(createApprovalState())

    consumeChatSearchCall(budget)
    consumeChatSearchCall(budget)
    consumeChatSearchCall(budget)

    let thrown: unknown

    try {
      consumeChatSearchCall(budget)
    } catch (exception) {
      thrown = exception
    }

    expect(thrown).toMatchObject({
      status: 429,
      message: CHAT_SEARCH_LIMIT_MESSAGE,
    })
    expect(CHAT_SEARCH_LIMIT_MESSAGE).toContain(
      'Lookup limit for this message reached (chat history and memory tools)',
    )
    expect(budget.usedCalls).toBe(3)
  })

  it('keeps throwing once the budget is exhausted', () => {
    const budget = createChatSearchBudget(createApprovalState(), 1)

    consumeChatSearchCall(budget)

    expect(() => consumeChatSearchCall(budget)).toThrow()
    expect(() => consumeChatSearchCall(budget)).toThrow()
    expect(budget.usedCalls).toBe(1)
  })
})
