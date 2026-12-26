import type { FeatureKey } from '#shared/utils/features/registry'
import {
  GOOGLE_CALENDAR_CREATE_EVENT_TOOL_NAME,
  GOOGLE_CALENDAR_FREE_BUSY_TOOL_NAME,
  GOOGLE_CALENDAR_LIST_EVENTS_TOOL_NAME,
} from '#shared/utils/google-calendar-tools'
import {
  GOOGLE_DRIVE_CREATE_FILE_TOOL_NAME,
  GOOGLE_DRIVE_CREATE_FOLDER_TOOL_NAME,
  GOOGLE_DRIVE_LIST_FOLDER_TOOL_NAME,
  GOOGLE_DRIVE_LIST_TOOL_NAME,
  GOOGLE_DRIVE_MOVE_TOOL_NAME,
  GOOGLE_DRIVE_RENAME_TOOL_NAME,
  GOOGLE_DRIVE_READ_FOUND_TOOL_NAME,
  GOOGLE_DRIVE_READ_TOOL_NAME,
  GOOGLE_DRIVE_SAVE_TOOL_NAME,
  GOOGLE_DRIVE_SEARCH_TOOL_NAME,
} from '#shared/utils/google-drive-tools'
import {
  GOOGLE_DOCS_EDIT_TOOL_NAME,
  GOOGLE_DOCS_REPLACE_TOOL_NAME,
  GOOGLE_DOCS_SUGGEST_SHARED_TOOL_NAME,
} from '#shared/utils/google-docs-edit'
import { GOOGLE_SHEETS_EDIT_TOOL_NAME } from '#shared/utils/google-sheets-edit'
import {
  GOOGLE_GMAIL_CREATE_DRAFT_TOOL_NAME,
  GOOGLE_GMAIL_READ_THREAD_TOOL_NAME,
  GOOGLE_GMAIL_SEARCH_TOOL_NAME,
  isGoogleOnceOnlyReadTool,
} from '#shared/utils/google-gmail-tools'
import {
  GOOGLE_SCOPE_CAPABILITIES,
  GOOGLE_SCOPES,
  hasScopes,
} from '#shared/utils/google-scopes'
import type {
  GoogleCapability,
  GoogleClientMode,
  GoogleScope,
} from '#shared/utils/google-scopes'
import type { GoogleToolKind } from '#shared/utils/google-tool-approvals'

export const GOOGLE_SERVICES = ['drive', 'gmail', 'calendar'] as const

export type GoogleService = typeof GOOGLE_SERVICES[number]

export interface GoogleToolCatalogEntry {
  name: string
  service: GoogleService
  kind: GoogleToolKind
  title: string
  client: GoogleClientMode
  neededCapability: GoogleCapability
  flag: FeatureKey
  ownClientScopes?: readonly GoogleScope[]
  asksOnEveryClient?: true
}

export const GOOGLE_TOOL_APPROVAL_LABELS = {
  needsApproval: 'Needs approval',
  asksEveryTime: 'Asks every time',
} as const

const OWN_CLIENT_DRIVE_READ_SCOPES: readonly GoogleScope[] = [
  GOOGLE_SCOPES.driveReadonly,
  GOOGLE_SCOPES.drive,
]

const OWN_CLIENT_DRIVE_WRITE_SCOPES: readonly GoogleScope[] = [
  GOOGLE_SCOPES.drive,
]

