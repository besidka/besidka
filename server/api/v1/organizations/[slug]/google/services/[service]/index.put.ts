import { defineEventHandler } from 'nuxt/server'
import { z } from 'zod'
import {
  logOrganizationConnectorChange,
  readConnectorChangeBody,
} from '~~/server/utils/organizations/connector-request'
import {
  setOrganizationGoogleService,
} from '~~/server/utils/organizations/google-client'
import {
  createNoGoogleClientError,
  openOrganizationGoogleServiceChange,
} from '~~/server/utils/organizations/google-request'

const bodySchema = z.strictObject({ isOn: z.boolean() })

/** Turns Drive, Gmail or Calendar on or off for everybody. */
export default defineEventHandler(async (event) => {
  const { change, service } = await openOrganizationGoogleServiceChange(event)
  const { isOn } = await readConnectorChangeBody(event, bodySchema)

  if (!await setOrganizationGoogleService(useDb(), change, service, isOn)) {
    throw createNoGoogleClientError()
  }

  logOrganizationConnectorChange(
    event,
    change,
    isOn ? 'connector-on' : 'connector-off',
    { subject: `google-${service}`, feature: `google-${service}` },
  )

  return { success: true }
})
