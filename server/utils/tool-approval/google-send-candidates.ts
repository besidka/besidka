import type { ToolSet } from 'ai'
import { GOOGLE_GMAIL_TOOL_NAMES } from '#shared/utils/google-gmail-tools'
import { GOOGLE_SCOPES, hasScopes } from '#shared/utils/google-scopes'
import {
  GOOGLE_SERVICES,
  GOOGLE_TOOL_CATALOG,
  findGoogleCatalogTool,
} from '#shared/utils/google-tool-catalog'
import type {
  GoogleService,
  GoogleToolPermissionMode,
} from '#shared/utils/google-tool-catalog'
import type { GoogleExpiredClient } from '#shared/utils/google-tools-withheld'
import {
  getOrganizationGoogleToolRule,
  toOrganizationGoogleMode,
} from '#shared/utils/organization-google'
import type { OrganizationGoogleSettings } from '#shared/utils/organization-google'
import type { LoggerLike } from '~~/server/utils/files/logger'
import { checkOrganizationGoogleAccess } from '~~/server/utils/organizations/google-access'
import { checkGoogleByoAccess } from '~~/server/utils/google/byo-access'
import type {
  GoogleByoAccessVerdict,
  GoogleByoFeatureState,
} from '~~/server/utils/google/byo-access'
import { buildGoogleByoTools } from '~~/server/utils/google/byo-tools'
import { buildGoogleCalendarTools } from '~~/server/utils/google/calendar-tools'
import { buildGoogleReferenceIndex } from '~~/server/utils/google/chat-references'
import { buildGoogleDriveTools } from '~~/server/utils/google/drive-tools'
import { buildGoogleDriveWriteTools } from '~~/server/utils/google/drive-write-tools'
import { createGoogleSendGuard } from '~~/server/utils/google/send-guard'
import { createGoogleToolCallLog } from '~~/server/utils/google/tool-call-log'
import type { GoogleToolCallLog } from '~~/server/utils/google/tool-call-log'
import { readGoogleConnection } from '~~/server/utils/google/store'
import type { GoogleConnectionRecord } from '~~/server/utils/google/store'
import {
  catalogGoogleToolClients,
  resolveGoogleToolClients,
} from '~~/server/utils/google/tool-client'
import type { GoogleToolClients } from '~~/server/utils/google/tool-client'
import {
  loadGoogleToolPermissionModes,
  pickGoogleToolPermissionMode,
} from '~~/server/utils/google/tool-permissions'
import type {
  GoogleToolClientOf,
  GoogleToolPermissionModes,
} from '~~/server/utils/google/tool-permissions'
import { readGoogleChatSettings } from '~~/server/utils/tool-approval/google'
import type { GoogleChatSettings } from '~~/server/utils/tool-approval/google'
import { buildBlockedGoogleEntry } from '~~/server/utils/tool-approval/send'
import type { SendToolEntry } from '~~/server/utils/tool-approval/send'
import type { SpaceId } from '~~/server/utils/spaces/filters'

/**
 * The Google tools of one send and their approval entries, built with
 * `buildGoogleApprovalEntry`. A tool the user set to Blocked is not in
 * `tools`; its entry is an entry-only `buildBlockedGoogleEntry` record, so
 * an approval given before the Block is denied as blocked on resume.
 * `permissionModes` are the stored Google modes the send resolved (a tool
 * with no entry means "ask"), which the continuation reads. A tool the user
 * set to Always allow keeps its entry with `permissionMode: 'allow'`, which
 * the policy honors only for a tool that can be always allowed on the client
 * it was built for. The modes are read for that same client, so a stored
 * "allow" of a picked-file Drive tool that runs on Besidka's client is
 * "ask" here, in the continuation and in the policy alike.
 * `expiredClients` names the connections that need a reconnect
 * (`needs_reauth`), so the send can tell the model why their tools are
 * missing.
 */
export interface GoogleSendTools {
  tools: ToolSet
  entries: ReadonlyMap<string, SendToolEntry>
  permissionModes?: ReadonlyMap<string, GoogleToolPermissionMode>
  expiredClients?: readonly GoogleExpiredClient[]
}

