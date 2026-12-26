import { z } from 'zod'

/**
 * A voice chat for a user whose keys have no live voice model (BES-704). The
 * dictation model of the user writes the words down, the chat model answers,
 * and the read aloud model or the device speaks. It is saved where the id of
 * a live voice model is saved, but it is no model of its own.
 */
export const CHAINED_VOICE_CHAT_ID = 'dictation-read-aloud'

export const CHAINED_VOICE_CHAT_NAME = 'Dictation and read aloud'

/** The limit of Qwen for one request, as in `getReadAloudPieces`. */
export const CHAINED_SPEECH_MAX_CHARACTERS = 600

export const chainedSpeechSchema = z.object({
  text: z.string().trim().min(1).max(CHAINED_SPEECH_MAX_CHARACTERS),
  /** The page expects the voice of this read aloud model. */
  model: z.string().min(1).max(100),
}).strict()

export function isChainedVoiceChatId(
  modelId: string | null | undefined,
): boolean {
  return modelId === CHAINED_VOICE_CHAT_ID
}
