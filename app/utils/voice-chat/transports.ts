import type { VoiceChatProviderId } from '#shared/utils/voice-chat'
import { createGoogleLiveTransport } from '~/utils/voice-chat/google-live'
import { createOpenAiLiveTransport } from '~/utils/voice-chat/openai-live'
import type {
  VoiceTransport,
  VoiceTransportOptions,
} from '~/utils/voice-chat/transport'

const TRANSPORTS: Record<
  VoiceChatProviderId,
  (options: VoiceTransportOptions) => VoiceTransport
> = {
  openai: createOpenAiLiveTransport,
  google: createGoogleLiveTransport,
}

/** Opens the live session of a call with the provider of its model. */
export function createVoiceTransport(
  provider: VoiceChatProviderId,
  options: VoiceTransportOptions,
): VoiceTransport {
  return TRANSPORTS[provider](options)
}