export function noGoogleSendTools(): GoogleSendTools {
  return { tools: {}, entries: new Map() }
}

async function readGooglePermissionModes(
  db: ReturnType<typeof useDb>,
  userId: number,
  toolNames: readonly string[],
  clients: GoogleToolClientOf,
  logger: LoggerLike,
): Promise<GoogleToolPermissionModes> {
  try {
    return await loadGoogleToolPermissionModes(userId, db, clients)
  } catch {
    logger.set({
      attributes: { googleDataGuard: { googleToolPermissions: 'unavailable' } },
    })

    return new Map(toolNames.map((toolName) => {
      return [toolName, 'blocked' as const]
    }))
  }
}

/**
 * Takes the tools the user set to Blocked out of a send's Google tools. Each
 * keeps an entry-only Blocked record, so the continuation answers an
 * approval given before the Block with the blocked denial instead of "no
 * longer available". Only removes tools: the data guard, the gateway
 * safeguards and the recipient check depend on the chat alone.
 */
export function dropBlockedGoogleTools(
  google: GoogleSendTools,
  modes: GoogleToolPermissionModes,
): GoogleSendTools {
  const tools: ToolSet = {}
  const entries = new Map<string, SendToolEntry>()

  for (const [toolName, entry] of google.entries) {
    const mode = pickGoogleToolPermissionMode(toolName, modes)

    if (mode === 'allow') {
      entries.set(toolName, { ...entry, permissionMode: 'allow' })

      continue
    }

    if (mode !== 'blocked') {
      entries.set(toolName, entry)

      continue
    }

    entries.set(toolName, buildBlockedGoogleEntry({
      toolName,
      kind: entry.descriptor.access === 'read'
        && !entry.descriptor.destructiveHint
        ? 'read'
        : 'write',
    }))
  }

  for (const [toolName, tool] of Object.entries(google.tools)) {
    if (pickGoogleToolPermissionMode(toolName, modes) !== 'blocked') {
      tools[toolName] = tool
    }
  }

  return { tools, entries, permissionModes: modes }
}

/**
 * The Google modes of a send with every tool of a service switched off in
 * the chat set to Blocked, on top of the stored modes. A tool name that is
 * not in the catalog counts as off too, so an unknown name is never offered.
 * `dropBlockedGoogleTools` then removes those tools in the same pass as the
 * tools the user blocked, and the continuation reads the same map, so an
 * approval given before a service was switched off is denied as blocked.
 */
export function withGoogleServicesOffBlocked(
  modes: GoogleToolPermissionModes,
  servicesOff: readonly GoogleService[],
  toolNames: Iterable<string>,
): GoogleToolPermissionModes {
  const merged = new Map(modes)

  for (const tool of GOOGLE_TOOL_CATALOG) {
    if (servicesOff.includes(tool.service)) {
      merged.set(tool.name, 'blocked')
    }
  }

  for (const toolName of toolNames) {
    if (!findGoogleCatalogTool(toolName)) {
      merged.set(toolName, 'blocked')
    }
  }

  return merged
}

interface CandidateReasons {
  drive?: string
  byo?: string
  organization?: string
}

function logCandidates(
  logger: LoggerLike,
  count: number,
  reasons: CandidateReasons,
  servicesOff: readonly GoogleService[],
): void {
  logger.set({
    attributes: {
      googleDataGuard: {
        googleToolCandidates: count,
        ...(servicesOff.length ? { googleServicesOff: servicesOff } : {}),
        ...(reasons.drive ? { googleToolCandidatesReason: reasons.drive } : {}),
        ...(reasons.byo ? { googleByoToolCandidatesReason: reasons.byo } : {}),
        ...(reasons.organization
          ? { googleOrganizationToolCandidatesReason: reasons.organization }
          : {}),
      },
    },
  })
}

type DbClient = ReturnType<typeof useDb>