export const GOOGLE_TOOL_CATALOG: readonly GoogleToolCatalogEntry[] = [
  {
    name: GOOGLE_DRIVE_LIST_TOOL_NAME,
    service: 'drive',
    kind: 'read',
    title: 'List the files you picked',
    client: 'besidka',
    neededCapability: 'drive-picked',
    flag: 'google.drive',
    ownClientScopes: OWN_CLIENT_DRIVE_READ_SCOPES,
  },
  {
    name: GOOGLE_DRIVE_READ_TOOL_NAME,
    service: 'drive',
    kind: 'read',
    title: 'Read a file you picked',
    client: 'besidka',
    neededCapability: 'drive-picked',
    flag: 'google.drive',
    ownClientScopes: OWN_CLIENT_DRIVE_READ_SCOPES,
  },
  {
    name: GOOGLE_DRIVE_SAVE_TOOL_NAME,
    service: 'drive',
    kind: 'write',
    title: 'Save a Besidka file to Google Drive',
    client: 'besidka',
    neededCapability: 'drive-picked',
    flag: 'google.drive',
    ownClientScopes: OWN_CLIENT_DRIVE_WRITE_SCOPES,
  },
  {
    name: GOOGLE_DOCS_EDIT_TOOL_NAME,
    service: 'drive',
    kind: 'write',
    title: 'Suggest changes in a Google Doc you own',
    client: 'besidka',
    neededCapability: 'drive-picked',
    flag: 'google.docs-edit',
    ownClientScopes: OWN_CLIENT_DRIVE_WRITE_SCOPES,
  },
  {
    name: GOOGLE_DOCS_SUGGEST_SHARED_TOOL_NAME,
    service: 'drive',
    kind: 'write',
    title: 'Suggest changes in a shared Google Doc',
    client: 'besidka',
    neededCapability: 'drive-picked',
    flag: 'google.docs-edit',
    ownClientScopes: OWN_CLIENT_DRIVE_WRITE_SCOPES,
    asksOnEveryClient: true,
  },
  {
    name: GOOGLE_DOCS_REPLACE_TOOL_NAME,
    service: 'drive',
    kind: 'write',
    title: 'Replace the content of a Google Doc you own',
    client: 'besidka',
    neededCapability: 'drive-picked',
    flag: 'google.docs-edit',
    ownClientScopes: OWN_CLIENT_DRIVE_WRITE_SCOPES,
  },
  {
    name: GOOGLE_SHEETS_EDIT_TOOL_NAME,
    service: 'drive',
    kind: 'write',
    title: 'Change cells in a Google Sheet you own',
    client: 'besidka',
    neededCapability: 'drive-picked',
    flag: 'google.docs-edit',
    ownClientScopes: OWN_CLIENT_DRIVE_WRITE_SCOPES,
  },
  {
    name: GOOGLE_DRIVE_SEARCH_TOOL_NAME,
    service: 'drive',
    kind: 'read',
    title: 'Search your whole Google Drive',
    client: 'byo',
    neededCapability: 'drive-read',
    flag: 'google.byo',
  },
  {
    name: GOOGLE_DRIVE_READ_FOUND_TOOL_NAME,
    service: 'drive',
    kind: 'read',
    title: 'Read a file a search found',
    client: 'byo',
    neededCapability: 'drive-read',
    flag: 'google.byo',
  },
  {
    name: GOOGLE_DRIVE_LIST_FOLDER_TOOL_NAME,
    service: 'drive',
    kind: 'read',
    title: 'List folders in your Google Drive',
    client: 'byo',
    neededCapability: 'drive-write',
    flag: 'google.byo',
  },
  {
    name: GOOGLE_DRIVE_CREATE_FOLDER_TOOL_NAME,
    service: 'drive',
    kind: 'write',
    title: 'Create a folder in your Google Drive',
    client: 'byo',
    neededCapability: 'drive-write',
    flag: 'google.byo',
  },
  {
    name: GOOGLE_DRIVE_CREATE_FILE_TOOL_NAME,
    service: 'drive',
    kind: 'write',
    title: 'Create a file in your Google Drive',
    client: 'byo',
    neededCapability: 'drive-write',
    flag: 'google.byo',
  },
  {
    name: GOOGLE_DRIVE_RENAME_TOOL_NAME,
    service: 'drive',
    kind: 'write',
    title: 'Rename a file or folder you own',
    client: 'byo',
    neededCapability: 'drive-write',
    flag: 'google.byo',
  },
  {
    name: GOOGLE_DRIVE_MOVE_TOOL_NAME,
    service: 'drive',
    kind: 'write',
    title: 'Move a file or folder you own',
    client: 'byo',
    neededCapability: 'drive-write',
    flag: 'google.byo',
  },
  {
    name: GOOGLE_GMAIL_SEARCH_TOOL_NAME,
    service: 'gmail',
    kind: 'read',
    title: 'Search your Gmail',
    client: 'byo',
    neededCapability: 'gmail-read',
    flag: 'google.gmail',
  },
  {
    name: GOOGLE_GMAIL_READ_THREAD_TOOL_NAME,
    service: 'gmail',
    kind: 'read',
    title: 'Read an email thread',
    client: 'byo',
    neededCapability: 'gmail-read',
    flag: 'google.gmail',
  },
  {
    name: GOOGLE_GMAIL_CREATE_DRAFT_TOOL_NAME,
    service: 'gmail',
    kind: 'write',
    title: 'Create a Gmail draft (never sends)',
    client: 'byo',
    neededCapability: 'gmail-compose',
    flag: 'google.gmail',
  },
  {
    name: GOOGLE_CALENDAR_LIST_EVENTS_TOOL_NAME,
    service: 'calendar',
    kind: 'read',
    title: 'List events on your Google Calendar',
    client: 'byo',
    neededCapability: 'calendar',
    flag: 'google.calendar',
  },
  {
    name: GOOGLE_CALENDAR_FREE_BUSY_TOOL_NAME,
    service: 'calendar',
    kind: 'read',
    title: 'Check when you are busy',
    client: 'byo',
    neededCapability: 'calendar',
    flag: 'google.calendar',
  },
  {
    name: GOOGLE_CALENDAR_CREATE_EVENT_TOOL_NAME,
    service: 'calendar',
    kind: 'write',
    title: 'Create one event on your Google Calendar',
    client: 'byo',
    neededCapability: 'calendar',
    flag: 'google.calendar',
  },
]

