import { defineEventHandler } from 'nuxt/server'
import { runOnceAfterInit } from '~~/server/utils/auth-instance'
import { describeAuthCallbackOutcome } from '~~/server/utils/auth-logging'
import { resolveAuthRequest } from '~~/server/utils/auth-request'
import { resolveServerLogger } from '~~/server/utils/files/logger'

export default defineEventHandler(async (event) => {
  const request = resolveAuthRequest(event)
  const response = await runOnceAfterInit(
    () => useServerAuth().$context,
    () => useServerAuth().handler(request),
    () => dropServerAuth(),
  )
  const callbackOutcome = describeAuthCallbackOutcome(request.url, response)

  if (callbackOutcome) {
    resolveServerLogger().set({
      attributes: { authCallback: callbackOutcome },
    })
  }

  return response
})
