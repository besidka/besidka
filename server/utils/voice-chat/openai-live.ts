import { z } from 'zod'
import type { VoiceChatSeedMessage } from '~~/server/utils/voice-chat/seed'

const OPENAI_LIVE_SESSIONS_URL = 'https://api.openai.com/v1/live/sessions'

const CREATE_TIMEOUT_MS = 15_000

const HANG_UP_TIMEOUT_MS = 5_000

const STANDBY_AFTER_SECONDS = 60

const PROVIDER_ERROR_TOKEN = /^[\w.-]{1,64}$/

/**
 * What the browser may send over the data channel. The instructions, the
 * voice and the tools stay under the control of the server.
 */
const ALLOWED_CLIENT_EVENTS = [
  'session.instructions.append',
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

const providerErrorSchema = z.object({
  error: z.object({
    code: z.unknown(),
    type: z.unknown(),
  }).partial(),
})

/**
 * A failed call to the voice provider. `reason` is the provider's own error
 * code, never its message text, which can echo input.
 */
export class VoiceChatProviderError extends Error {
  constructor(
    readonly status: number | null,
    readonly reason: string | null,
  ) {
    super('The voice provider refused the request')
    this.name = 'VoiceChatProviderError'
  }
}

export interface OpenAiLiveSessionInput {
  apiKey: string
  model: string
  voice: string
  instructions: string
  seed: VoiceChatSeedMessage[]
  sdp: string
}

export interface OpenAiLiveSession {
  sessionId: string
  sdp: string
}

function readErrorReason(body: unknown): string | null {
  const parsed = providerErrorSchema.safeParse(body)

  if (!parsed.success) {
    return null
  }

  const { code, type } = parsed.data.error

  for (const candidate of [code, type]) {
    if (typeof candidate === 'string' && PROVIDER_ERROR_TOKEN.test(candidate)) {
      return candidate
    }
  }

  return null
}

async function readJson(response: Response): Promise<unknown> {
  try {
    return await response.json()
  } catch {
    return null
  }
}

/**
 * Creates a GPT-Live session for the browser's WebRTC offer with the user's
 * own key. The key stays on the server; the browser gets only the answer.
 * `store: false` keeps no recording at OpenAI, and the session goes to the
 * cheaper standby rate after a minute without speech.
 */
export async function createOpenAiLiveSession(
  input: OpenAiLiveSessionInput,
): Promise<OpenAiLiveSession> {
  const response = await fetch(OPENAI_LIVE_SESSIONS_URL, {
    method: 'POST',
    headers: {
      'Authorization': `Bearer ${input.apiKey}`,
      'Content-Type': 'application/json',
    },
    body: JSON.stringify({
      session: {
        model: input.model,
        instructions: input.instructions,
        input: input.seed.map((message) => {
          return {
            type: 'message',
            role: message.role,
            content: [{
              type: message.role === 'assistant'
                ? 'output_text'
                : 'input_text',
              text: message.text,
            }],
          }
        }),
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
    }),
    signal: AbortSignal.timeout(CREATE_TIMEOUT_MS),
  })
  const body = await readJson(response)

  if (!response.ok) {
    throw new VoiceChatProviderError(response.status, readErrorReason(body))
  }

  const created = createdSessionSchema.safeParse(body)

  if (!created.success) {
    throw new VoiceChatProviderError(response.status, 'unexpected-response')
  }

  return {
    sessionId: created.data.session.id,
    sdp: created.data.transport.sdp,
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