export const GOOGLE_PICKED_DRIVE_TOOL_NAMES: readonly string[]
  = GOOGLE_TOOL_CATALOG
    .filter((tool) => {
      return tool.client === 'besidka' && !!tool.ownClientScopes?.length
    })
    .map(tool => tool.name)

export function getGoogleServiceTools(
  service: GoogleService,
): GoogleToolCatalogEntry[] {
  return GOOGLE_TOOL_CATALOG.filter((tool) => {
    return tool.service === service
  })
}

export function getGoogleToolApprovalLabel(
  tool: Pick<GoogleToolCatalogEntry, 'name' | 'kind'>,
): string {
  return tool.kind === 'write' || isGoogleOnceOnlyReadTool(tool.name)
    ? GOOGLE_TOOL_APPROVAL_LABELS.asksEveryTime
    : GOOGLE_TOOL_APPROVAL_LABELS.needsApproval
}

export const GOOGLE_TOOL_ALWAYS_ALLOW_HINTS = {
  appReview: 'this connection goes through Google\'s app review',
  ownClientNeedsWrite: 'it needs Change files access on your own Google '
    + 'client',
  othersSeeIt: 'other people see what it writes',
} as const

export const GOOGLE_TOOL_PERMISSION_MODES = ['blocked', 'ask', 'allow'] as const

export type GoogleToolPermissionMode
  = typeof GOOGLE_TOOL_PERMISSION_MODES[number]

export const GOOGLE_TOOL_DEFAULT_MODE: GoogleToolPermissionMode = 'ask'

export const GOOGLE_TOOL_PERMISSION_WRITES_PER_MINUTE = 60

export const GOOGLE_ALWAYS_ALLOW_READS_PER_MESSAGE = 5

export const GOOGLE_ALWAYS_ALLOW_WRITES_PER_MESSAGE = 10

export const GOOGLE_ALWAYS_ALLOW_WRITES_PER_HOUR = 30

export const GOOGLE_TOOL_MODE_LABELS: Readonly<
  Record<GoogleToolPermissionMode, string>
> = {
  blocked: 'Blocked',
  ask: 'Needs approval',
  allow: 'Always allow',
}

export function isGoogleToolPermissionMode(
  value: unknown,
): value is GoogleToolPermissionMode {
  return GOOGLE_TOOL_PERMISSION_MODES.some((mode) => {
    return mode === value
  })
}

export function findGoogleCatalogTool(
  toolName: string,
): GoogleToolCatalogEntry | null {
  return GOOGLE_TOOL_CATALOG.find((tool) => {
    return tool.name === toolName
  }) ?? null
}

export type GoogleToolClientSource = Pick<
  GoogleToolCatalogEntry,
  'client' | 'ownClientScopes' | 'asksOnEveryClient'
>

export interface GoogleToolClient {
  client: GoogleClientMode
  requiredScopes: readonly GoogleScope[]
}

/**
 * The client that runs a Google tool, and the scopes its token must hold.
 * A tool of the owner-only own client always runs there. A tool of
 * Besidka's client that lists `ownClientScopes` (the picked-file Drive
 * tools) runs on the own client when `ownClient` is the usable own client
 * and grants one of those scopes, the first one granted being the one the
 * token asks for; otherwise, and for every other tool, it runs on its
 * catalog client with the scopes of its capability.
 */
export function resolveGoogleToolClient(
  tool: GoogleToolClientSource & Pick<GoogleToolCatalogEntry, 'neededCapability'>,
  ownClient: { grantedScopes: readonly string[] } | null,
): GoogleToolClient {
  const ownScope = ownClient
    ? tool.ownClientScopes?.find((scope) => {
      return hasScopes(ownClient.grantedScopes, [scope])
    })
    : undefined

  if (ownScope) {
    return { client: 'byo', requiredScopes: [ownScope] }
  }

  return {
    client: tool.client,
    requiredScopes: GOOGLE_SCOPE_CAPABILITIES[tool.neededCapability].scopes,
  }
}

