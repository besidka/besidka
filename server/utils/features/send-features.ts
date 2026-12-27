import type { RequestEvent } from 'nuxt/server'
import type { FeatureKey } from '#shared/utils/features/registry'
import type { LoggerLike } from '~~/server/utils/files/logger'
import { evaluateFeatureForEvent } from '~~/server/utils/features/context'
import type { SpaceId } from '~~/server/utils/spaces/filters'
import { exceptionMessage } from '~~/server/utils/evlog-attributes'

export interface SendFeatures {
  isFeatureActive: (flag: FeatureKey) => boolean
}

/**
 * Evaluates the flags a chat send needs once, through the request's
 * memoized feature context, and returns a synchronous lookup for the tool
 * factories. It fails closed: when the evaluation throws, every flag is off
 * and the send goes on without the gated tools. `recordExposure: false` is
 * for a route that only reads, such as a list, so loading a page records no
 * exposure. `spaceId` is the space of the chat.
 */
export async function resolveSendFeatures(
  event: Pick<RequestEvent, 'context'>,
  flags: readonly FeatureKey[],
  spaceId: SpaceId,
  logger: LoggerLike,
  options: { recordExposure?: boolean } = {},
): Promise<SendFeatures> {
  const active = new Set<FeatureKey>()

  try {
    for (const flag of flags) {
      const resolution = await evaluateFeatureForEvent(
        event,
        flag,
        spaceId,
        options,
      )

      if (resolution.active) {
        active.add(flag)
      }
    }
  } catch (exception) {
    active.clear()
    logger.set({
      attributes: {
        sendFeatures: {
          error: exceptionMessage(exception),
        },
      },
    })
  }

  return {
    isFeatureActive: (flag) => {
      return active.has(flag)
    },
  }
}
