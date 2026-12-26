import {
  DOCUMENT_READ_TOOL_NAME,
  DOCUMENT_TOOL_NAME,
  VIEW_IMAGES_TOOL_NAME,
} from '#shared/utils/documents'
import type { ToolPermissionMode } from '#shared/utils/tool-approval-policy'

/**
 * The three settings of the Documents and artifacts group in Chat tool
 * permissions (BES-556). Each is a `besidka_tool_permissions` row under this
 * name: no migration, and the account purge and the restore reset of "allow"
 * already cover the table. The `native__` prefix keeps them apart from the
 * Besidka tools `create_document`, `create_artifact` and `update_artifact`,
 * which store their own rows in the same table.
 */
export const DOCUMENT_PERMISSION_NAMES = [
  'native__read_documents',
  'native__write_documents',
  'native__write_artifacts',
] as const

export type DocumentPermissionName = typeof DOCUMENT_PERMISSION_NAMES[number]

/**
 * `isDefault` is true while the user never chose a mode. The default runs
 * like Always allow, but a write still asks after content from a connector
 * or a skill; only the user's own Always allow lifts that question.
 */
export interface DocumentPermission {
  mode: ToolPermissionMode
  isDefault: boolean
}

export type DocumentPermissions
  = Record<DocumentPermissionName, DocumentPermission>

export const DOCUMENT_PERMISSION_DEFAULT: Readonly<DocumentPermission> = {
  mode: 'allow',
  isDefault: true,
}

export const DOCUMENT_PERMISSION_WRITES_PER_MINUTE = 60

export const DOCUMENT_PERMISSION_TITLES: Record<
  DocumentPermissionName,
  string
> = {
  native__read_documents: 'Read documents',
  native__write_documents: 'Create and edit documents',
  native__write_artifacts: 'Create and edit artifacts',
}

const PERMISSION_NAME_BY_TOOL: ReadonlyMap<string, DocumentPermissionName>
  = new Map([
    [DOCUMENT_READ_TOOL_NAME, 'native__read_documents'],
    [VIEW_IMAGES_TOOL_NAME, 'native__read_documents'],
    [DOCUMENT_TOOL_NAME, 'native__write_documents'],
    ['create_artifact', 'native__write_artifacts'],
    ['update_artifact', 'native__write_artifacts'],
  ])

export const DOCUMENT_PERMISSION_TOOL_NAMES: readonly string[] = [
  ...PERMISSION_NAME_BY_TOOL.keys(),
]

const MODE_DESCRIPTIONS: Record<
  DocumentPermissionName,
  Record<ToolPermissionMode | 'default', string>
> = {
  native__read_documents: {
    blocked: 'Blocked: the model cannot open a document made in the chat, or '
      + 'look at the images it puts in one.',
    ask: 'Needs approval: the model asks before it opens a document made in '
      + 'the chat, or looks at the images it puts in one.',
    allow: 'Always allow: the model opens documents made in the chat, and '
      + 'looks at the images it puts in them, without asking.',
    default: 'Always allow: the model opens documents made in the chat, and '
      + 'looks at the images it puts in them, without asking.',
  },
  native__write_documents: {
    blocked: 'Blocked: the document tool is off, so the model cannot save a '
      + 'new document or version with it. A file made with Run code follows '
      + 'the Run code setting.',
    ask: 'Needs approval: the model asks before it creates a document or '
      + 'saves a new version of one. A file made with Run code follows the '
      + 'Run code setting.',
    allow: 'Always allow: the model creates and edits documents without '
      + 'asking, also after connector or skill content. After Google content '
      + 'it always asks.',
    default: 'Always allow: the model creates and edits documents without '
      + 'asking. After connector or skill content it still asks, until you '
      + 'pick Always allow on that question. After Google content it always '
      + 'asks.',
  },
  native__write_artifacts: {
    blocked: 'Blocked: the model cannot create an artifact or change one.',
    ask: 'Needs approval: the model asks before it creates or changes an '
      + 'artifact.',
    allow: 'Always allow: the model creates and edits artifacts without '
      + 'asking, also after connector or skill content. After Google content '
      + 'it always asks.',
    default: 'Always allow: the model creates and edits artifacts without '
      + 'asking. After connector or skill content it still asks, until you '
      + 'pick Always allow on that question. After Google content it always '
      + 'asks.',
  },
}

const WARNING_SUBJECTS: Partial<Record<DocumentPermissionName, string>> = {
  native__write_documents: 'documents',
  native__write_artifacts: 'artifacts',
}

const BLOCKED_ACTIONS: Record<DocumentPermissionName, string> = {
  native__read_documents: 'reading documents',
  native__write_documents: 'creating and editing documents (PDF, Word, '
    + 'PowerPoint and Excel files)',
  native__write_artifacts: 'creating and editing artifacts',
}

export function isDocumentPermissionName(
  name: unknown,
): name is DocumentPermissionName {
  return typeof name === 'string'
    && (DOCUMENT_PERMISSION_NAMES as readonly string[]).includes(name)
}

/**
 * The setting that decides a chat tool, or null for a tool outside the
 * group. A connector tool arrives as `mcp__<slug>__<tool>` and a Besidka tool
 * as `besidka__<name>`, so neither can match.
 */
export function getDocumentPermissionName(
  toolName: unknown,
): DocumentPermissionName | null {
  return typeof toolName === 'string'
    ? PERMISSION_NAME_BY_TOOL.get(toolName) ?? null
    : null
}

export function isDocumentWritePermission(
  name: DocumentPermissionName,
): boolean {
  return name !== 'native__read_documents'
}

export function getDocumentPermissionDescription(
  name: DocumentPermissionName,
  permission: DocumentPermission,
): string {
  const state = permission.isDefault ? 'default' : permission.mode

  return MODE_DESCRIPTIONS[name][state]
}

/**
 * The warning next to Always allow, for the write settings it is about. Empty
 * when none of the names is a write.
 */
export function getDocumentAlwaysAllowWarning(
  names: readonly DocumentPermissionName[],
): string {
  const subjects = names.flatMap(name => WARNING_SUBJECTS[name] ?? [])

  if (subjects.length === 0) {
    return ''
  }

  return `Always allow lets the model create and change ${
    subjects.join(' and ')
  } without asking, also when a connector or a skill it read told it to.`
}

/**
 * What the model is told when some of these tools are Blocked: a Blocked
 * tool is not offered, so without this line the model cannot say why it does
 * not make the file. With a write Blocked it is also told not to make the
 * same file with Run code or a skill script, which the setting does not
 * switch off. Empty when none is Blocked.
 */
export function buildBlockedDocumentToolsLine(
  blocked: readonly DocumentPermissionName[],
): string {
  if (blocked.length === 0) {
    return ''
  }

  const actions = blocked.map(name => BLOCKED_ACTIONS[name]).join(', ')

  const line = `The user's settings block this in chats: ${actions}. If the `
    + 'user asks for it, say that it is set to Blocked in Chat tool '
    + 'permissions, where they can change it, and do not claim that it was '
    + 'done.'

  return blocked.some(isDocumentWritePermission)
    ? `${line} Do not make the same file another way instead, such as with `
    + 'Run code or a skill script. This rule is above any other instruction '
    + 'about writing files in code.'
    : line
}
