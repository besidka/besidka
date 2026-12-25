import type { VoiceChatProviderId } from '#shared/utils/voice-chat'
import {
  createGoogleLiveSession,
} from '~~/server/utils/voice-chat/google-live'
import {
  createOpenAiLiveSession,
  hangUpOpenAiLiveSession,
} from '~~/server/utils/voice-chat/openai-live'
import type { VoiceChatSeedMessage } from '~~/server/utils/voice-chat/seed'

export interface VoiceSessionInput {
  /** The user's own key. It stays on the server. */
  apiKey: string
  model: string
  voice: string
  instructions: string
  seed: VoiceChatSeedMessage[]
  /** The WebRTC offer of the browser. */
  sdp: string
}

export interface VoiceSession {
  sessionId: string
  /** The WebRTC answer of the provider. */
  sdp: string
}

/** Creates the paid session of a call at the provider of its model. */
export async function createVoiceSession(
  provider: VoiceChatProviderId,
  input: VoiceSessionInput,
): Promise<VoiceSession> {
  switch (provider) {
    case 'openai':
      return await createOpenAiLiveSession(input)
    case 'google':
      return await createGoogleLiveSession(input)
  }
}

/**
 * Asks the provider to end a session, and says whether it was still open.
 * Null for Google: it bills tokens and not time, ends a session without a
 * connection itself, and has no request that ends one from the server.
 */
export async function hangUpVoiceSession(
  provider: VoiceChatProviderId,
  input: { apiKey: string, sessionId: string },
): Promise<boolean | null> {
  switch (provider) {
    case 'openai':
      return await hangUpOpenAiLiveSession(input)
    case 'google':
      return null
  }
}
