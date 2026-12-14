import { defineEventHandler } from 'nuxt/server'
import { useRequestLogger } from '~~/server/utils/logging/request-logger'
import {
  enforceProfileAvatarRateLimit,
} from '~~/server/utils/profile-avatar/rate-limit'
import { deleteProfileAvatar } from '~~/server/utils/profile-avatar/store'

export default defineEventHandler(async (event) => {
  const logger = useRequestLogger(event)
  const session = await useUserSession()

  if (!session) {
    throw useUnauthorizedError()
  }

  const userId = parseInt(session.user.id)

  await enforceProfileAvatarRateLimit(userId, event)
  await deleteProfileAvatar(userId, logger)

  return { image: null }
})
