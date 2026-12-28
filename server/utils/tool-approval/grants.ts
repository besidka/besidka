import { and, eq } from 'drizzle-orm'
import { createError } from 'evlog'
import type { RequestEvent } from 'nuxt/server'
import { z } from 'zod'
import type {
  ToolApprovalGrantItem,
} from '#shared/types/tool-approval-grants.d'
import {
  SKILL_SCRIPTS_GATE_TOOL_NAME,
  SKILL_SCRIPTS_GRANT_KEY,
} from '#shared/utils/skills/scripts'
import {
  GOOGLE_READ_GRANT_TITLE,
  googleEgressGrantKey,
  isGoogleToolName,
} from '#shared/utils/google-tool-approvals'
import {
  GOOGLE_TOOL_CATALOG,
} from '#shared/utils/google-tool-catalog'
import type { GoogleService } from '#shared/utils/google-tool-catalog'
import * as schema from '~~/server/db/schema'
import { resolveGoogleToolClients } from '~~/server/utils/google/tool-client'
import {
  hasStoredPickedDriveAllow,
  readStoredGoogleToolModes,
  toGoogleToolPermissionModes,
} from '~~/server/utils/google/tool-permissions'
import { buildExposedToolName } from '~~/server/utils/connectors/tool-definitions'
import {
  getConnector,
  listConnectorChatSettings,
  listConnectors,
  listToolSettingsByConnector,
} from '~~/server/utils/connectors/store'
import type { ConnectorRecord } from '~~/server/utils/connectors/store'
import {
  assertConnectorWriteRequest,
  enforceConnectorRateLimit,
} from '~~/server/utils/connectors/route'
import { requireFeature } from '~~/server/utils/features/guards'
import { getDecodedRouterParams } from '~~/server/utils/http/get-decoded-router-params'
import { useRequestLogger } from '~~/server/utils/logging/request-logger'
import { decodePublicId } from '~~/server/utils/custom-db-types'
import { isInReachableSpace } from '~~/server/utils/spaces/filters'

type DbClient = ReturnType<typeof useDb>

interface ToolSettingRow {
  toolName: string
  definitionHash: string
  approval: string
  approvedDefinitionHash: string | null
}

function grantItem(
  scope: ToolApprovalGrantItem['scope'],
  connector: ConnectorRecord,
  toolName: string,
): ToolApprovalGrantItem {
  return {
    scope,
    connectorId: connector.id,
    connectorTitle: connector.title || connector.slug,
    toolName,
  }
}

function grantHashMatches(
  alwaysAllowTools: Record<string, string>,
  key: string,
  definitionHash: string,
): boolean {
  return Object.hasOwn(alwaysAllowTools, key)
    && alwaysAllowTools[key] === definitionHash
}

/**
 * The "Allow in this chat" grants of one connector, and its Google egress
 * grants (Allow in this chat on a "content from Google may be sent" prompt,
 * `source: 'google-egress'`), each only while its hash still matches.
 */
async function chatGrantItems(
  connector: ConnectorRecord,
  settings: readonly ToolSettingRow[],
  alwaysAllowTools: Record<string, string>,
): Promise<ToolApprovalGrantItem[]> {
  const items: ToolApprovalGrantItem[] = []

  for (const setting of settings) {
    const exposedName = await buildExposedToolName(
      connector.slug,
      setting.toolName,
    )

    if (grantHashMatches(
      alwaysAllowTools,
      exposedName,
      setting.definitionHash,
    )) {
      items.push(grantItem('chat', connector, setting.toolName))
    }

    if (grantHashMatches(
      alwaysAllowTools,
      googleEgressGrantKey(exposedName),
      setting.definitionHash,
    )) {
      items.push({
        ...grantItem('chat', connector, setting.toolName),
        source: 'google-egress',
      })
    }
  }

  return items
}

/**
 * The Google tools allowed in this chat (`google__` keys of the chat's
 * Besidka settings). The hash is not checked here: the Google tools that
 * would check it do not exist yet, and listing a grant that no longer
 * matches only shows the user something Reset clears.
 */
function googleGrantItems(
  alwaysAllowTools: Record<string, string>,
): ToolApprovalGrantItem[] {
  return Object.keys(alwaysAllowTools)
    .filter(key => isGoogleToolName(key))
    .map((toolName) => {
      return {
        scope: 'chat',
        connectorId: '',
        connectorTitle: GOOGLE_READ_GRANT_TITLE,
        toolName,
        source: 'google',
      }
    })
}

function alwaysGrantItems(
  connector: ConnectorRecord,
  settings: readonly ToolSettingRow[],
): ToolApprovalGrantItem[] {
  return settings
    .filter((setting) => {
      return setting.approval === 'always'
        && setting.approvedDefinitionHash === setting.definitionHash
    })
    .map(setting => grantItem('always', connector, setting.toolName))
}

function besidkaGrantItem(
  scope: ToolApprovalGrantItem['scope'],
  toolName: string,
): ToolApprovalGrantItem {
  return {
    scope,
    connectorId: '',
    connectorTitle: 'Besidka',
    toolName,
    source: 'besidka',
  }
}

