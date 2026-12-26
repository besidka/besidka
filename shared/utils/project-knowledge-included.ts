import {
  computeKnowledgeBudget,
  computeReservedOutputTokens,
} from '#shared/utils/project-knowledge-budget'
import {
  KNOWLEDGE_BUDGET,
  KNOWLEDGE_LIMITS,
} from '#shared/utils/project-knowledge-policy'

/**
 * One always included item: what it costs as an attached file and as text.
 * `null` means the item cannot be sent that way to this model.
 */
export interface AlwaysIncludedCandidate {
  id: string
  mediaTokens: number | null
  textTokens: number | null
}

export interface AlwaysIncludedPlan {
  mediaIds: string[]
  textIds: string[]
  /** Items with no room in this send. The model can still search them. */
  omittedIds: string[]
  /** Items this model gets neither as a file nor as text. */
  unsupportedIds: string[]
  tokens: number
}

/**
 * How many estimated tokens the always included items may take in one send
 * while the rest of the project knowledge is searched. They get at most half
 * of the context window, so a chat always keeps room for its messages, and
 * never more than what the history, the reply and the file index leave free.
 */
export function computeAlwaysIncludedRoom(input: {
  contextWindow: number | null | undefined
  maxOutputTokens: number | null | undefined
  usedTokens: number
}): number {
  const { contextWindow } = computeKnowledgeBudget(input.contextWindow)
  const freeTokens = contextWindow
    - computeReservedOutputTokens(input.maxOutputTokens)
    - KNOWLEDGE_LIMITS.indexTokenBudget
    - input.usedTokens
  const roomTokens = Math.min(
    contextWindow * KNOWLEDGE_BUDGET.alwaysIncludedWindowShare,
    freeTokens,
  )

  return Math.max(0, Math.floor(roomTokens / KNOWLEDGE_BUDGET.estimateMargin))
}

/**
 * Picks the always included items that fit the room, in the given order. An
 * item that does not fit as a file (a PDF with its pages) falls back to its
 * text. An item that does not fit at all is reported in `omittedIds`, and the
 * model can still search it. An item that this model cannot get at all, such
 * as an image for a text-only model, is reported in `unsupportedIds`.
 */
export function planAlwaysIncluded(
  candidates: AlwaysIncludedCandidate[],
  roomTokens: number,
): AlwaysIncludedPlan {
  const plan: AlwaysIncludedPlan = {
    mediaIds: [],
    textIds: [],
    omittedIds: [],
    unsupportedIds: [],
    tokens: 0,
  }

  for (const candidate of candidates) {
    const { id, mediaTokens, textTokens } = candidate

    if (mediaTokens === null && textTokens === null) {
      plan.unsupportedIds.push(id)

      continue
    }

    if (mediaTokens !== null && plan.tokens + mediaTokens <= roomTokens) {
      plan.mediaIds.push(id)
      plan.tokens += mediaTokens

      continue
    }

    if (textTokens !== null && plan.tokens + textTokens <= roomTokens) {
      plan.textIds.push(id)
      plan.tokens += textTokens

      continue
    }

    plan.omittedIds.push(id)
  }

  return plan
}
