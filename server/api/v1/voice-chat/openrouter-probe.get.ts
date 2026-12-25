import { defineEventHandler } from 'nuxt/server'
import { openVoiceChatRequest } from '~~/server/utils/voice-chat/route'

/**
 * Throwaway check for BES-713, never merged: what the live voice API of
 * OpenRouter does with the saved key of the signed-in user. The answer holds
 * no key and no text of a provider.
 */
const HOST = 'https://openrouter.ai'
const LIVE_PATH = '/api/alpha/realtime?model=openai/gpt-live-1.2'
const START_TIMEOUT_MS = 12_000

type WorkerResponse = Response & {
  webSocket?: (WebSocket & { accept: () => void }) | null
}

async function readJson(path: string, apiKey: string) {
  const response = await fetch(`${HOST}${path}`, {
    headers: { Authorization: `Bearer ${apiKey}` },
  })

  return {
    status: response.status,
    body: await response.json().catch(() => null) as any,
  }
}

async function openLive(headers: Record<string, string>) {
  const startedAt = Date.now()
  const response = await fetch(`${HOST}${LIVE_PATH}`, {
    headers: { Upgrade: 'websocket', ...headers },
  }) as WorkerResponse
  const openedMs = Date.now() - startedAt
  const socket = response.webSocket

  if (!socket) {
    const body = await response.json().catch(() => null) as any

    return {
      status: response.status,
      openedMs,
      code: body?.error?.metadata?.realtime_error_code ?? null,
      message: String(body?.error?.message ?? '').slice(0, 200),
    }
  }

  const events: { type: string, ms: number, code?: string }[] = []

  await new Promise<void>((resolve) => {
    const timer = setTimeout(resolve, START_TIMEOUT_MS)

    socket.addEventListener('message', (message) => {
      const event = JSON.parse(String(message.data))

      events.push({
        type: event.type,
        ms: Date.now() - startedAt,
        code: event.error?.code,
      })

      if (event.type === 'session.started' || event.type === 'error') {
        clearTimeout(timer)
        resolve()
      }
    })
    socket.addEventListener('close', (close) => {
      events.push({
        type: `closed ${close.code} ${close.reason}`,
        ms: Date.now() - startedAt,
      })
      clearTimeout(timer)
      resolve()
    })
    socket.accept()
    socket.send(JSON.stringify({
      type: 'session.start',
      session: {
        model: 'gpt-live-1.2',
        instructions: 'You are a test.',
        audio: {
          format: { type: 'audio/pcm', rate: 24_000 },
          output: { voice: 'gleam' },
        },
        delegation: { type: 'client' },
        store: false,
      },
    }))
  })

  socket.send(JSON.stringify({ type: 'session.close' }))
  socket.close(1000)

  return { status: response.status, openedMs, events }
}

export default defineEventHandler(async (event) => {
  const { db, userId } = await openVoiceChatRequest(event, 'probe', 5)
  const saved = await db.query.keys.findFirst({
    where: { userId, provider: 'openrouter' },
  })

  if (!saved) {
    return { key: null }
  }

  const apiKey = await useDecryptText(saved.apiKey)
  const [key, credits, models] = await Promise.all([
    readJson('/api/v1/key', apiKey),
    readJson('/api/v1/credits', apiKey),
    readJson('/api/alpha/realtime/models', apiKey),
  ])

  return {
    key: {
      status: key.status,
      limit: key.body?.data?.limit,
      limitRemaining: key.body?.data?.limit_remaining,
      freeTier: key.body?.data?.is_free_tier,
      management: key.body?.data?.is_management_key,
    },
    credits: { status: credits.status, data: credits.body?.data },
    models: {
      status: models.status,
      ids: models.body?.data?.map?.((model: any) => model.id ?? model.slug),
      liveModel: models.body?.data?.find?.((model: any) => {
        return String(model.id ?? model.slug).includes('gpt-live-1.2')
      }) ?? null,
      error: models.body?.error?.message,
    },
    byHeader: await openLive({ Authorization: `Bearer ${apiKey}` }),
    bySubprotocol: await openLive({
      'Sec-WebSocket-Protocol': `realtime, openai-insecure-api-key.${apiKey}`,
    }),
  }
})
