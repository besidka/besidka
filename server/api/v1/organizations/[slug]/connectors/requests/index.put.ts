import { defineEventHandler } from 'nuxt/server'
import { z } from 'zod'
import {
  logOrganizationConnectorChange,
  readConnectorChangeBody,
} from '~~/server/utils/organizations/connector-request'
import { openOrganizationPolicyChange } from '~~/server/utils/organizations/policy-request'
import {
  setConnectorRequestsOn,
} from '~~/server/utils/organizations/requested-connectors'

const bodySchema = z.strictObject({ areRequestsOn: z.boolean() })

/** Whether members can ask for connectors. Open requests stay. */
export default defineEventHandler(async (event) => {
  const change = await openOrganizationPolicyChange(event)
  const { areRequestsOn } = await readConnectorChangeBody(event, bodySchema)

  await setConnectorRequestsOn(useDb(), change, areRequestsOn)
  logOrganizationConnectorChange(
    event,
    change,
    areRequestsOn ? 'requests-on' : 'requests-off',
  )

  return { areRequestsOn }
})