interface ByoSendState {
  connection: GoogleConnectionRecord | null
  verdict: GoogleByoAccessVerdict | null
}

/**
 * The own client's row and, only for an active row, the gate verdict on the
 * send's own feature state, read once per send: the own-client tools and the
 * client of the picked-file Drive tools both use them.
 */
async function readByoSendState(input: {
  db: DbClient
  userId: number
  featureState?: GoogleByoFeatureState
  logger: LoggerLike
}): Promise<ByoSendState> {
  const connection = await readGoogleConnection(input.db, input.userId, 'byo')

  if (!connection || connection.status !== 'active') {
    return { connection, verdict: null }
  }

  const verdict = await checkGoogleByoAccess({
    db: input.db,
    userId: input.userId,
    logger: input.logger,
    ...(input.featureState ? { featureState: input.featureState } : {}),
  })

  return { connection, verdict }
}

async function buildByoCandidates(input: {
  db: DbClient
  userId: number
  chatPublicId: string
  gmailActive: boolean
  calendarActive: boolean
  byo: ByoSendState
  priorParts: readonly unknown[]
  readChatGrantHashes: () => Promise<Readonly<Record<string, string>>>
  guard: ReturnType<typeof createGoogleSendGuard>
  logger: LoggerLike
}): Promise<{ tools: GoogleSendTools, reason?: string }> {
  const { byo, ...shared } = input
  const { connection, verdict } = byo

  if (!connection || connection.status !== 'active' || !verdict) {
    return {
      tools: noGoogleSendTools(),
      reason: connection ? connection.status : 'none',
    }
  }

  if (verdict !== 'allowed') {
    return { tools: noGoogleSendTools(), reason: verdict }
  }

  return await buildConnectionCandidates({ ...shared, connection })
}

/**
 * The tools that search, read and write through one connection: the own
 * client's, or the one of the chat's organization.
 */
async function buildConnectionCandidates(input: {
  db: DbClient
  userId: number
  chatPublicId: string
  gmailActive: boolean
  calendarActive: boolean
  connection: GoogleConnectionRecord
  priorParts: readonly unknown[]
  readChatGrantHashes: () => Promise<Readonly<Record<string, string>>>
  guard: ReturnType<typeof createGoogleSendGuard>
  logger: LoggerLike
}): Promise<{ tools: GoogleSendTools, reason?: string }> {
  const { connection } = input
  const chatGrantHashes = await input.readChatGrantHashes()
  const boundConnection = {
    connectionMode: connection.clientMode,
    ...(connection.googleSubject
      ? { expectedGoogleSubject: connection.googleSubject }
      : {}),
  }
  const index = await buildGoogleReferenceIndex({
    db: input.db,
    userId: input.userId,
    chatPublicId: input.chatPublicId,
    priorParts: input.priorParts,
    grantedScopes: connection.grantedScopes,
    logger: input.logger,
  })
  const byo = await buildGoogleByoTools({
    db: input.db,
    kv: useKV(),
    userId: input.userId,
    chatPublicId: input.chatPublicId,
    accountEmail: connection.googleEmail,
    priorParts: input.priorParts,
    index,
    grantedScopes: connection.grantedScopes,
    chatGrantHashes,
    guard: input.guard,
    logger: input.logger,
    ...boundConnection,
  })
  const driveWrite = await buildGoogleDriveWriteTools({
    db: input.db,
    kv: useKV(),
    userId: input.userId,
    grantedScopes: connection.grantedScopes,
    chatGrantHashes,
    index,
    guard: input.guard,
    logger: input.logger,
    ...boundConnection,
  })
  const calendar = input.calendarActive
    ? await buildGoogleCalendarTools({
      db: input.db,
      kv: useKV(),
      userId: input.userId,
      grantedScopes: connection.grantedScopes,
      chatGrantHashes,
      guard: input.guard,
      logger: input.logger,
      ...boundConnection,
    })
    : noGoogleSendTools()
  const allowed = [...byo.entries.keys()].filter((toolName) => {
    return input.gmailActive || !GOOGLE_GMAIL_TOOL_NAMES.includes(toolName)
  })
  const allowedTools = {
    ...Object.fromEntries(
      Object.entries(byo.tools).filter(([toolName]) => {
        return allowed.includes(toolName)
      }),
    ),
    ...driveWrite.tools,
    ...calendar.tools,
  }
  const allowedEntries = new Map([
    ...[...byo.entries].filter(([toolName]) => allowed.includes(toolName)),
    ...driveWrite.entries,
    ...calendar.entries,
  ])

  return {
    tools: { tools: allowedTools, entries: allowedEntries },
    ...(allowedEntries.size === 0 ? { reason: 'no-scope' } : {}),
  }
}