/**
 * The Besidka approvals that apply in this chat: its "Allow in this chat"
 * grants whose registry hash still matches, and, while the chat's Besidka
 * row is on, every tool set to Always allow. Registry names only.
 */
async function listBesidkaGrantItems(
  db: DbClient,
  userId: number,
  chatPublicId: string,
): Promise<ToolApprovalGrantItem[]> {
  const { readBesidkaChatSettings } = await import(
    '~~/server/utils/besidka-tools/chat-settings'
  )
  const permissions = await import(
    '~~/server/utils/besidka-tools/permissions'
  )
  const { listChatExposedBesidkaTools } = await import(
    '~~/server/utils/besidka-tools/registry'
  )
  const { hashBesidkaChatTool, toBesidkaChatToolName } = await import(
    '~~/server/utils/besidka-tools/chat-adapter'
  )
  const [settings, modes] = await Promise.all([
    readBesidkaChatSettings(db, userId, chatPublicId),
    permissions.loadBesidkaToolPermissionModes(userId, db),
  ])
  const items: ToolApprovalGrantItem[] = []

  for (const besidkaTool of listChatExposedBesidkaTools()) {
    const exposedName = toBesidkaChatToolName(besidkaTool.name)
    const chatHash = Object.hasOwn(settings.alwaysAllowTools, exposedName)
      ? settings.alwaysAllowTools[exposedName]
      : null

    if (
      chatHash
      && chatHash === await hashBesidkaChatTool(besidkaTool)
    ) {
      items.push(besidkaGrantItem('chat', besidkaTool.name))
    }

    if (
      settings.enabled
      && permissions.pickBesidkaPermissionMode(besidkaTool.name, modes)
      === 'allow'
    ) {
      items.push(besidkaGrantItem('always', besidkaTool.name))
    }
  }

  const scriptsHash = Object.hasOwn(
    settings.alwaysAllowTools,
    SKILL_SCRIPTS_GRANT_KEY,
  )
    ? settings.alwaysAllowTools[SKILL_SCRIPTS_GRANT_KEY]
    : null

  if (scriptsHash) {
    items.push({
      scope: 'chat',
      connectorId: '',
      connectorTitle: 'Skill scripts',
      toolName: SKILL_SCRIPTS_GATE_TOOL_NAME,
      source: 'besidka',
    })
  }

  return [
    ...items,
    ...googleGrantItems(settings.alwaysAllowTools),
    ...await googleAlwaysGrantItems(db, userId, settings.googleServicesOff),
  ]
}

/**
 * The Google tools the user set to Always allow (`google__` rows of
 * `besidka_tool_permissions` that read as `allow`), except those of a service
 * switched off in this chat, which never run here. A stored "allow" of a
 * picked-file Drive tool counts only while the own client runs it
 * (`resolveGoogleToolClients`, resolved only when such a row exists), so an
 * allow the send ignores is not listed. The panel links each to its Google
 * entry on Connectors, where the setting lives.
 */
async function googleAlwaysGrantItems(
  db: DbClient,
  userId: number,
  servicesOff: readonly GoogleService[],
): Promise<ToolApprovalGrantItem[]> {
  const stored = await readStoredGoogleToolModes(userId, db)
  const clients = hasStoredPickedDriveAllow(stored)
    ? await resolveGoogleToolClients({ db, userId })
    : undefined
  const modes = toGoogleToolPermissionModes(stored, clients)

  return GOOGLE_TOOL_CATALOG
    .filter((tool) => {
      return modes.get(tool.name) === 'allow'
        && !servicesOff.includes(tool.service)
    })
    .map((tool) => {
      return {
        scope: 'always',
        connectorId: '',
        connectorTitle: GOOGLE_READ_GRANT_TITLE,
        toolName: tool.name,
        source: 'google',
      }
    })
}

/**
 * The approvals the user gave that still apply in this chat: "Allow in this
 * chat" grants of this chat, and "Always allow" grants of the connectors
 * this chat has on, then the Besidka ones (`listBesidkaGrantItems`). A
 * grant whose stored hash no longer matches the tool's reviewed definition,
 * or on a tool whose name now makes it always-ask, is left out, because the
 * send ignores it too. Only names leave the server, never hashes.
 */
export async function listChatToolApprovalGrants(
  db: DbClient,
  userId: number,
  chatPublicId: string,
  organizationId: number | null,
): Promise<ToolApprovalGrantItem[]> {
  const [connectorItems, besidkaItems] = await Promise.all([
    listConnectorGrantItems(db, userId, chatPublicId, organizationId),
    listBesidkaGrantItems(db, userId, chatPublicId),
  ])

  return [...connectorItems, ...besidkaItems]
}

/**
 * The connector half of `listChatToolApprovalGrants`: "Allow in this chat"
 * grants of this chat, then "Always allow" grants of its connectors that are
 * on.
 */
