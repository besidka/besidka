import { z } from 'zod'
import {
  buildLiveSeed,
} from '~~/server/utils/voice-chat/openai-live'
import { requestVoiceProvider } from '~~/server/utils/voice-chat/provider-request'
import type {
  VoiceSession,
  VoiceSessionInput,
} from '~~/server/utils/voice-chat/sessions'

const CLIENT_SECRETS_URL
  = 'https://ai-gateway.vercel.sh/v1/realtime/client-secrets'

const LIVE_SESSIONS_URL = 'wss://ai-gateway.vercel.sh/v1/live/sessions'

const CREATE_TIMEOUT_MS = 15_000

const tokenSchema = z.object({
  token: z.string().min(1).max(8_000),
})

/**
 * Prepares a GPT-Live session on the user's own Vercel AI Gateway account.
 * The gateway offers only a socket, which the browser opens with a token for
 * one session of this model. The settings are those of the direct route,
 * without the cheaper standby: the gateway refuses it.
 */
export async function createVercelLiveSession(
  input: VoiceSessionInput,
): Promise<VoiceSession> {
  const { token } = await requestVoiceProvider({
    url: CLIENT_SECRETS_URL,
    headers: { Authorization: `Bearer ${input.apiKey}` },
    schema: tokenSchema,
    signal: AbortSignal.timeout(CREATE_TIMEOUT_MS),
    body: { model: input.model, routeKind: 'live' },
  })

  return {
    sessionId: null,
    answer: {
      type: 'websocket',
      url: LIVE_SESSIONS_URL,
      protocols: ['ai-gateway-realtime.v1', `ai-gateway-auth.${token}`],
      openingEvents: [{
        type: 'session.start',
        session: {
          model: input.model,
          instructions: input.instructions,
          input: buildLiveSeed(input.seed),
          audio: {
            format: { type: 'audio/pcm', rate: 24_000 },
            output: { voice: input.voice },
          },
          speech_eagerness: 'medium',
          delegation: { type: 'client' },
          store: false,
        },
      }],
    },
  }
}
