import type { UIMessage } from 'ai'
import type { KnowledgeSendModel } from '~~/server/utils/knowledge/context'
import {
  FREE_INPUT_TOKENS,
  getHighestImageTokens,
} from '#shared/utils/free-access-limits'

/**
 * How much of a long chat goes to a free model (BES-802). The limit on the
 * input of a request counts a token for each byte, which is about four times
 * the real number. So the chat is cut with the same measure, or a long one
 * would be refused instead of losing its oldest messages.
 */

const BYTES_PER_TOKEN = 4

/** The limit holds for the input alone, so the answer needs no room in it. */
const NO_OUTPUT_TOKENS = 1

function toTokens(bytes: number): number {
  return Math.ceil(bytes / BYTES_PER_TOKEN)
}

export function countFreeTextTokens(text: string): number {
  return toTokens(new TextEncoder().encode(text).byteLength)
}

/** The parts as they go to the model, with their JSON around the text. */
export function countFreeTurnTokens(
  messages: UIMessage[],
  model: Pick<KnowledgeSendModel, 'gateway' | 'modelId' | 'providerId'>,
): number {
  const imageTokens = toTokens(getHighestImageTokens(model))

  return messages.flatMap(({ parts }) => parts).reduce((total, part) => {
    return total + (part.type === 'file' && part.mediaType.startsWith('image')
      ? imageTokens
      : countFreeTextTokens(JSON.stringify(part)))
  }, 0)
}

/** A PDF of a project then goes as text, since a free model gets no PDF. */
export function toFreeSendModel(
  model: KnowledgeSendModel,
): KnowledgeSendModel {
  return {
    ...model,
    contextWindow: Math.min(
      model.contextWindow || FREE_INPUT_TOKENS,
      toTokens(FREE_INPUT_TOKENS),
    ),
    maxOutputTokens: NO_OUTPUT_TOKENS,
    inputModalities: model.inputModalities?.filter((modality) => {
      return modality !== 'pdf'
    }) ?? null,
  }
}
