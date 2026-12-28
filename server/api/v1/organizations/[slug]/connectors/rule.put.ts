import { defineEventHandler } from 'nuxt/server'
import { z } from 'zod'
import {
  ORGANIZATION_CONNECTOR_RULES,
} from '#shared/utils/organization-connectors'
import {
  logOrganizationConnectorChange,
  readConnectorChangeBody,
} from '~~/server/utils/organizations/connector-request'
import {
  setOrganizationConnectorRule,
} from '~~/server/utils/organizations/connector-store'
import { openOrganizationPolicyChange } from '~~/server/utils/organizations/policy-request'

const bodySchema = z.strictObject({
  rule: z.enum(ORGANIZATION_CONNECTOR_RULES),
})

/** Only the connectors on the list, or everything except blocked hosts. */
export default defineEventHandler(async (event) => {
  const change = await openOrganizationPolicyChange(event)
  const { rule } = await readConnectorChangeBody(event, bodySchema)

  await setOrganizationConnectorRule(useDb(), change, rule)
  logOrganizationConnectorChange(
    event,
    change,
    rule === 'open' ? 'rule-open' : 'rule-listed',
  )

  return { rule }
})
