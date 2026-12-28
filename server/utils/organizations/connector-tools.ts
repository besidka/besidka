import type { OrganizationConnectorToolItem } from '#shared/types/organization-connectors.d'
import type { ConnectorToolDefinition } from '~~/server/utils/connectors/tool-definitions'
import type { ConnectorToolDefinitions } from '~~/server/utils/connectors/tool-review'
import type { LoggerLike } from '~~/server/utils/files/logger'
import type {
  OrganizationConnectorRow,
  OrganizationToolRow,
} from '~~/server/utils/organizations/connector-store'
import { createError } from 'evlog'
import { connectorErrorCodeOf } from '~~/server/utils/connectors/errors'
import { probeConnectorServer } from '~~/server/utils/connectors/oauth-metadata'
import { listToolsAnonymously } from '~~/server/utils/connectors/registry-probe'
import {
  getConnector,
  listConnectorUrls,
} from '~~/server/utils/connectors/store'
import {
  hashToolDefinitions,
  isConnectorToolDefaultAllowed,
  isDefinitionAutoRunnable,
} from '~~/server/utils/connectors/tool-definitions'
import {
  isConnectorToolAlwaysAsk,
  loadConnectorToolDefinitions,
} from '~~/server/utils/connectors/tool-review'
import { exceptionSummary } from '~~/server/utils/evlog-attributes'
import {
  hashConnectorAddress,
} from '~~/server/utils/organizations/connector-address'
import {
  clearUnreviewedTools,
  listOrganizationConnectorTools,
} from '~~/server/utils/organizations/connector-store'

/**
 * The tools of a listed connector for the review of an owner or admin
 * (BES-817). The organization has no connection of its own yet, so the list
 * comes from the connection of the person who reviews, or from the server
 * itself when it needs no sign-in.
 */

type DbClient = ReturnType<typeof useDb>

function createConnectionMissingError(title: string) {
  return createError({
    message: `Connect ${title} to see its tools`,
    status: 409,
    code: 'ORGANIZATION_CONNECTOR_NOT_CONNECTED',
    why: 'The server lists its tools only after a sign-in.',
    fix: 'Add this address to your own connectors, connect it, and come '
      + 'back.',
  })
}

/** The connector of this person with exactly the address of the list. */
async function findOwnConnector(
  db: DbClient,
  userId: number,
  connector: OrganizationConnectorRow,
) {
  for (const { id, url, isConnected } of await listConnectorUrls(db, userId)) {
    if (!isConnected) {
      continue
    }

    const addressHash = await hashConnectorAddress(
      connector.organizationId,
      url,
    )

    if (addressHash !== connector.addressHash) {
      continue
    }

    const own = await getConnector(db, userId, id)

    return own?.status === 'ready' || own?.status === 'drifted' ? own : null
  }

  return null
}

interface OrganizationToolsInput {
  db: DbClient
  userId: number
  connector: OrganizationConnectorRow
  logger: LoggerLike
}

async function loadOrganizationToolDefinitions(
  input: OrganizationToolsInput,
): Promise<ConnectorToolDefinitions> {
  const { db, userId, connector, logger } = input
  const own = await findOwnConnector(db, userId, connector)

  if (own) {
    return await loadConnectorToolDefinitions({
      db,
      kv: useKV(),
      userId,
      connector: own,
      logger,
    })
  }

  const url = await useDecryptText(connector.urlEncrypted)
  let definitions: ConnectorToolDefinition[]

  try {
    const { status } = await probeConnectorServer(url, logger)

    if (status < 200 || status >= 300) {
      throw createConnectionMissingError(connector.title)
    }

    definitions = await listToolsAnonymously(url, logger)
  } catch (exception) {
    logger.set({
      attributes: {
        organizationConnectorTools: {
          code: connectorErrorCodeOf(exception, 'CONNECTOR_UNREACHABLE'),
          ...exceptionSummary(exception),
        },
      },
    })

    throw createConnectionMissingError(connector.title)
  }

  return { definitions, hashes: await hashToolDefinitions(definitions) }
}

/**
 * Plain reads run as the member has set them, everything else asks. A tool
 * that changed keeps a stricter rule from before.
 */
function suggestRule(
  definition: ConnectorToolDefinition,
  saved: OrganizationToolRow | undefined,
): OrganizationConnectorToolItem['suggestedRule'] {
  if (saved && saved.rule !== 'allow') {
    return saved.rule
  }

  return isConnectorToolDefaultAllowed(definition) ? 'allow' : 'ask'
}

function toOrganizationToolItems(
  { definitions, hashes }: ConnectorToolDefinitions,
  savedTools: readonly OrganizationToolRow[],
): OrganizationConnectorToolItem[] {
  const savedByName = new Map(savedTools.map(tool => [tool.toolName, tool]))

  return definitions.map((definition) => {
    const saved = savedByName.get(definition.name)
    const definitionHash = hashes.get(definition.name)!
    const change = !saved
      ? 'new'
      : saved.definitionHash === definitionHash ? 'none' : 'changed'

    return {
      name: definition.name,
      title: definition.title ?? null,
      description: definition.description,
      isReadOnly: isDefinitionAutoRunnable(definition),
      isDestructive: isConnectorToolAlwaysAsk(definition),
      change,
      rule: change === 'none' ? saved!.rule : 'off',
      suggestedRule: suggestRule(definition, saved),
      definitionHash,
    }
  })
}

/** Also takes the badge away once no tool waits for a review. */
export async function loadOrganizationToolItems(
  input: OrganizationToolsInput,
): Promise<OrganizationConnectorToolItem[]> {
  const { db, connector } = input
  const tools = toOrganizationToolItems(
    await loadOrganizationToolDefinitions(input),
    await listOrganizationConnectorTools(db, connector),
  )

  if (
    connector.unreviewedSeenAt
    && tools.every(({ change }) => change === 'none')
  ) {
    await clearUnreviewedTools(db, connector)
  }

  return tools
}
