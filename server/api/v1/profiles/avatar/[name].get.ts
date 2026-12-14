import { createError } from 'evlog'
import { defineEventHandler } from 'nuxt/server'
import {
  buildProfileAvatarPath,
  isProfileAvatarName,
  isProfileAvatarMediaType,
} from '#shared/utils/profile-avatar'
import { getDecodedRouterParams } from '~~/server/utils/http/get-decoded-router-params'
import { applyResponseHeaders } from '~~/server/utils/http/apply-response-headers'
import { readProfileAvatarObject } from '~~/server/utils/profile-avatar/store'

/**
 * Serves the signed-in user's own uploaded photo. Every photo has a new
 * random name, so the browser may keep it for a year. Shared chats read the
 * photo through `/api/v1/shared/<slug>/avatar` instead.
 */
export default defineEventHandler(async (event) => {
  const session = await useUserSession()

  if (!session) {
    throw useUnauthorizedError()
  }

  const { name } = getDecodedRouterParams(event)

  if (!name || !isProfileAvatarName(name)) {
    throw createError({
      message: 'Photo not found',
      status: 404,
    })
  }

  const photo = await readProfileAvatarObject(
    parseInt(session.user.id),
    buildProfileAvatarPath(name),
  )

  if (!photo || !isProfileAvatarMediaType(photo.mediaType)) {
    throw createError({
      message: 'Photo not found',
      status: 404,
    })
  }

  applyResponseHeaders(event, {
    'Content-Type': photo.mediaType,
    'Content-Length': photo.size.toString(),
    'Cache-Control': 'private, max-age=31536000, immutable',
    'X-Content-Type-Options': 'nosniff',
    'Content-Security-Policy': 'default-src \'none\'; sandbox',
    'Vary': 'Cookie',
  })

  return photo.body
})
