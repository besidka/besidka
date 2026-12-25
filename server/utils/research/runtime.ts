import type { RequestEvent } from 'nuxt/server'
import type { VapidKeys } from '~~/server/utils/push'

type WaitUntilContext = {
  cloudflare?: {
    context?: {
      waitUntil?: (promise: Promise<unknown>) => void
    }
  }
}

export interface ResearchRuntime {
  vapid: VapidKeys
  waitUntil?: (promise: Promise<unknown>) => void
}

/** What a request needs to finish a run: push keys and `waitUntil`. */
export function readResearchRuntime(
  event: Pick<RequestEvent, 'context'>,
): ResearchRuntime {
  const context = (event.context as WaitUntilContext | undefined)
    ?.cloudflare
    ?.context
  const config = useRuntimeConfig()

  return {
    vapid: {
      subject: buildVapidSubject(config.vapidSubject),
      publicKey: config.public.vapidPublicKey || undefined,
      privateKey: config.vapidPrivateKey || undefined,
    },
    waitUntil: context?.waitUntil?.bind(context),
  }
}