/**
 * The tools with the rules of the organization on top of the person's own
 * settings: Off takes a tool away, and Always ask asks for every call. A
 * person's Always allow is for their own Google and never counts here, while
 * their Blocked does.
 */
function withOrganizationToolRules(
  google: GoogleSendTools,
  settings: OrganizationGoogleSettings,
): GoogleSendTools {
  const ruleOf = (toolName: string) => {
    return getOrganizationGoogleToolRule(settings, toolName)
  }

  return {
    tools: Object.fromEntries(
      Object.entries(google.tools).filter(([toolName]) => {
        return ruleOf(toolName) !== 'off'
      }),
    ),
    entries: new Map([...google.entries]
      .filter(([toolName]) => ruleOf(toolName) !== 'off')
      .map(([toolName, entry]) => {
        return [toolName, ruleOf(toolName) === 'ask'
          ? {
            ...entry,
            descriptor: { ...entry.descriptor, asksEveryTime: true },
          }
          : entry]
      })),
  }
}

function withoutAlwaysAllow(
  modes: GoogleToolPermissionModes,
): GoogleToolPermissionModes {
  return new Map([...modes].filter(([, mode]) => mode !== 'allow'))
}

/**
 * The Google tools of a chat in an organization. Only the connection that the
 * person made for this organization counts, never their personal ones, and
 * the tools that need Besidka's own Google app (a picked file, a file saved
 * to Drive, edits in place) are not here.
 */
async function buildOrganizationSendCandidates(input: {
  db: DbClient
  userId: number
  organizationId: number
  chatPublicId: string
  featureState?: GoogleByoFeatureState
  priorParts: readonly unknown[]
  readChatSettings: () => Promise<GoogleChatSettings>
  servicesOff?: readonly GoogleService[]
  guard: ReturnType<typeof createGoogleSendGuard>
  logger: LoggerLike
}): Promise<GoogleSendTools> {
  const { db, userId, organizationId, logger, readChatSettings } = input
  const connection = await readGoogleConnection(
    db,
    userId,
    toOrganizationGoogleMode(organizationId),
  )
  const finish = (
    google: GoogleSendTools,
    servicesOff: readonly GoogleService[],
    reason?: string,
  ) => {
    logCandidates(
      logger,
      Object.keys(google.tools).length,
      reason ? { organization: reason } : {},
      servicesOff,
    )

    return google
  }

  if (!connection || connection.status === 'revoked') {
    return finish(noGoogleSendTools(), [], connection?.status ?? 'none')
  }

  const access = await checkOrganizationGoogleAccess({
    db,
    userId,
    organizationId,
    logger,
    ...(input.featureState ? { featureState: input.featureState } : {}),
  })
  const { client, settings, verdict } = access

  if (verdict !== 'allowed' || !client || !settings) {
    return finish(noGoogleSendTools(), [], verdict)
  }

  const servicesOff = input.servicesOff
    ?? (await readChatSettings()).servicesOff

  if (
    connection.status !== 'active'
    || connection.organizationClientRevision !== client.revision
  ) {
    const isAnyServiceOn = GOOGLE_SERVICES.some((service) => {
      return settings.services[service] && !servicesOff.includes(service)
    })

    return finish(
      {
        ...noGoogleSendTools(),
        ...(isAnyServiceOn
          ? { expiredClients: ['organization' as const] }
          : {}),
      },
      servicesOff,
      'needs_reauth',
    )
  }

  const built = await buildConnectionCandidates({
    db,
    userId,
    chatPublicId: input.chatPublicId,
    gmailActive: settings.services.gmail,
    calendarActive: settings.services.calendar,
    connection,
    priorParts: input.priorParts,
    readChatGrantHashes: async () => (await readChatSettings()).grantHashes,
    guard: input.guard,
    logger,
  })
  const ruled = withOrganizationToolRules(built.tools, settings)
  const toolNames = [...ruled.entries.keys()]

  if (toolNames.length === 0) {
    return finish(ruled, servicesOff, built.reason ?? 'tools-off')
  }

  const modes = withoutAlwaysAllow(await readGooglePermissionModes(
    db,
    userId,
    toolNames,
    catalogGoogleToolClients(),
    logger,
  ))

  return finish(
    dropBlockedGoogleTools(
      ruled,
      withGoogleServicesOffBlocked(modes, servicesOff, toolNames),
    ),
    servicesOff,
  )
}

