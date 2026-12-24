import { createAnthropic } from '@ai-sdk/anthropic'
import { createDeepSeek } from '@ai-sdk/deepseek'
import { streamText } from 'ai'
import { defineEventHandler, readBody } from 'nuxt/server'
import { z } from 'zod'
import {
  readSpikeProviderKey,
  requireSpikeToken,
} from '~~/server/utils/voice-spike/access'

const bodySchema = z.object({
  model: z.enum(['claude-haiku-5-5', 'deepseek-flash']),
  system: z.string().max(4_000),
  messages: z.array(z.object({
    role: z.enum(['user', 'assistant']),
    content: z.string().max(4_000),
  })).min(1).max(40),
})

/** Stands in for the chat send route: the chat model answers as text. */
export default defineEventHandler(async (event) => {
  const userId = await requireSpikeToken(event)
  const body = bodySchema.parse(await readBody(event))
  const model = body.model === 'deepseek-flash'
    ? createDeepSeek({
      apiKey: await readSpikeProviderKey(userId, 'deepseek'),
    })(body.model)
    : createAnthropic({
      apiKey: await readSpikeProviderKey(userId, 'anthropic'),
    })(body.model)

  const result = streamText({
    model,
    system: body.system,
    messages: body.messages,
    maxOutputTokens: 400,
  })

  return result.toTextStreamResponse()
})