async function listConnectorGrantItems(
  db: DbClient,
  userId: number,
  chatPublicId: string,
  organizationId: number | null,
): Promise<ToolApprovalGrantItem[]> {
  const chatSettings = await listConnectorChatSettings(
    db,
    userId,
    chatPublicId,
  )

  if (chatSettings.length === 0) {
    return []
  }

  const [connectorRows, toolSettings] = await Promise.all([
    listConnectors(db, userId, organizationId),
    listToolSettingsByConnector(
      db,
      userId,
      chatSettings.map(chatSetting => chatSetting.connectorId),
    ),
  ])
  const connectors = new Map(connectorRows.map((connector) => {
    return [connector.id, connector]
  }))
  const items: ToolApprovalGrantItem[] = []

  for (const chatSetting of chatSettings) {
    const connector = connectors.get(chatSetting.connectorId)
    const alwaysAllowTools = chatSetting.alwaysAllowTools ?? {}
    const hasChatGrants = Object.keys(alwaysAllowTools).length > 0

    if (!connector || (!chatSetting.enabled && !hasChatGrants)) {
      continue
    }

    const settings = toolSettings.get(connector.id) ?? []

    if (hasChatGrants) {
      items.push(
        ...await chatGrantItems(connector, settings, alwaysAllowTools),
      )
    }

    if (chatSetting.enabled) {
      items.push(...alwaysGrantItems(connector, settings))
    }
  }

  return items
}

/**
 * Clears every "Allow in this chat" grant of this chat, for connectors and
 * Besidka tools, and keeps each connector switched on or off as it was.
 * Returns how many settings rows were cleared.
 */
export async function resetChatToolApprovalGrants(
  db: DbClient,
  userId: number,
  chatPublicId: string,
): Promise<number> {
  const connectorRows = await db.update(schema.connectorChatSettings)
    .set({ alwaysAllowTools: {} })
    .where(and(
      eq(schema.connectorChatSettings.userId, userId),
      eq(schema.connectorChatSettings.chatPublicId, chatPublicId),
    ))
    .returning({ id: schema.connectorChatSettings.id })
  const besidkaRows = await db.update(schema.besidkaChatSettings)
    .set({ alwaysAllowTools: {} })
    .where(and(
      eq(schema.besidkaChatSettings.userId, userId),
      eq(schema.besidkaChatSettings.chatPublicId, chatPublicId),
    ))
    .returning({ id: schema.besidkaChatSettings.id })

  return connectorRows.length + besidkaRows.length
}

export function isDecodableConnectorId(connectorId: string): boolean {
  try {
    const id = decodePublicId(connectorId)

    return Number.isSafeInteger(id) && id > 0
  } catch {
    return false
  }
}

/**
 * Sets one connector tool back to "Needs approval": the setting keeps its
 * reviewed definition hash and loses the approved one. The connector id is
 * decoded and looked up through the user's own connectors first, so an id
 * that does not decode or belongs to someone else changes nothing. Returns
 * whether a row of this user was changed.
 */
export async function revokeAlwaysToolApprovalGrant(
  db: DbClient,
  userId: number,
  input: { connectorId: string, toolName: string },
): Promise<boolean> {
  if (!isDecodableConnectorId(input.connectorId)) {
    return false
  }

  const connector = await getConnector(db, userId, input.connectorId)

  if (!connector) {
    return false
  }

  const rows = await db.update(schema.connectorToolSettings)
    .set({ approval: 'needs-approval', approvedDefinitionHash: null })
    .where(and(
      eq(schema.connectorToolSettings.userId, userId),
      eq(schema.connectorToolSettings.connectorId, input.connectorId),
      eq(schema.connectorToolSettings.toolName, input.toolName),
    ))
    .returning({ id: schema.connectorToolSettings.id })

  return rows.length > 0
}

/**
 * The gate of the chat approval routes, in this order: the same-origin write
 * guard (POST only), a session, the `tool-approvals` flag (404 when off),
 * the connector write limit (POST only), and the chat, which must belong to
 * the user (404 otherwise, also for a malformed slug).
 */
export async function requireChatToolApprovalAccess(
  event: RequestEvent,
  options: { write: boolean },
): Promise<{
  userId: number
  chatPublicId: string
  organizationId: number | null
}> {
  const params = z.object({
    slug: z.ulid(),
  }).safeParse(getDecodedRouterParams(event))

  if (options.write) {
    assertConnectorWriteRequest(event)
  }

  const session = await useUserSession()

  if (!session) {
    throw useUnauthorizedError()
  }

  await requireFeature(event, 'tool-approvals', null)

  const userId = parseInt(session.user.id)

  if (options.write) {
    await enforceConnectorRateLimit(event, userId)
  }

  if (params.error) {
    throw chatNotFoundError()
  }

  const chat = await useDb().query.chats.findFirst({
    where: { slug: params.data.slug, userId, RAW: isInReachableSpace },
    columns: { id: true, organizationId: true },
  })

  if (!chat) {
    throw chatNotFoundError()
  }

  useRequestLogger(event).set({ userId })

  return {
    userId,
    chatPublicId: chat.id,
    organizationId: chat.organizationId,
  }
}

function chatNotFoundError() {
  return createError({
    message: 'Chat not found.',
    status: 404,
  })
}
