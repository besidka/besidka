import type { LanguageModel } from 'ai'
import { wrapLanguageModel } from 'ai'
import { normalizeChatError } from '~~/server/utils/chats/errors'

/** The last wait repeats until the time is over. */
const DELAYS_MS = [3000, 6000, 10_000]

/** The random part of a wait, so that two segments do not collide again. */
const JITTER = 0.5

/** Longer than a limit per minute and than most answers of another segment. */
export const RESEARCH_RATE_LIMIT_WAIT_MS = 120_000

export interface ResearchRateLimitInput {
  maxWaitMs: number
  signal: AbortSignal
  /** The provider refused the request, so nothing of it is billed. */
  onRefused: () => void
  /** The same request goes out again. */
  onRepeated: () => void
}

function isRateLimit(exception: unknown): boolean {
  return normalizeChatError({ error: exception }).code
    === 'provider-rate-limit'
}

async function wait(delayMs: number, signal: AbortSignal): Promise<void> {
  await new Promise<void>((resolve) => {
    const timer = setTimeout(finish, delayMs)

    function finish() {
      clearTimeout(timer)
      signal.removeEventListener('abort', finish)
      resolve()
    }

    signal.addEventListener('abort', finish)
  })
  signal.throwIfAborted()
}

/**
 * A model whose requests wait their turn. A new Kimi account may send one
 * request at a time and three a minute, but two segments run together. The
 * retries of the SDK are counted, and a provider that says "try again in a
 * second" uses them up in seconds, so this one goes by time. An account
 * without money is no rate limit, and its error comes at once.
 */
export function waitOutRateLimits(
  model: LanguageModel,
  input: ResearchRateLimitInput,
): LanguageModel {
  if (typeof model === 'string') {
    return model
  }

  const { maxWaitMs, onRefused, onRepeated, signal } = input
  let refusedAt: number | null = null

  return wrapLanguageModel({
    model,
    middleware: {
      specificationVersion: 'v4',
      wrapStream: async ({ doStream }) => {
        for (let attempt = 0; ; attempt += 1) {
          try {
            const result = await doStream()

            refusedAt = null

            return result
          } catch (exception) {
            if (signal.aborted || !isRateLimit(exception)) {
              throw exception
            }

            onRefused()
            refusedAt ??= Date.now()

            const delayMs = DELAYS_MS[Math.min(attempt, DELAYS_MS.length - 1)]!
              * (1 + Math.random() * JITTER)

            if (Date.now() + delayMs > refusedAt + maxWaitMs) {
              throw exception
            }

            await wait(delayMs, signal)
            onRepeated()
          }
        }
      },
    },
  })
}
