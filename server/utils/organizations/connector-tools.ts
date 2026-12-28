import type { OrganizationConnectorToolItem } from '#shared/types/organization-connectors.d'
import type { ConnectorToolsReview } from '#shared/types/connectors.d'
import type { ConnectorHeaderCredential } from '#shared/utils/connectors-auth'
import type { ConnectorRecord } from '~~/server/utils/connectors/store'
import type { ConnectorToolDefinition } from '~~/server/utils/connectors/tool-definitions'
import type { ConnectorToolDefinitions } from '~~/server/utils/connectors/tool-review'
import type { LoggerLike } from '~~/server/utils/files/logger'
import type { SavedAccount } from '~~/server/utils/organizations/connector-account'
import type {
  OrganizationConnectorRow,
  OrganizationToolRow,
} from '~~/server/utils/organizations/connector-store'
import { createError } from 'evlog'
import { classifyConnectorCallError } from '~~/server/utils/connectors/call-errors'
import {
  connectorErrorCodeOf,
  createConnectorError,
  isConnectorErrorCode,
} from '~~/server/utils/connectors/errors'
import {
  probeConnectorServer,
  verifyConnectorCredentialHeader,
} from '~~/server/utils/connectors/oauth-metadata'
import {
  listToolsAnonymously,
  listToolsWithHeader,
} from '~~/server/utils/connectors/registry-probe'
import {
  findOrganizationConnection,
  organizationOf,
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
  createConnectorGate,
} from '~~/server/utils/organizations/connector-rules'
import {
  readListedGateway,
} from '~~/server/utils/organizations/connector-gateway'
import {
  readSavedAccount,
  settleAccount,
} from '~~/server/utils/organizations/connector-account'
import {
  clearUnreviewedTools,
  listOrganizationConnectorTools,
} from '~~/server/utils/organizations/connector-store'

/**
 * The tools of a listed connector for the review of an owner or admin
 * (BES-817). The list comes with the key that everybody uses (BES-822), else
 * from the sign-in of the person who reviews, or from the server itself when
 * it needs no sign-in.
 */

type DbClient = ReturnType<typeof useDb>

const HTTP_UNAUTHORIZED = 401
/** A sign-in would not help against these. */
const SERVER_PROBLEM_CODES: ReadonlySet<string> = new Set([
  'CONNECTOR_GATEWAY_REFUSED',
  'CONNECTOR_NOT_PUBLIC',
])

function createConnectionMissingError(title: string) {
  return createError({
    message: `Sign in to ${title} to see its tools`,
    status: 409,
    code: 'ORGANIZATION_CONNECTOR_NOT_CONNECTED',
    why: 'The server lists its tools only after a sign-in.',
    fix: 'Sign in to it with your own account, and come back.',
  })
}

/**
 * The tools that the service lists for this key, saved or not. The answer of
 * the service is only logged by its code, because it could repeat the key.
 */
export async function listAccountTools(
  db: DbClient,
  connector: OrganizationConnectorRow,
  header: ConnectorHeaderCredential,
  logger: LoggerLike,
): Promise<ConnectorToolDefinition[]> {
  const url = await useDecryptText(connector.urlEncrypted)
  const gateway = await readListedGateway(db, connector)

  try {
    await verifyConnectorCredentialHeader(url, header, logger, gateway)

    return await listToolsWithHeader(url, header, logger, gateway)
  } catch (exception) {
    const isRejected = classifyConnectorCallError(exception).httpStatus
      === HTTP_UNAUTHORIZED
    const code = isRejected
      ? 'CONNECTOR_CREDENTIALS_REJECTED'
      : connectorErrorCodeOf(exception, 'CONNECTOR_UNREACHABLE')

    logger.set({ attributes: { organizationConnectorAccount: { code } } })

    throw createConnectorError(isConnectorErrorCode(code)
      ? code
      : 'CONNECTOR_UNREACHABLE')
  }
}

