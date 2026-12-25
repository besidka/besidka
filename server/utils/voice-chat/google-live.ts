import { z } from 'zod'
import { requestVoiceProvider } from '~~/server/utils/voice-chat/provider-request'
import type {
  VoiceSession,
  VoiceSessionInput,
} from '~~/server/utils/voice-chat/sessions'

const INTERACTIONS_URL
  = 'https://generativelanguage.googleapis.com/v1beta/interactions'

const CREATE_TIMEOUT_MS = 15_000

/** The browser answers this function call with text of the chat model. */
const ASK_FUNCTION = {
  type: 'function',
  name: 'ask_besidka',
  description: 'Sends the question of the user to the chat model, which '
    + 'answers it. Use it for every question of substance and for every '
    + 'correction of one. Never use it for greetings, thanks or goodbyes.',
  parameters: {
    type: 'object',
    properties: {
      question: {
        type: 'string',
        description: 'The complete question in the language of the user, '
          + 'with the context needed to understand it.',
      },
    },
    required: ['question'],
  },
}

const interactionSchema = z.object({
  id: z.string().min(1).max(200),
})

const tokenSchema = z.object({
  auth_token: z.string().min(1).max(2_000),
})

const answerSchema = z.object({
  answer_sdp: z.string().min(1),
})

/**
 * Creates a Gemini Live session for the browser's WebRTC offer with the
 * user's own key. The offer goes through a token of this one session: a
 * connection made with a token cannot change the instructions, the voice or
 * the function. Neither the key nor the token reaches the browser.
 */
export async function createGoogleLiveSession(
  input: VoiceSessionInput,
): Promise<VoiceSession> {
  const signal = AbortSignal.timeout(CREATE_TIMEOUT_MS)
  const headers = { 'x-goog-api-key': input.apiKey }
  const interaction = await requestVoiceProvider({
    url: INTERACTIONS_URL,
    headers,
    signal,
    schema: interactionSchema,
    body: {
      model: input.model,
      store: false,
      system_instruction: input.instructions,
      tools: [ASK_FUNCTION],
      generation_config: {
        thinking_level: 'low',
        speech_config: [{ voice: input.voice }],
      },
      ...(input.seed.length
        ? {
          input_mode: 'silent',
          input: input.seed.map((message) => {
            return {
              type: message.role === 'assistant'
                ? 'model_output'
                : 'user_input',
              content: [{ type: 'text', text: message.text }],
            }
          }),
        }
        : {}),
    },
  })
  const sessionUrl = `${INTERACTIONS_URL}/${encodeURIComponent(interaction.id)}`
  const token = await requestVoiceProvider({
    url: `${sessionUrl}/auth_tokens`,
    headers,
    signal,
    schema: tokenSchema,
    body: {},
  })
  const query = new URLSearchParams({ auth_token: token.auth_token })
  const answer = await requestVoiceProvider({
    url: `${sessionUrl}:webrtc?${query}`,
    headers: {},
    signal,
    schema: answerSchema,
    body: { offer_sdp: input.sdp },
  })

  return { sessionId: interaction.id, sdp: answer.answer_sdp }
}
