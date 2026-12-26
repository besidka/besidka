import type { ReadAloudModel } from '#shared/types/read-aloud.d'
import type { ReadAloudVoiceSetId } from '#shared/utils/read-aloud'
import { getVoiceSampleUrl } from '~/utils/voice-chat/samples'

/**
 * Google and xAI use the same voices in voice chats, so the recordings from
 * there show them here too. A voice set without recordings has no button.
 */
const SAMPLE_FOLDERS: Partial<Record<ReadAloudVoiceSetId, string>> = {
  gemini: 'gemini-live-1',
  grok: 'grok-voice-3.0',
}

export function getReadAloudSampleUrl(
  model: ReadAloudModel,
  voiceId: string,
  language: string,
): string | null {
  const folder = SAMPLE_FOLDERS[model.voiceSet]

  return folder
    ? getVoiceSampleUrl(folder, voiceId.toLowerCase(), language)
    : null
}
