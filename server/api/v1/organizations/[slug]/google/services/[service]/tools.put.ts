import { createError } from 'evlog'
import { defineEventHandler } from 'nuxt/server'
import { z } from 'zod'
import { ORGANIZATION_TOOL_RULES } from '#shared/utils/organization-connectors'
import { ORGANIZATION_GOOGLE_TOOLS } from '#shared/utils/organization-google'
import {
  logOrganizationConnectorChange,
  readConnectorChangeBody,
} from '~~/server/utils/organizations/connector-request'
import { getToolsAction } from '~~/server/utils/organizations/connector-store'
import {
  saveOrganizationGoogleToolRules,
} from '~~/server/utils/organizations/google-client'
import {
  createNoGoogleClientError,
  openOrganizationGoogleServiceChange,
} from '~~/server/utils/organizations/google-request'

const TOOL_NAME_MAX_LENGTH = 100

const bodySchema = z.strictObject({
  tools: z.array(z.strictObject({
    name: z.string().min(1).max(TOOL_NAME_MAX_LENGTH),
    rule: z.enum(ORGANIZATION_TOOL_RULES),
  })).min(1).max(ORGANIZATION_GOOGLE_TOOLS.length).refine((tools) => {
    return new Set(tools.map(({ name }) => name)).size === tools.length
  }, 'A tool is on the list twice'),
})

/** Saves the rule of one or more tools of a service. */
export default defineEventHandler(async (event) => {
  const { change, service } = await openOrganizationGoogleServiceChange(event)
  const { tools } = await readConnectorChangeBody(event, bodySchema)
  const isOfService = tools.every(({ name }) => {
    return ORGANIZATION_GOOGLE_TOOLS.some((tool) => {
      return tool.name === name && tool.service === service
    })
  })

  if (!isOfService) {
    throw createError({
      message: 'This service has no such tool',
      status: 400,
      fix: 'Reload the page.',
    })
  }

  if (!await saveOrganizationGoogleToolRules(
    useDb(),
    change,
    service,
    tools,
  )) {
    throw createNoGoogleClientError()
  }

  logOrganizationConnectorChange(event, change, getToolsAction(tools), {
    subject: `google-${service}`,
    feature: `google-${service}`,
    tools: tools.length,
  })

  return { success: true }
})
