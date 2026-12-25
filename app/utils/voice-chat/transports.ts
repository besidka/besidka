import type { VoiceChatRouteId } from '#shared/utils/voice-chat'
import { createGoogleLiveTransport } from '~/utils/voice-chat/google-live'
import { createOpenAiLiveTransport } from '~/utils/voice-chat/openai-live'
import type {
  VoiceTransport,
  VoiceTransportOptions,
} from '~/utils/voice-chat/transport'
import { createVercelLiveTransport } from '~/utils/voice-chat/vercel-live'
import { createXaiVoiceTransport } from '~/utils/voice-chat/xai-voice'

const TRANSPORTS: Record<
  VoiceChatRouteId,
  (options: VoiceTransportOptions) => VoiceTransport
> = {
  openai: createOpenAiLiveTransport,
  google: createGoogleLiveTransport,
  xai: createXaiVoiceTransport,
  vercel: createVercelLiveTransport,
}

/** Opens the live session of a call with the provider or the gateway. */
export function createVoiceTransport(
  route: VoiceChatRouteId,
  options: VoiceTransportOptions,
): VoiceTransport {
  return TRANSPORTS[route](options)
}