function canRunOnOwnClient(tool: GoogleToolClientSource): boolean {
  return tool.client === 'byo' || (tool.ownClientScopes?.length ?? 0) > 0
}

/**
 * Whether a Google tool may be set to Always allow: only when the client
 * that actually runs it is the owner-only own (bring-your-own) client.
 * `client` is that client, from `resolveGoogleToolClient`; without it the
 * catalog client counts, so a picked-file Drive tool (Besidka's client,
 * whose connection goes through Google's app review) keeps asking unless a
 * caller resolved it to the own client. A tool with `asksOnEveryClient`
 * (suggestions in a shared Google Doc, which other people see at once) is
 * never allowable. Takes a catalog entry or a tool name; an unknown name is
 * never allowable.
 */
export function isGoogleToolAlwaysAllowable(
  tool: string | GoogleToolClientSource,
  client?: GoogleClientMode,
): boolean {
  const entry = typeof tool === 'string' ? findGoogleCatalogTool(tool) : tool

  if (entry === null || entry.asksOnEveryClient) {
    return false
  }

  return (client ?? entry.client) === 'byo' && canRunOnOwnClient(entry)
}

/**
 * The modes the user may pick for a Google tool: Always allow only for a
 * tool `isGoogleToolAlwaysAllowable` accepts on `client`.
 */
export function getGoogleToolModes(
  tool: GoogleToolClientSource,
  client?: GoogleClientMode,
): readonly GoogleToolPermissionMode[] {
  return isGoogleToolAlwaysAllowable(tool, client)
    ? GOOGLE_TOOL_PERMISSION_MODES
    : GOOGLE_TOOL_PERMISSION_MODES.filter(mode => mode !== 'allow')
}

/**
 * Why Always allow is off for a Google tool the user cannot always allow:
 * the own client lacks Change files access (`ownClientNeedsWrite`, a
 * picked-file tool while the own client runs the reads), other people see
 * the result (`othersSeeIt`, `asksOnEveryClient`), else app review.
 */
export function getGoogleToolAlwaysAllowHint(
  reason: keyof typeof GOOGLE_TOOL_ALWAYS_ALLOW_HINTS = 'appReview',
): string {
  return GOOGLE_TOOL_ALWAYS_ALLOW_HINTS[reason]
}

const GOOGLE_ALWAYS_ALLOW_READ_WARNING = 'Always allow lets the model read '
  + 'this without asking, including text written by other people.'

const GOOGLE_ALWAYS_ALLOW_ONCE_ONLY_READ_WARNINGS: Readonly<
  Record<string, string>
> = {
  [GOOGLE_GMAIL_READ_THREAD_TOOL_NAME]: 'Always allow lets the model open '
    + 'whole email threads without asking, including everything other people '
    + 'wrote in them.',
  [GOOGLE_DRIVE_READ_FOUND_TOOL_NAME]: 'Always allow lets the model open '
    + 'the files a search found without asking, including everything other '
    + 'people wrote in them.',
}

const GOOGLE_ALWAYS_ALLOW_TOOL_WRITE_WARNINGS: Readonly<
  Record<string, string>
> = {
  [GOOGLE_DRIVE_SAVE_TOOL_NAME]: 'Always allow lets the model save Besidka '
    + 'files to your Google Drive without asking. Each save creates a new '
    + 'file, and a file made from other content can carry that text into '
    + 'your Drive.',
  [GOOGLE_DOCS_EDIT_TOOL_NAME]: 'Always allow lets the model add '
    + 'suggestions to a Google Doc you picked without asking. You still '
    + 'accept or reject each one in Google Docs.',
  [GOOGLE_DOCS_REPLACE_TOOL_NAME]: 'Always allow lets the model replace '
    + 'the whole content of a Google Doc you picked without asking. '
    + 'Comments, suggestions and some formatting are lost, and the old '
    + 'content stays only in the version history.',
  [GOOGLE_SHEETS_EDIT_TOOL_NAME]: 'Always allow lets the model change '
    + 'cells, formulas and number formats in a Google Sheet you picked '
    + 'without asking. The old values stay only in the version history. '
    + 'Always allow covers only Docs and Sheets that you own and have not '
    + 'shared.',
}

const GOOGLE_ALWAYS_ALLOW_WRITE_WARNINGS: Readonly<
  Record<GoogleService, string>
