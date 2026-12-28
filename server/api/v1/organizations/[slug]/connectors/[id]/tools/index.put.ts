import { createError } from 'evlog'
import { defineEventHandler } from 'nuxt/server'
import { z } from 'zod'
import {
  CONNECTOR_LISTED_TOOLS_MAX,
  CONNECTOR_REMOTE_TOOL_NAME_MAX_LENGTH,
} from '#shared/utils/connectors-policy'
import {
  MAX_ORGANIZATION_CONNECTOR_TOOLS,
  ORGANIZATION_TOOL_RULES,
} from '#shared/utils/organization-connectors'
import { exceptionSummary } from '~~/server/utils/evlog-attributes'
import { requireFeature } from '~~/server/utils/features/guards'
import { useRequestLogger } from '~~/server/utils/logging/request-logger'
import {
  logOrganizationConnectorChange,
  openOrganizationConnectorChange,
  readConnectorChangeBody,
} from '~~/server/utils/organizations/connector-request'
import {
  getToolsAction,
  saveOrganizationConnectorTools,
} from '~~/server/utils/organizations/connector-store'
import {
  loadOrganizationToolItems,
} from '~~/server/utils/organizations/connector-tools'

const bodySchema = z.strictObject({
  tools: z.array(z.strictObject({
    name: z.string().min(1).max(CONNECTOR_REMOTE_TOOL_NAME_MAX_LENGTH),
    definitionHash: z.string().regex(/^[0-9a-f]{64}$/),
    rule: z.enum(ORGANIZATION_TOOL_RULES),
  })).min(1).max(CONNECTOR_LISTED_TOOLS_MAX).refine((tools) => {
    return new Set(tools.map(({ name }) => name)).size === tools.length
  }, 'A tool is on the list twice'),
})

/**
 * Saves the rule of one or more tools. The hash says which definition the
 * page showed, so a tool that changed in the meantime stays off. When the
 * badge "Tools to review" is on, the tools are read again to see if one still
 * waits. The rules are saved also when that fails.
 */
export default defineEventHandler(async (event) => {
  const { change, connector } = await openOrganizationConnectorChange(event)
  const { tools } = await readConnectorChangeBody(event, bodySchema)

  if (!await saveOrganizationConnectorTools(
    useDb(),
    change,
    connector,
    tools,
  )) {
    throw createError({
      message: 'This connector has too many tools',
      status: 409,
      why: `Rules are saved for ${MAX_ORGANIZATION_CONNECTOR_TOOLS} tools.`,
      fix: 'Delete the connector from the list and add it again.',
    })
  }

  logOrganizationConnectorChange(event, change, getToolsAction(tools), {
    connectorId: connector.id,
    host: connector.host,
    tools: tools.length,
  })

  if (connector.unreviewedSeenAt) {
    const logger = useRequestLogger(event)

    try {
      await requireFeature(event, 'connectors', null)
      await loadOrganizationToolItems({
        db: useDb(),
        userId: change.actorUserId,
        connector,
        logger,
      })
    } catch (exception) {
      logger.set({
        attributes: {
          organizationConnectorTools: {
            reviewCheck: exceptionSummary(exception),
          },
        },
      })
    }
  }

  return { success: true }
})
