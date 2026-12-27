import { createError } from 'evlog'
import { defineEventHandler, readValidatedBody } from 'nuxt/server'
import { z } from 'zod'
import { getFeatureDefinition } from '#shared/utils/features/registry'
import { GOOGLE_BYO_CLIENT_REMOVING_FLAGS } from '#shared/utils/google-byo'
import { exceptionSummary } from '~~/server/utils/evlog-attributes'
import {
  assertSameOriginAdminRequest,
  readAdminFlagParam,
} from '~~/server/utils/features/admin-request'
import {
  evaluateFeatureForEvent,
  useFeatureContext,
} from '~~/server/utils/features/context'
import {
  isFeatureActive,
  isFeatureToggledOn,
  loadUserFeatureState,
} from '~~/server/utils/features/evaluate'
import { createFeatureUnavailableError } from '~~/server/utils/features/guards'
import { setFeatureOptIn } from '~~/server/utils/features/opt-ins'
import { removeGoogleByoClient } from '~~/server/utils/google/connection'
import { useRequestLogger } from '~~/server/utils/logging/request-logger'

const optInBodySchema = z.object({
  optedIn: z.boolean(),
})

export default defineEventHandler(async (event) => {
  assertNotCrossSiteRequest(event)
  assertSameOriginAdminRequest(event)

  const featureContext = await useFeatureContext(event)
  const userId = featureContext.userId

  if (userId === null) {
    return useUnauthorizedError()
  }

  const flag = readAdminFlagParam(event)
  const body = await readValidatedBody(event, optInBodySchema.safeParse)

  if (body.error) {
    throw createError({
      message: 'Invalid request body',
      status: 400,
      why: body.error.message,
    })
  }

  const definition = getFeatureDefinition(flag)
  const resolution = await evaluateFeatureForEvent(event, flag, null, {
    recordExposure: false,
  })

  if (!definition?.exposeToClient || !resolution.value) {
    throw createFeatureUnavailableError()
  }

  const db = useDb()
  const logger = useRequestLogger(event)

  if (
    !body.data.optedIn
    && GOOGLE_BYO_CLIENT_REMOVING_FLAGS.includes(flag)
  ) {
    try {
      await removeGoogleByoClient({ db, userId, logger })
    } catch (exception) {
      logger.set({
        attributes: {
          google: {
            byoClient: 'removal-failed',
            ...exceptionSummary(exception),
          },
        },
      })

      throw createError({
        message: 'Your own Google client could not be removed',
        status: 503,
        why: 'Removing the saved client or ending its Google connection did '
          + 'not finish, so the feature stays on',
        fix: 'Turn it off again to finish removing your own Google client',
      })
    }
  }

  await setFeatureOptIn({ db, userId, logger }, flag, body.data.optedIn)

  const userState = await loadUserFeatureState(db, userId)

  return {
    flag,
    optedIn: isFeatureToggledOn(definition, userState?.optIns[flag]),
    active: isFeatureActive(flag, resolution, userState, null),
  }
})