> = {
  gmail: 'Always allow lets the model create drafts without asking. A draft '
    + 'can be addressed to anyone, and drafts are never sent. '
    + 'Google\'s permission for drafts also allows sending mail; Besidka has '
    + 'no code that sends mail.',
  calendar: 'Always allow lets the model create events without asking. '
    + 'Events may carry text from other content (such as an email) into your '
    + 'calendar, where people who can see your calendar can read it.',
  drive: 'Always allow lets the model create files and folders, and rename '
    + 'and move Drive items, without asking. The model writes the content of '
    + 'a new file, and it may carry text from other content (such as an '
    + 'email) into your Drive. Besidka does not rename or move an item that '
    + 'is shared with other people. Google\'s permission for Drive also '
    + 'allows deleting and sharing; Besidka has no code that deletes or '
    + 'shares.',
}

/**
 * The warning shown under a Google tool that can be set to Always allow on
 * `client` (the catalog client without it), or null for a tool that
 * cannot. A once-only read (a whole email thread, a
 * found Drive file) names what it hands the model; a plain read says the
 * result can hold text written by other people; a write names what it
 * creates or changes.
 */
export function getGoogleToolAlwaysAllowWarning(
  tool: Pick<GoogleToolCatalogEntry, 'name' | 'kind' | 'service'>
    & GoogleToolClientSource,
  client?: GoogleClientMode,
): string | null {
  if (!isGoogleToolAlwaysAllowable(tool, client)) {
    return null
  }

  if (tool.kind === 'write') {
    return GOOGLE_ALWAYS_ALLOW_TOOL_WRITE_WARNINGS[tool.name]
      ?? GOOGLE_ALWAYS_ALLOW_WRITE_WARNINGS[tool.service]
  }

  return GOOGLE_ALWAYS_ALLOW_ONCE_ONLY_READ_WARNINGS[tool.name]
    ?? GOOGLE_ALWAYS_ALLOW_READ_WARNING
}

/**
 * The mode a stored value means for a Google tool. No row means "ask". A
 * stored "allow" counts only for a tool that can be always allowed on
 * `client`, the client that runs it (the catalog client without it); for
 * any other tool, or a picked-file Drive tool while Besidka's client runs
 * it, it reads as "ask", never as "allow" and never as "blocked", and the
 * row stays. Any other value reads as "blocked", so an unreadable setting
 * never lets a tool run.
 */
export function readGoogleToolPermissionMode(
  toolName: string,
  stored: string | undefined,
  client?: GoogleClientMode,
): GoogleToolPermissionMode {
  if (stored === undefined || stored === 'ask') {
    return GOOGLE_TOOL_DEFAULT_MODE
  }

  if (stored === 'allow') {
    return isGoogleToolAlwaysAllowable(toolName, client) ? 'allow' : 'ask'
  }

  return 'blocked'
}

export const GOOGLE_OWN_DRIVE_CLIENT_REASONS = [
  'usable',
  'not-available',
  'no-own-client',
  'own-client-needs-reconnect',
  'no-drive-access',
  'besidka-needs-reconnect',
  'other-account',
] as const

/**
 * Why the picked-file Drive tools do or do not run on the own client, as
 * the tool permissions route reports it: `usable` when they do (save still
 * needs Change files access), `not-available` when the own client is not
 * open to this account at all, else the one thing to fix.
 */
export type GoogleOwnDriveClientReason
  = typeof GOOGLE_OWN_DRIVE_CLIENT_REASONS[number]

/**
 * The line the Drive tools panel shows under its Always allow note, naming
 * the missing condition for the picked-file Drive tools.
 */
export const GOOGLE_OWN_DRIVE_CLIENT_LINES: Readonly<
  Partial<Record<GoogleOwnDriveClientReason, string>>
> = {
  'no-own-client': 'Your own Google client is not connected, so List the '
    + 'files you picked and Read a file you picked run on Besidka\'s Google '
    + 'app and ask every time. Connect your own client with Google Drive '
    + 'read access in API Keys → Google.',
  'own-client-needs-reconnect': 'Your own Google client needs to be '
    + 'connected again, so the tools for files you picked run on '
    + 'Besidka\'s Google app and ask every time. Reconnect it in API Keys '
    + '→ Google.',
  'no-drive-access': 'Your own Google client is connected without Google '
    + 'Drive read access, so List the files you picked and Read a file you '
    + 'picked run on Besidka\'s Google app and ask every time. Use Add '
    + 'access below to give it Drive read access.',
  'other-account': 'Your own Google client and Besidka\'s Google Drive '
    + 'connection use different Google accounts, so the tools for files you '
    + 'picked run on Besidka\'s Google app and ask every time. Both '
    + 'connections must use the same Google account: reconnect one of them.',
  'besidka-needs-reconnect': 'Besidka\'s Google Drive connection is not '
    + 'active, so the tools for files you picked are not offered on your own '
    + 'client. Connect Google Drive again on this page.',
}