/**
 * The Google tools this user could get in this send, before the recipient
 * check. The Drive tools only for a user with an active connection in
 * Besidka's client mode that holds `drive.file`. The bring-your-own tools
 * (Gmail, Drive search and the read of a found file) only when
 * `google.byo` is active (and `google.gmail` for the Gmail ones), the stored
 * `byo` connection is active (read first, so a user without one costs one
 * read), the own-client gate passes (`checkGoogleByoAccess` on the send's
 * own feature state, `featureState`, so no extra read) and the connection
 * grants the scope each tool needs; a missing scope removes only the tools
 * that need it. Every call of those tools runs the gate again on fresh
 * state. A user without the flags costs no query at all, and gets no
 * candidate, which also keeps the gateway safeguards off for them. Every
 * tool of the send shares one chain and one call count
 * (`createGoogleSendGuard`). `priorParts` are the parts of the reply being
 * resumed, whose search results the reads accept. After those gates the
 * tools of a service switched off in this chat (`servicesOff`, else the
 * chat's stored switches, from the same row read as the grants) are dropped
 * together with the Blocked tools, each keeping an entry-only Blocked record.
 * A switch only removes tools: it never changes the gateway safeguards, the
 * recipient check or the chat's Google-data flag. Only
 * `planGoogleSendTools` calls it, and only when tool approvals are active.
 *
 * The picked-file Drive tools run on the owner's own client when
 * `resolveGoogleToolClients` says so for this send (from the rows and the
 * gate verdict read here, so no extra query), else on Besidka's client; the
 * permission modes are read for the client each tool was built for.
 *
 * A chat of an organization takes another way
 * (`buildOrganizationSendCandidates`), so the personal connections and the
 * one of the organization never meet in one send.
 */
