import { defineEventHandler } from 'nuxt/server'
import { runOnceAfterInit } from '~~/server/utils/auth-instance'
import { resolveAuthRequest } from '~~/server/utils/auth-request'

export default defineEventHandler((event) => {
  return runOnceAfterInit(
    () => useServerAuth().$context,
    () => useServerAuth().handler(resolveAuthRequest(event)),
    () => dropServerAuth(),
  )
})
