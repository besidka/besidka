import type {
  VoiceCallAnswer,
  VoiceCallOffer,
} from '#shared/types/voice-chat.d'
import type { VoiceChatRouteId } from '#shared/utils/voice-chat'
import {
  createGoogleLiveSession,
} from '~~/server/utils/voice-chat/google-live'
import {
  createOpenAiLiveSession,
  hangUpOpenAiLiveSession,
} from '~~/server/utils/voice-chat/openai-live'
import type { VoiceChatSeedMessage } from '~~/server/utils/voice-chat/seed'
import {
  createVercelLiveSession,
} from '~~/server/utils/voice-chat/vercel-live'
import { createXaiVoiceSession } from '~~/server/utils/voice-chat/xai-voice'

export interface VoiceSessionInput {
  /** The user's own key. It stays on the server. */
  apiKey: string
  model: string
  voice: string
  instructions: string
  seed: VoiceChatSeedMessage[]
  /** The language code of the user's voice settings. */
  language: string | null
}

export interface WebRtcVoiceSessionInput extends VoiceSessionInput {
  /** The WebRTC offer of the browser. */
  sdp: string
}

export interface VoiceSession {
  /** Null when the browser opens the session itself and gets its id. */
  sessionId: string | null
  answer: VoiceCallAnswer
}

/** Creates the session of a call at the provider or gateway of its model. */
export async function createVoiceSession(
  route: VoiceChatRouteId,
  input: VoiceSessionInput,
  offer: VoiceCallOffer,
): Promise<VoiceSession> {
  const sdp = offer.type === 'webrtc' ? offer.sdp : ''

  switch (route) {
    case 'openai':
      return await createOpenAiLiveSession({ ...input, sdp })
    case 'google':
      return await createGoogleLiveSession({ ...input, sdp })
    case 'xai':
      return await createXaiVoiceSession(input)
    case 'vercel':
      return await createVercelLiveSession(input)
  }
}

/**
 * Asks the provider to end a session, and says whether it was still open.
 * Null when it has no such request. Google bills tokens and not time, and
 * ends a session without a connection itself. xAI and Vercel end a session
 * together with the socket of the browser.
 */
export async function hangUpVoiceSession(
  route: VoiceChatRouteId,
  input: { apiKey: string, sessionId: string },
): Promise<boolean | null> {
  return route === 'openai' ? await hangUpOpenAiLiveSession(input) : null
}