export async function buildGoogleSendToolCandidates(input: {
  userId: number
  organizationId: SpaceId
  chatPublicId: string
  priorCalls?: number
  driveActive?: boolean
  byoActive?: boolean
  gmailActive?: boolean
  calendarActive?: boolean
  docsEditActive?: boolean
  servicesOff?: readonly GoogleService[]
  featureState?: GoogleByoFeatureState
  priorParts?: readonly unknown[]
  callLog?: GoogleToolCallLog
  logger: LoggerLike
}): Promise<GoogleSendTools> {
  const db = useDb()
  const callLog = input.callLog ?? createGoogleToolCallLog(input.logger)
  const guard = createGoogleSendGuard({
    priorCalls: input.priorCalls ?? 0,
    logger: input.logger,
  })
  let chatSettings: GoogleChatSettings | null = null
  const readChatSettings = async () => {
    chatSettings ??= await readGoogleChatSettings(
      db,
      input.userId,
      input.chatPublicId,
      input.logger,
    )

    return chatSettings
  }
  const readChatGrantHashes = async () => {
    return (await readChatSettings()).grantHashes
  }

  if (input.organizationId !== null) {
    const google = await buildOrganizationSendCandidates({
      db,
      userId: input.userId,
      organizationId: input.organizationId,
      chatPublicId: input.chatPublicId,
      ...(input.featureState ? { featureState: input.featureState } : {}),
      priorParts: input.priorParts ?? [],
      readChatSettings,
      ...(input.servicesOff ? { servicesOff: input.servicesOff } : {}),
      guard,
      logger: input.logger,
    })

    return { ...google, tools: callLog.wrap(google.tools) }
  }

  const reasons: CandidateReasons = {}
  let combined = noGoogleSendTools()
  let clients: GoogleToolClients = catalogGoogleToolClients()
  const byoState = input.byoActive
    ? await readByoSendState({
      db,
      userId: input.userId,
      ...(input.featureState ? { featureState: input.featureState } : {}),
      logger: input.logger,
    })
    : null

  if (input.driveActive !== false) {
    const connection = await readGoogleConnection(db, input.userId, 'besidka')

    if (
      connection
      && connection.status === 'active'
      && hasScopes(connection.grantedScopes, [GOOGLE_SCOPES.driveFile])
    ) {
      clients = await resolveGoogleToolClients({
        db,
        userId: input.userId,
        logger: input.logger,
        byoActive: byoState !== null,
        besidka: connection,
        ...(byoState
          ? {
            byo: byoState.connection,
            ...(byoState.verdict ? { verdict: byoState.verdict } : {}),
          }
          : {}),
      })
      combined = await buildGoogleDriveTools({
        db,
        kv: useKV(),
        event: useEvent(),
        userId: input.userId,
        organizationId: input.organizationId,
        priorCalls: input.priorCalls ?? 0,
        chatGrantHashes: await readChatGrantHashes(),
        guard,
        clients,
        docsEditActive: input.docsEditActive === true,
        logger: input.logger,
      })
    } else {
      reasons.drive = connection ? connection.status : 'none'
    }
  }

  if (byoState) {
    const byo = await buildByoCandidates({
      db,
      userId: input.userId,
      chatPublicId: input.chatPublicId,
      gmailActive: input.gmailActive === true,
      calendarActive: input.calendarActive === true,
      byo: byoState,
      priorParts: input.priorParts ?? [],
      readChatGrantHashes,
      guard,
      logger: input.logger,
    })

    if (byo.reason) {
      reasons.byo = byo.reason
    }

    combined = {
      tools: { ...combined.tools, ...byo.tools.tools },
      entries: new Map([...combined.entries, ...byo.tools.entries]),
    }
  }

  const isDriveExpired = reasons.drive === 'needs_reauth'
  const isByoExpired = reasons.byo === 'needs_reauth'
  const servicesOff = input.servicesOff
    ?? (combined.entries.size > 0 || isDriveExpired || isByoExpired
      ? (await readChatSettings()).servicesOff
      : [])

  if (combined.entries.size > 0) {
    const toolNames = [...combined.entries.keys()]

    combined = dropBlockedGoogleTools(
      combined,
      withGoogleServicesOffBlocked(
        await readGooglePermissionModes(
          db,
          input.userId,
          toolNames,
          clients,
          input.logger,
        ),
        servicesOff,
        toolNames,
      ),
    )
  }

  logCandidates(
    input.logger,
    Object.keys(combined.tools).length,
    reasons,
    servicesOff,
  )

  const byoServices: GoogleService[] = [
    'drive',
    ...(input.gmailActive ? ['gmail' as const] : []),
    ...(input.calendarActive ? ['calendar' as const] : []),
  ]
  const isAnyByoServiceOn = byoServices.some((service) => {
    return !servicesOff.includes(service)
  })
  const expiredClients: GoogleExpiredClient[] = [
    ...(isDriveExpired && !servicesOff.includes('drive')
      ? ['besidka' as const]
      : []),
    ...(isByoExpired && isAnyByoServiceOn ? ['byo' as const] : []),
  ]

  return {
    ...combined,
    tools: callLog.wrap(combined.tools),
    ...(expiredClients.length ? { expiredClients } : {}),
  }
}
