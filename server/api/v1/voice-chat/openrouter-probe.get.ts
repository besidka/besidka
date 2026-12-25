import { defineEventHandler } from 'nuxt/server'
import { openVoiceChatRequest } from '~~/server/utils/voice-chat/route'

/**
 * Throwaway check for BES-713, never merged: what the live voice API of
 * OpenRouter does with the saved key of the signed-in user. The answer holds
 * no key and no text of a provider.
 */
const HOST = 'https://openrouter.ai'
const MODELS = [
  'x-ai/grok-voice',
  'google/gemini-live-1',
  'google/gemini-4-live',
  'openai/gpt-live-1',
  'openai/gpt-live-1.2',
  'openai/gpt-realtime-2.1',
  'meta/muse-realtime-voice-1.0',
  'microsoft/azure-realtime',
  'qwen/qwen-audio-3.1-realtime-flash',
]

type WorkerResponse = Response & {
  webSocket?: (WebSocket & { accept: () => void }) | null
}

async function openLive(model: string, apiKey: string) {
  const startedAt = Date.now()
  const response = await fetch(`${HOST}/api/alpha/realtime?model=${model}`, {
    headers: { Upgrade: 'websocket', Authorization: `Bearer ${apiKey}` },
  }) as WorkerResponse
  const openedMs = Date.now() - startedAt

  if (response.webSocket) {
    response.webSocket.accept()
    response.webSocket.close(1000)

    return { model, status: response.status, openedMs }
  }

  const body = await response.json().catch(() => null) as any

  return {
    model,
    status: response.status,
    openedMs,
    code: body?.error?.metadata?.realtime_error_code ?? null,
    message: String(body?.error?.message ?? '').slice(0, 200),
  }
}

export default defineEventHandler(async (event) => {
  const { db, userId } = await openVoiceChatRequest(event, 'probe', 5)
  const saved = await db.query.keys.findFirst({
    where: { userId, provider: 'openrouter' },
  })

  if (!saved) {
    return []
  }

  const apiKey = await useDecryptText(saved.apiKey)
  const results = []

  for (const model of MODELS) {
    results.push(await openLive(model, apiKey))
  }

  return results
})