async function loadAccountToolDefinitions(
  { db, connector, logger }: OrganizationToolsInput,
  { header, generation }: SavedAccount,
): Promise<ConnectorToolDefinitions> {
  const account = { connectorId: connector.id, generation }

  try {
    const definitions = await listAccountTools(
      db,
      connector,
      header,
      logger,
    )

    await settleAccount(db, account, true, logger)

    return { definitions, hashes: await hashToolDefinitions(definitions) }
  } catch (exception) {
    const code = connectorErrorCodeOf(exception, 'CONNECTOR_UNREACHABLE')

    if (code !== 'CONNECTOR_CREDENTIALS_REJECTED') {
      throw exception
    }

    await settleAccount(db, account, false, logger)

    throw createConnectorError('CONNECTOR_ACCOUNT_REJECTED')
  }
}

/** The sign-in of this person to the listed connector, when it works. */
async function findOwnConnection(
  db: DbClient,
  userId: number,
  connector: OrganizationConnectorRow,
): Promise<ConnectorRecord | null> {
  const own = await findOrganizationConnection(db, userId, {
    organizationId: connector.organizationId,
    organizationConnectorId: connector.id,
  })

  return own?.status === 'ready' || own?.status === 'drifted' ? own : null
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
  const account = await readSavedAccount(db, connector)

  if (account) {
    return await loadAccountToolDefinitions(input, account)
  }

  const own = await findOwnConnection(db, userId, connector)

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
  const gateway = await readListedGateway(db, connector)
  let definitions: ConnectorToolDefinition[]

  try {
    const { status, isGatewayRefusal } = await probeConnectorServer(
      url,
      logger,
      {},
      gateway,
    )

    if (isGatewayRefusal) {
      throw createConnectorError('CONNECTOR_GATEWAY_REFUSED')
    }

    if (status < 200 || status >= 300) {
      throw createConnectionMissingError(connector.title)
    }

    definitions = await listToolsAnonymously(url, logger, gateway)
  } catch (exception) {
    const code = connectorErrorCodeOf(exception, 'CONNECTOR_UNREACHABLE')

    logger.set({
      attributes: {
        organizationConnectorTools: {
          code,
          ...exceptionSummary(exception),
        },
      },
    })

    throw SERVER_PROBLEM_CODES.has(code)
      ? exception
      : createConnectionMissingError(connector.title)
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

/**
 * The tools of the connection of a member, without those that the
 * organization turned off or did not review yet. A tool that always asks in
 * the organization cannot be set to "Always allow".
 */
export async function applyOrganizationToolRules(
  input: {
    db: DbClient
    userId: number
    connector: ConnectorRecord
    logger: LoggerLike
  },
  { review, hashes }: {
    review: ConnectorToolsReview
    hashes: ReadonlyMap<string, string>
  },
): Promise<ConnectorToolsReview> {
  const organization = organizationOf(input.connector)

  if (!organization) {
    return review
  }

  const gate = await createConnectorGate(input.db, {
    organizationId: organization.organizationId,
    userId: input.userId,
    connectorIds: [input.connector.id],
    logger: input.logger,
  })
  const tools = review.tools.flatMap((tool) => {
    const rule = gate.judgeTool(input.connector.id, {
      name: tool.name,
      definitionHash: hashes.get(tool.name)!,
    })

    if (rule === 'off' || rule === 'unreviewed') {
      return []
    }

    return rule === 'ask' && tool.mode === 'allow'
      ? [{ ...tool, mode: 'ask' as const, canAlwaysAllow: false }]
      : [{ ...tool, canAlwaysAllow: tool.canAlwaysAllow && rule !== 'ask' }]
  })

  return {
    ...review,
    tools,
    removed: [],
    counts: {
      ...review.counts,
      total: tools.length,
      enabled: tools.filter(tool => tool.enabled).length,
    },
    organization: {
      name: gate.organizationName,
      offTools: review.tools.length - tools.length,
    },
  }
}
