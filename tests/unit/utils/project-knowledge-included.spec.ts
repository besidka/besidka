import { describe, expect, it } from 'vitest'
import {
  computeAlwaysIncludedRoom,
  planAlwaysIncluded,
} from '#shared/utils/project-knowledge-included'
import { KNOWLEDGE_LIMITS } from '#shared/utils/project-knowledge-policy'

describe('computeAlwaysIncludedRoom', () => {
  it('gives half of the context window, less the estimate margin', () => {
    expect(computeAlwaysIncludedRoom({
      contextWindow: 200_000,
      maxOutputTokens: 8000,
      usedTokens: 0,
    })).toBe(Math.floor(100_000 / 1.15))
  })

  it('shrinks to what the history and the reply leave free', () => {
    expect(computeAlwaysIncludedRoom({
      contextWindow: 200_000,
      maxOutputTokens: 8000,
      usedTokens: 170_000,
    })).toBe(Math.floor(
      (200_000 - 8000 - 170_000 - KNOWLEDGE_LIMITS.indexTokenBudget) / 1.15,
    ))
  })

  it('is never negative and assumes 128k for an unknown window', () => {
    expect(computeAlwaysIncludedRoom({
      contextWindow: 10_000,
      maxOutputTokens: 8000,
      usedTokens: 50_000,
    })).toBe(0)
    expect(computeAlwaysIncludedRoom({
      contextWindow: null,
      maxOutputTokens: 8000,
      usedTokens: 0,
    })).toBe(Math.floor(64_000 / 1.15))
  })
})

describe('planAlwaysIncluded', () => {
  it('keeps the order and skips only what does not fit', () => {
    expect(planAlwaysIncluded([
      { id: 'a', mediaTokens: null, textTokens: 40 },
      { id: 'b', mediaTokens: null, textTokens: 80 },
      { id: 'c', mediaTokens: 60, textTokens: null },
    ], 100)).toEqual({
      mediaIds: ['c'],
      textIds: ['a'],
      omittedIds: ['b'],
      unsupportedIds: [],
      tokens: 100,
    })
  })

  it('falls back to the text when the pages do not fit', () => {
    expect(planAlwaysIncluded([
      { id: 'pdf', mediaTokens: 500, textTokens: 90 },
    ], 100)).toEqual({
      mediaIds: [],
      textIds: ['pdf'],
      omittedIds: [],
      unsupportedIds: [],
      tokens: 90,
    })
  })

  it('reports an item the model cannot get in any form', () => {
    expect(planAlwaysIncluded([
      { id: 'image', mediaTokens: null, textTokens: null },
    ], 100)).toEqual({
      mediaIds: [],
      textIds: [],
      omittedIds: [],
      unsupportedIds: ['image'],
      tokens: 0,
    })
  })
})
