import { z } from 'zod'
import {
  requestVoiceProvider,
  VoiceChatProviderError,
} from '~~/server/utils/voice-chat/provider-request'
import type { VoiceChatSeedMessage } from '~~/server/utils/voice-chat/seed'
import type {
  VoiceSession,
  WebRtcVoiceSessionInput,
} from '~~/server/utils/voice-chat/sessions'

const OPENAI_LIVE_SESSIONS_URL = 'https://api.openai.com/v1/live/sessions'

const CREATE_TIMEOUT_MS = 15_000

const HANG_UP_TIMEOUT_MS = 5_000

const STANDBY_AFTER_SECONDS = 60

/**
 * What the browser may send over the data channel. The instructions, the
 * voice and the tools stay under the control of the server.
 */
const ALLOWED_CLIENT_EVENTS = [
  'session.commentary.append',
  'session.thinking.append',
  'session.input_audio.mute',
  'session.input_audio.unmute',
  'session.close',
]

const createdSessionSchema = z.object({
  session: z.object({ id: z.string().min(1).max(200) }),
  transport: z.object({ sdp: z.string().min(1) }),
})

/** The end of the chat as the first messages of a GPT-Live session. */
export function buildLiveSeed(seed: VoiceChatSeedMessage[]) {
  return seed.map((message) => {
    return {
      type: 'message',
      role: message.role,
      content: [{
        type: message.role === 'assistant' ? 'output_text' : 'input_text',
        text: message.text,
      }],
    }
  })
}

/**
 * Creates a GPT-Live session for the browser's WebRTC offer with the user's
 * own key. The key stays on the server; the browser gets only the answer.
 * `store: false` keeps no recording at OpenAI, and the session goes to the
 * cheaper standby rate after a minute without speech.
 */
export async function createOpenAiLiveSession(
  input: WebRtcVoiceSessionInput,
): Promise<VoiceSession> {
  const created = await requestVoiceProvider({
    url: OPENAI_LIVE_SESSIONS_URL,
    headers: { Authorization: `Bearer ${input.apiKey}` },
    schema: createdSessionSchema,
    signal: AbortSignal.timeout(CREATE_TIMEOUT_MS),
    body: {
      session: {
        model: input.model,
        instructions: input.instructions,
        input: buildLiveSeed(input.seed),
        audio: { output: { voice: input.voice } },
        speech_eagerness: 'medium',
        delegation: { type: 'client' },
        store: false,
        wake_policy: { type: 'speech' },
        idle_timeout_s: STANDBY_AFTER_SECONDS,
        client: {
          data_channel: { allowed_client_events: ALLOWED_CLIENT_EVENTS },
        },
      },
      transport: { type: 'webrtc', sdp: input.sdp },
    },
  })

  return {
    sessionId: created.session.id,
    answer: { type: 'webrtc', sdp: created.transport.sdp },
  }
}

/** Ends the session at OpenAI, so a lost tab cannot keep it running. */
export async function hangUpOpenAiLiveSession(input: {
  apiKey: string
  sessionId: string
}): Promise<boolean> {
  const response = await fetch(
    `${OPENAI_LIVE_SESSIONS_URL}/${encodeURIComponent(input.sessionId)}/hangup`,
    {
      method: 'POST',
      headers: { Authorization: `Bearer ${input.apiKey}` },
      signal: AbortSignal.timeout(HANG_UP_TIMEOUT_MS),
    },
  )

  await response.body?.cancel()

  if (response.status === 404) {
    return false
  }

  if (!response.ok) {
    throw new VoiceChatProviderError(response.status, null)
  }

  return true
}
