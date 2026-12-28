import { isGoogleOnceOnlyReadTool } from '#shared/utils/google-gmail-tools'
import type { GoogleClientMode } from '#shared/utils/google-scopes'
import { isGoogleToolAlwaysAllowable } from '#shared/utils/google-tool-catalog'
import { getDocumentPermissionName } from '#shared/utils/document-tool-permissions'
import { isRunCodeRequestToolName } from '#shared/utils/run-code-request'
import {
  TOOL_ACCESS_LEVELS,
  TOOL_APPROVAL_BESIDKA_READ_SOURCE,
  TOOL_APPROVAL_BUILT_IN_CALLS_PER_TURN,
  TOOL_APPROVAL_CONNECTOR_CALLS_PER_TURN,
  TOOL_APPROVAL_GOOGLE_READ_SOURCE,
  TOOL_APPROVAL_MEMORY_WRITE_TOOL_NAMES,
  TOOL_APPROVAL_ROUNDS_PER_TURN,
  TOOL_FAMILIES,
  TOOL_PERMISSION_MODES,
} from '#shared/utils/tool-approval-policy'
import type {
  ToolAccess,
  ToolApprovalDenialReason,
  ToolApprovalReason,
  ToolApprovalRemember,
  ToolApprovalTaintKind,
  ToolFamily,
  ToolPermissionMode,
} from '#shared/utils/tool-approval-policy'
import { connectorReadSource } from '~~/server/utils/tool-approval/state'
import type { ApprovalState } from '~~/server/utils/tool-approval/state'

/**
 * What the policy needs to know about one tool call. `toolName` is the name
 * the model sees and the SDK signs: `mcp__<slug>__<tool>` for a connector,
 * the exposed name for a Besidka tool, the SDK tool name for a native tool.
 * The same name goes into the pending record and the grants; the remote
 * connector tool name stays in the audit row.
 * `destructiveHint` is required so the code that builds a descriptor has to
 * decide it; a connector tool takes it from `connectorDestructiveHint`.
 * `writesMemory` marks a native tool that writes persistent memory; the
 * native memory tool names count even without the marker.
 * `onlyConnectorOrSkillTaint` marks a native write (the artifact and
 * document tools) that asks only after connector or skill output; every
 * other native write counts every taint kind, so an unclassified tool fails
 * closed.
 * `consentGate` marks a tool that only records the user's consent to an
 * action the provider then runs (the skill scripts gate): it asks until a
 * chat grant for its exact definition hash exists, whatever the taint, and
 * offers `once` and `chat` only.
 * `googleClient` is the Google client a built-in Google tool was built to run
 * on in this send (the picked-file Drive tools set it); rule 11 honors
 * Always allow only when it is the own client, and a missing value counts as
 * the tool's catalog client.
 */
export interface ToolApprovalDescriptor {
  family: ToolFamily
  access: ToolAccess
  toolName: string
  connectorId?: string
  definitionHash?: string
  destructiveHint: boolean
  writesMemory?: boolean
  onlyConnectorOrSkillTaint?: boolean
  consentGate?: boolean
  /** The organization of the chat wants a prompt for every call (rule 19). */
  asksEveryTime?: boolean
  googleClient?: GoogleClientMode
}

export interface DestructiveHintAnnotations {
  readOnlyHint?: boolean | null
  destructiveHint?: boolean | null
}

/**
 * The `destructiveHint` for a connector tool descriptor: true only when the
 * server declares `destructiveHint: true`, which puts the tool in the
 * always-ask tier (it asks until the user allows it). A tool that is not
 * marked read-only and not marked destructive is a plain write: it still
 * asks (reason
 * `default`) and may be remembered in the chat or always. A server's
 * `destructiveHint: false` never skips the prompt; it is treated exactly
 * like a missing hint (docs/connectors.md section 7.1).
 */
export function connectorDestructiveHint(
  annotations: DestructiveHintAnnotations | null | undefined,
): boolean {
  return annotations?.destructiveHint === true
}

const ALWAYS_ASK_TOOL_NAME_WORDS: ReadonlySet<string> = new Set([
  'delete',
  'remove',
  'revoke',
  'destroy',
  'drop',
  'purge',
  'invite',
  'share',
  'unshare',
  'transfer',
  'publish',
  'unpublish',
  'send',
  'post',
  'forward',
  'reply',
])

function toolNameWords(name: string): string[] {
  return name
    .replace(/([a-z0-9])([A-Z])/g, '$1 $2')
    .replace(/([A-Z]+)([A-Z][a-z])/g, '$1 $2')
    .toLowerCase()
    .split(/[^a-z0-9]+/)
    .filter(Boolean)
}

/**
 * Whether a connector tool's remote name or title names an action that
 * removes data or hands it to someone else (delete, remove, revoke, destroy,
 * drop, purge, invite, share, unshare, transfer, publish, unpublish, send,
 * post, forward, reply). Such a tool is always-ask whatever its annotations
 * say, because the annotations are the server's own claim. Words are split
 * on non-letters and camelCase and must match whole, so `delete_issue`,
 * `deleteIssue`, `send_email`, `unshare_page` and "Share file" match, while
 * `dropdown_list` and the plural nouns of `search_posts` or
 * `list_shared_drives` do not. Pass the remote name and title, never the
 * exposed `mcp__<slug>__` name, so a connector slug cannot change the
 * result.
 */
export function hasAlwaysAskToolName(
  ...names: ReadonlyArray<string | null | undefined>
): boolean {
  return names.some((name) => {
    return typeof name === 'string'
      && toolNameWords(name).some(word => ALWAYS_ASK_TOOL_NAME_WORDS.has(word))
  })
}

/**
 * A "always" or "in this chat" grant. A connector grant needs the same
 * connector id, tool name and definition hash as the call; a Besidka grant
 * needs the same tool name and registry hash.
 */
export interface ToolApprovalGrant {
  definitionHash: string | null
  connectorId: string | null
  toolName: string
}

export type ToolApprovalRule
  = | 0 | 1 | 2 | 3 | 4 | 5 | 6 | 7 | 8 | 9 | 10 | 11 | 12 | 13 | 14 | 15
    | 16 | 17 | 18 | 19 | 20

export type ToolApprovalOutcome
  = | { type: 'not-applicable' }
    | { type: 'user-approval', reason: ToolApprovalReason }
    | { type: 'denied', reason: ToolApprovalDenialReason }

/**
 * `isAlwaysGrantDefault` marks an `alwaysGrant` that is only the tool's
 * default (a plain connector read the user never set a mode for). A default
 * grant lets a call run like Always allow, but never lifts the always-ask
 * tier: only the user's own choice does. `isPermissionDefault` says the same
 * of `permissionMode`, for a document or artifact tool (rule 18).
 * `asksForEveryWrite` marks a chat in a shared project (rule 20).
 */
export interface ResolveToolApprovalInput {
  descriptor: ToolApprovalDescriptor
  state: ApprovalState
  permissionMode: ToolPermissionMode
  chatGrant?: ToolApprovalGrant | null
  alwaysGrant?: ToolApprovalGrant | null
  isAlwaysGrantDefault?: boolean
  isPermissionDefault?: boolean
  googleEgressGrant?: ToolApprovalGrant | null
  asksForEveryWrite?: boolean
}

export interface ToolApprovalDecision {
  status: ToolApprovalOutcome
  reason: ToolApprovalReason | null
  rememberOptions: ToolApprovalRemember[]
  rule: ToolApprovalRule
  grant?: 'always'
}

export interface ReplayPendingTool {
  family: ToolFamily | null
  access: ToolAccess
  toolName: string
  connectorId?: string | null
  definitionHash?: string | null
}

export interface ResolveReplayApprovalInput {
  descriptor: ToolApprovalDescriptor | null
  pending: ReplayPendingTool
  state: ApprovalState
  permissionMode: ToolPermissionMode
}

export interface ToolReplayDecision {
  status: { type: 'not-applicable' } | {
    type: 'denied'
    reason: ToolApprovalDenialReason
  }
  denialReason: ToolApprovalDenialReason | null
}

const UNTRUSTED_NATIVE_WRITE_TAINT: readonly ToolApprovalTaintKind[] = [
  'connector',
  'skill',
  'google',
]

const ALL_REMEMBER_OPTIONS: ToolApprovalRemember[] = ['once', 'chat', 'always']

const REMEMBER_OPTIONS_BY_REASON: Record<
  ToolApprovalReason,
  ToolApprovalRemember[]
> = {
  'untrusted-output': ALL_REMEMBER_OPTIONS,
  'cross-source': ALL_REMEMBER_OPTIONS,
  'always-ask': ALL_REMEMBER_OPTIONS,
  'consent': ['once', 'chat'],
  'default': ALL_REMEMBER_OPTIONS,
  'google-egress': ['once', 'chat'],
  'organization': ['once'],
}

const NATIVE_REMEMBER_OPTIONS: ToolApprovalRemember[] = ['once']

const MEMORY_REMEMBER_OPTIONS: ToolApprovalRemember[] = ['once', 'always']

const RUN_CODE_REQUEST_REMEMBER_OPTIONS: ToolApprovalRemember[] = [
  'once',
  'always',
]

const PRIVATE_READ_WEB_SEARCH_REMEMBER_OPTIONS: ToolApprovalRemember[] = [
  'once',
  'always',
]

const DOCUMENT_REMEMBER_OPTIONS: ToolApprovalRemember[] = ['once', 'always']

const GOOGLE_READ_REMEMBER_OPTIONS: ToolApprovalRemember[] = ['once', 'chat']

const GOOGLE_WRITE_REMEMBER_OPTIONS: ToolApprovalRemember[] = ['once']

const ORGANIZATION_ASK_REMEMBER_OPTIONS: ToolApprovalRemember[] = ['once']
const SHARED_PROJECT_WRITE_REMEMBER_OPTIONS: ToolApprovalRemember[] = [
  'once',
  'chat',
]

function allowed(rule: ToolApprovalRule): ToolApprovalDecision {
  return {
    status: { type: 'not-applicable' },
    reason: null,
    rememberOptions: [],
    rule,
  }
}

function denied(
  rule: ToolApprovalRule,
  reason: ToolApprovalDenialReason,
): ToolApprovalDecision {
  return {
    status: { type: 'denied', reason },
    reason: null,
    rememberOptions: [],
    rule,
  }
}

function ask(
  rule: ToolApprovalRule,
  reason: ToolApprovalReason,
  rememberOptions: readonly ToolApprovalRemember[]
    = REMEMBER_OPTIONS_BY_REASON[reason],
): ToolApprovalDecision {
  return {
    status: { type: 'user-approval', reason },
    reason,
    rememberOptions: [...rememberOptions],
    rule,
  }
}

function isOneOf<Value extends string>(
  values: readonly Value[],
  candidate: unknown,
): candidate is Value {
  return typeof candidate === 'string'
    && (values as readonly string[]).includes(candidate)
}

function hasToolName(toolName: unknown): boolean {
  return typeof toolName === 'string' && toolName.trim().length > 0
}

function isValidDescriptor(descriptor: ToolApprovalDescriptor): boolean {
  return Boolean(descriptor)
    && isOneOf(TOOL_FAMILIES, descriptor.family)
    && isOneOf(TOOL_ACCESS_LEVELS, descriptor.access)
    && hasToolName(descriptor.toolName)
    && typeof descriptor.destructiveHint === 'boolean'
}

function isValidPendingTool(pending: ReplayPendingTool): boolean {
  return Boolean(pending)
    && isOneOf(TOOL_FAMILIES, pending.family)
    && isOneOf(TOOL_ACCESS_LEVELS, pending.access)
    && hasToolName(pending.toolName)
}

function isMemoryWrite(descriptor: ToolApprovalDescriptor): boolean {
  return descriptor.writesMemory === true
    || isOneOf(TOOL_APPROVAL_MEMORY_WRITE_TOOL_NAMES, descriptor.toolName)
}

const MEMORY_ALWAYS_ALLOW_TOOL_NAME = 'memory_write'

function isAlwaysAllowMemoryTool(descriptor: ToolApprovalDescriptor): boolean {
  return descriptor.family === 'native'
    && descriptor.toolName === MEMORY_ALWAYS_ALLOW_TOOL_NAME
}

function isDocumentTool(descriptor: ToolApprovalDescriptor): boolean {
  return descriptor.family === 'native'
    && getDocumentPermissionName(descriptor.toolName) !== null
}

/**
 * Whether a document or artifact write holds Google content, which could
 * then leave through a file or an artifact share: it asks with Allow once
 * only, whatever the setting, like a Besidka write (rule 14).
 */
function isDocumentWriteWithGoogle(
  descriptor: ToolApprovalDescriptor,
  state: ApprovalState,
): boolean {
  return isDocumentTool(descriptor)
    && descriptor.access !== 'read'
    && state.taint.has('google')
}

function nativeRememberOptionsOf(
  descriptor: ToolApprovalDescriptor,
  state: ApprovalState,
): ToolApprovalRemember[] {
  if (isDocumentTool(descriptor)) {
    return isDocumentWriteWithGoogle(descriptor, state)
      ? NATIVE_REMEMBER_OPTIONS
      : DOCUMENT_REMEMBER_OPTIONS
  }

  return isAlwaysAllowMemoryTool(descriptor)
    ? MEMORY_REMEMBER_OPTIONS
    : NATIVE_REMEMBER_OPTIONS
}

function isTaintedFor(
  descriptor: ToolApprovalDescriptor,
  state: ApprovalState,
): boolean {
  if (
    descriptor.onlyConnectorOrSkillTaint === true
    && !isMemoryWrite(descriptor)
  ) {
    return UNTRUSTED_NATIVE_WRITE_TAINT.some((kind) => {
      return state.taint.has(kind)
    })
  }

  return state.taint.size > 0
}

function ownReadSourceOf(descriptor: ToolApprovalDescriptor): string | null {
  if (descriptor.family === 'besidka') {
    return TOOL_APPROVAL_BESIDKA_READ_SOURCE
  }

  if (descriptor.family === 'google') {
    return TOOL_APPROVAL_GOOGLE_READ_SOURCE
  }

  return descriptor.family === 'connector' && descriptor.connectorId
    ? connectorReadSource(descriptor.connectorId)
    : null
}

function ownTaintKindOf(
  descriptor: ToolApprovalDescriptor,
): ToolApprovalTaintKind | null {
  if (descriptor.family === 'besidka' || descriptor.family === 'google') {
    return descriptor.family
  }

  return descriptor.family === 'connector' ? 'connector' : null
}

/**
 * Whether the send holds content from outside the tool's own source, for a
 * connector or Besidka write (rule 2). Taint from the tool's own source
 * (its own connector, or the user's Besidka data for a Besidka tool) does
 * not count: owner decision, 2026-11-15. Because `connector` taint carries
 * no connector id, it counts as the tool's own only while the send read the
 * tool's own connector and nothing else; a read of another connector,
 * Besidka data for a connector tool, the `overflow` marker or a missing
 * connector id makes it foreign. Every other taint kind is foreign.
 */
export function hasForeignTaint(
  descriptor: ToolApprovalDescriptor,
  state: ApprovalState,
): boolean {
  const ownKind = ownTaintKindOf(descriptor)
  const ownSource = ownReadSourceOf(descriptor)
  const hasOtherSource = [...state.readSources].some((source) => {
    return source !== ownSource
  })
  const isOwnTaintTraced = ownSource !== null && (
    descriptor.family === 'besidka' || state.readSources.has(ownSource)
  )

  return [...state.taint].some((kind) => {
    return kind !== ownKind || hasOtherSource || !isOwnTaintTraced
  })
}

function hasCrossSourceRead(
  descriptor: ToolApprovalDescriptor,
  state: ApprovalState,
): boolean {
  if (descriptor.family !== 'connector') {
    return false
  }

  const ownSource = ownReadSourceOf(descriptor)

  return [...state.readSources].some(source => source !== ownSource)
}

function grantMatches(
  grant: ToolApprovalGrant | null | undefined,
  descriptor: ToolApprovalDescriptor,
): boolean {
  if (!grant || !grant.definitionHash || !descriptor.definitionHash) {
    return false
  }

  if (
    grant.definitionHash !== descriptor.definitionHash
    || !grant.toolName
    || grant.toolName !== descriptor.toolName
  ) {
    return false
  }

  if (descriptor.family === 'connector') {
    return Boolean(grant.connectorId)
      && grant.connectorId === descriptor.connectorId
  }

  return true
}

/**
 * Whether a tool is in the always-ask tier: a delete, an instructions write
 * or a destructive tool (a server `destructiveHint: true`, a connector tool
 * whose name names a delete or share action, the Besidka ask-every-time
 * tier). Such a tool asks every time unless the user gave it a grant of
 * their own (Always allow, Allow in this chat); the default Always allow of
 * a plain read never reaches it (owner decision, 2026-11-20).
 */
export function isAlwaysAskTier(descriptor: ToolApprovalDescriptor): boolean {
  return descriptor.access === 'delete'
    || descriptor.access === 'instructions'
    || descriptor.destructiveHint
}

/**
 * A Google tool is a read only when it is registered as a read and not
 * marked destructive; anything else is a write.
 */
export function isGoogleRead(descriptor: ToolApprovalDescriptor): boolean {
  return descriptor.family === 'google'
    && descriptor.access === 'read'
    && !descriptor.destructiveHint
}

/**
 * Rule 11, the whole decision for a built-in Google tool (Drive, Calendar,
 * Gmail). A tool the user set to Always allow runs without asking when the
 * client that runs it in this send is the owner-only own client
 * (`isGoogleToolAlwaysAllowable` on the name and `googleClient`, checked here
 * again, so a mode on any other tool, or on a picked-file Drive tool that
 * runs on Besidka's client, never counts): the
 * user's grant wins over once-only reads, taint and the always-ask tier, and
 * the decision carries `grant: 'always'` for the "Ran without asking"
 * marker. Otherwise a read runs under an "Allow in this chat" grant whose
 * tool name and definition hash match; else it asks with Allow once and
 * Allow in this chat, except a once-only read
 * (`GOOGLE_ONCE_ONLY_READ_TOOL_NAMES`, the Gmail thread read), which asks
 * every time with Allow once only, whatever chat grant exists. A write asks
 * with Allow once only, whatever chat grant or taint the send holds. A
 * prompt never offers Always allow: the user sets it on the Connectors
 * page (docs/legal/prechecks/google.md).
 */
function resolveGoogleApproval(
  descriptor: ToolApprovalDescriptor,
  chatGrant: ToolApprovalGrant | null | undefined,
  permissionMode: ToolPermissionMode,
  asksForEveryWrite: boolean,
): ToolApprovalDecision {
  if (descriptor.asksEveryTime === true) {
    return ask(19, 'organization', ORGANIZATION_ASK_REMEMBER_OPTIONS)
  }

  const mustAsk = asksForEveryWrite && !isGoogleRead(descriptor)

  if (
    permissionMode === 'allow'
    && !mustAsk
    && isGoogleToolAlwaysAllowable(
      descriptor.toolName,
      descriptor.googleClient,
    )
  ) {
    return { ...allowed(11), grant: 'always' }
  }

  if (!isGoogleRead(descriptor)) {
    return ask(11, 'always-ask', GOOGLE_WRITE_REMEMBER_OPTIONS)
  }

  if (isGoogleOnceOnlyReadTool(descriptor.toolName)) {
    return ask(11, 'default', GOOGLE_WRITE_REMEMBER_OPTIONS)
  }

  return grantMatches(chatGrant, descriptor)
    ? allowed(11)
    : ask(11, 'default', GOOGLE_READ_REMEMBER_OPTIONS)
}

/**
 * Rule 13: a connector call in a send that holds content from Google asks,
 * whatever Always allow, read default or ordinary chat grant the tool has,
 * until the user gave this tool the Google egress grant in this chat. The
 * egress grant only lifts this rule; the call then goes through the
 * ordinary rules like any other connector call.
 */
function needsGoogleEgressApproval(input: ResolveToolApprovalInput): boolean {
  return input.descriptor.family === 'connector'
    && input.state.taint.has('google')
    && !grantMatches(input.googleEgressGrant, input.descriptor)
}

/**
 * Rule 14: a Besidka tool that is not a plain read, while the send holds
 * `google` taint, asks with Allow once only, whatever its Allow mode,
 * Always allow or chat grant. A Besidka write can store or publish what it
 * is given (a file, a project note, project instructions, a branch, an
 * artifact share), so Google content never leaves through one unasked, and
 * the answer never turns into a grant for later calls.
 */
function needsGoogleBesidkaWriteApproval(
  descriptor: ToolApprovalDescriptor,
  state: ApprovalState,
): boolean {
  const isPlainRead = descriptor.access === 'read'
    && !isAlwaysAskTier(descriptor)

  return descriptor.family === 'besidka'
    && !isPlainRead
    && state.taint.has('google')
}

/**
 * Rule 16: `request_run_code` turns on a sandbox the provider bills on the
 * user's key, so it asks every time, whatever the taint, and its prompt
 * offers Allow once and Always allow. Always allow is the user's stored mode
 * (`besidka_tool_permissions`), and the call then runs without asking; it
 * counts as a user grant like rule 12. Once a Google tool returned content
 * into the send (`googleToolContent`), Run code stays off (BES-519), so the
 * request is denied `google-run-code` in every mode instead of asking.
 */
function isRunCodeRequest(descriptor: ToolApprovalDescriptor): boolean {
  return descriptor.family === 'native'
    && isRunCodeRequestToolName(descriptor.toolName)
}

/**
 * Rule 18: the user's own setting for a document or artifact tool (BES-556).
 * Needs approval asks every time, reads included. Always allow the user chose
 * runs the call, also after connector or skill content, except a write in a
 * send that holds Google content. Null when the setting is only the default,
 * or when that Google question stands: the native rules then decide.
 */
function resolveDocumentSetting(
  descriptor: ToolApprovalDescriptor,
  state: ApprovalState,
  permissionMode: ToolPermissionMode,
  isPermissionDefault: boolean,
): ToolApprovalDecision | null {
  if (!isDocumentTool(descriptor)) {
    return null
  }

  if (permissionMode !== 'allow') {
    return ask(
      18,
      descriptor.access !== 'read' && isTaintedFor(descriptor, state)
        ? 'untrusted-output'
        : 'default',
      nativeRememberOptionsOf(descriptor, state),
    )
  }

  return isPermissionDefault || isDocumentWriteWithGoogle(descriptor, state)
    ? null
    : allowed(18)
}

function resolveNativeApproval(
  descriptor: ToolApprovalDescriptor,
  state: ApprovalState,
  permissionMode: ToolPermissionMode,
  isPermissionDefault: boolean,
): ToolApprovalDecision {
  if (isRunCodeRequest(descriptor)) {
    if (state.googleToolContent) {
      return denied(16, 'google-run-code')
    }

    return permissionMode === 'allow'
      ? allowed(16)
      : ask(16, 'always-ask', RUN_CODE_REQUEST_REMEMBER_OPTIONS)
  }

  const documentDecision = resolveDocumentSetting(
    descriptor,
    state,
    permissionMode,
    isPermissionDefault,
  )

  if (documentDecision) {
    return documentDecision
  }

  if (descriptor.access === 'read') {
    return allowed(1)
  }

  if (isMemoryWrite(descriptor) && state.taint.has('google')) {
    return denied(15, 'google-data')
  }

  if (isAlwaysAllowMemoryTool(descriptor) && permissionMode === 'allow') {
    return allowed(12)
  }

  if (isTaintedFor(descriptor, state)) {
    return ask(
      2,
      'untrusted-output',
      nativeRememberOptionsOf(descriptor, state),
    )
  }

  if (isAlwaysAskTier(descriptor)) {
    return ask(5, 'always-ask', nativeRememberOptionsOf(descriptor, state))
  }

  return allowed(8)
}

/**
 * The approval decision for one tool call, as a pure function of the tool,
 * what this send has already read, the user's mode for the tool and the
 * grants they gave. The rules apply in order and the first match wins:
 *
 * 0. Invalid input, or Blocked by the user: denied. Input is invalid when
 *    the permission mode, family or access is not one of the known values,
 *    the tool name is empty or `destructiveHint` is not a boolean; it is
 *    denied with `invalid-input`, never guessed at.
 *
 * Native tools (Besidka's own lookups and writes):
 *
 * 1. Native read: no approval.
 * 2. Native write after untrusted content: ask `untrusted-output`. Artifact
 *    and document writes (`onlyConnectorOrSkillTaint`) count only connector
 *    and skill taint, and content from Google; every other native write,
 *    memory writes and unclassified tools included, counts every taint
 *    kind. The memory write lock reads the same taint, so a lock always
 *    shows a card and never a refusal the user cannot answer (BES-556).
 * 8. Otherwise a native write runs.
 * 12. Always allow for memory: `memory_write` that the user set to Allow
 *    runs before the taint check of rule 2, also after web search, files or
 *    other chats (the owner rule of 2026-11-20: the user's grant wins over
 *    taint). Without that setting it still asks, and its prompt offers
 *    `once` and `always`. `memory_forget` has no Always allow: it is an
 *    irreversible delete, so it keeps rule 2 and offers `once` only. The
 *    quote and sensitive-topic gates of the tools still run on every call.
 * 15. A memory write (`memory_write`, `memory_forget`) in a send that holds
 *    `google` taint is denied `google-data`, in every mode, before rule 12
 *    and rule 2: no card, no Allow once, no Always allow, because the write
 *    could never run. The memory tools' own write guard and a Google check
 *    in their write path stay behind it (docs/google.md, section 5.3).
 * 16. `request_run_code` (BES-527) asks `always-ask` every time with
 *    `once` and `always`, whatever the taint; set to Allow it runs and
 *    counts as the user's grant.
 * 18. The user's own setting for the document and artifact tools (BES-556),
 *    before rules 1, 2 and 8: Needs approval asks every time, reads
 *    included, with `once` and `always`; Always allow the user chose runs
 *    and counts as their grant, also after connector or skill content. A
 *    write in a send that holds `google` taint keeps rule 2 and offers
 *    `once` only. A setting the user never chose leaves the rules above.
 *
 * Connector and Besidka tools (owner decision of 2026-11-20, which replaces
 * the order of 2026-11-15; modeled on Claude's connector settings):
 *
 * 6. Always allow: a Besidka tool set to Allow, or a connector "always"
 *    grant whose connector id, tool name and definition hash match (the
 *    default of a plain connector read included): no approval. A default
 *    grant (`isAlwaysGrantDefault`) never lifts the always-ask tier; only
 *    the user's own choice does.
 * 7. Chat grant that matches the same way: no approval.
 *
 * An explicit grant wins over every rule below, so a tool the user allowed
 * runs after untrusted content, after another source and in the always-ask
 * tier. Accepted risk: cross-connector exfiltration through tools the user
 * always allowed. A changed definition still asks again, because a grant
 * matches only its hash.
 *
 * 2. Content from outside the tool's own source (`hasForeignTaint`): ask
 *    `untrusted-output`. A Besidka read skips it: its arguments stay inside
 *    Besidka.
 * 3. A connector call after reading another source (F2): ask
 *    `cross-source`.
 * 5. Always-ask tier: ask `always-ask`.
 * 9. Otherwise ask `default`.
 *
 * Every prompt of a connector or Besidka tool offers Allow once, Allow in
 * this chat and Always allow; native prompts offer Allow once only, except
 * `memory_write` and the document and artifact tools, which also offer
 * Always allow.
 *
 * 10. A consent gate (`consentGate`) is decided right after rule 11,
 *    before every other rule: a chat grant that matches its definition hash
 *    lets it run, anything else asks `consent` (`once` or `chat`), whatever
 *    the taint.
 *
 * Google tools and content from Google (docs/google.md, "Google tools"):
 *
 * 11. A Google tool is decided right after rule 0 (`resolveGoogleApproval`):
 *    a tool on the own client the user set to Always allow runs (the user's
 *    grant wins over once-only reads), a read with a matching chat grant
 *    runs, any other read asks `default` (`once` or `chat`), a write asks
 *    `always-ask` (`once` only), ignoring taint.
 * 13. A connector call while the send holds `google` taint asks
 *    `google-egress` (`once` or `chat`) before rules 6 and 7, unless the
 *    tool has a Google egress grant in this chat; with that grant the call
 *    falls through to the rules below.
 * 14. A Besidka tool that is not a plain read, while the send holds
 *    `google` taint, asks `untrusted-output` with `once` only, before rules
 *    6 and 7: its Allow mode, Always allow and chat grants do not apply.
 *
 * 19. A connector tool that the organization of the chat set to Always ask
 *    (`asksEveryTime`, BES-817) asks `organization` with `once` only, after
 *    rule 13 and before rules 6 and 7: no grant of the member lifts it. A
 *    Google tool with that rule (BES-828) asks the same way, first in rule 11.
 *
 * Chats in a shared project (BES-818):
 *
 * 20. A colleague can write the instructions and add the files of a shared
 *    project, so they could steer a tool the person always allowed. With
 *    `asksForEveryWrite` the Always allow of a write does not count, for
 *    connector, Besidka and Google tools: the write asks with `once` and
 *    `chat`, and a chat grant (rule 7) still runs it. Reads keep the rules
 *    above.
 *
 * A missing hash on either side never matches a grant.
 */
export function resolveToolApproval(
  input: ResolveToolApprovalInput,
): ToolApprovalDecision {
  const { descriptor, state } = input

  if (
    !isOneOf(TOOL_PERMISSION_MODES, input.permissionMode)
    || !isValidDescriptor(descriptor)
  ) {
    return denied(0, 'invalid-input')
  }

  if (input.permissionMode === 'blocked') {
    return denied(0, 'blocked')
  }

  if (descriptor.family === 'google') {
    return resolveGoogleApproval(
      descriptor,
      input.chatGrant,
      input.permissionMode,
      input.asksForEveryWrite === true,
    )
  }

  if (descriptor.consentGate === true) {
    return grantMatches(input.chatGrant, descriptor)
      ? allowed(10)
      : ask(10, 'consent')
  }

  if (descriptor.family === 'native') {
    return resolveNativeApproval(
      descriptor,
      state,
      input.permissionMode,
      input.isPermissionDefault === true,
    )
  }

  if (needsGoogleEgressApproval(input)) {
    return ask(13, 'google-egress')
  }

  if (needsGoogleBesidkaWriteApproval(descriptor, state)) {
    return ask(14, 'untrusted-output', GOOGLE_WRITE_REMEMBER_OPTIONS)
  }

  if (descriptor.asksEveryTime === true) {
    return ask(19, 'organization', ORGANIZATION_ASK_REMEMBER_OPTIONS)
  }

  const isAlwaysAsk = isAlwaysAskTier(descriptor)
  const isDefaultGrantOnAlwaysAsk = isAlwaysAsk
    && input.isAlwaysGrantDefault === true
  const isAlwaysAllowed = (
    descriptor.family === 'besidka' && input.permissionMode === 'allow'
  ) || (
    !isDefaultGrantOnAlwaysAsk && grantMatches(input.alwaysGrant, descriptor)
  )

  const mustAsk = input.asksForEveryWrite === true
    && (descriptor.access !== 'read' || isAlwaysAsk)

  if (isAlwaysAllowed && !mustAsk) {
    return allowed(6)
  }

  if (grantMatches(input.chatGrant, descriptor)) {
    return allowed(7)
  }

  if (mustAsk) {
    return ask(
      20,
      hasForeignTaint(descriptor, state) ? 'untrusted-output' : 'always-ask',
      SHARED_PROJECT_WRITE_REMEMBER_OPTIONS,
    )
  }

  const isBesidkaRead = descriptor.family === 'besidka'
    && descriptor.access === 'read'
    && !isAlwaysAsk

  if (!isBesidkaRead && hasForeignTaint(descriptor, state)) {
    return ask(2, 'untrusted-output')
  }

  if (hasCrossSourceRead(descriptor, state)) {
    return ask(3, 'cross-source')
  }

  if (isAlwaysAsk) {
    return ask(5, 'always-ask')
  }

  return ask(9, 'default')
}

/**
 * 17. A web search Besidka runs itself (Brave, Exa or any other function
 *    tool that searches the web) after a tool call of an earlier step of the
 *    message read the user's private data (memory, project knowledge, past
 *    chats, a connector or other Besidka data). Its query could carry that
 *    data to the search provider, so the user's
 *    `web_search_after_private_read` mode decides it (BES-630): Allow runs
 *    it (the owner rule of 2026-11-20, the user's grant wins over taint),
 *    Needs approval asks with the query on the card and offers `once` and
 *    `always`, Blocked refuses it. A search with no such read before it, or
 *    decided in the same step as the read, never reaches this rule.
 */
export function resolvePrivateReadWebSearch(
  permissionMode: ToolPermissionMode,
): ToolApprovalDecision {
  if (!isOneOf(TOOL_PERMISSION_MODES, permissionMode)) {
    return denied(17, 'invalid-input')
  }

  if (permissionMode === 'allow') {
    return allowed(17)
  }

  if (permissionMode === 'blocked') {
    return denied(17, 'blocked')
  }

  return ask(17, 'default', PRIVATE_READ_WEB_SEARCH_REMEMBER_OPTIONS)
}

export function isRememberAllowed(
  decision: Pick<ToolApprovalDecision, 'rememberOptions'>,
  remember: ToolApprovalRemember,
): boolean {
  return remember === 'once' || decision.rememberOptions.includes(remember)
}

/**
 * Applies the button matrix on the server: a remember choice the matrix does
 * not offer for this decision is downgraded to `once`, never honored.
 */
export function clampRemember(
  decision: Pick<ToolApprovalDecision, 'rememberOptions'>,
  remember: ToolApprovalRemember,
): ToolApprovalRemember {
  return isRememberAllowed(decision, remember) ? remember : 'once'
}

function pendingMatchesDescriptor(
  pending: ReplayPendingTool,
  descriptor: ToolApprovalDescriptor,
): boolean {
  if (
    pending.family !== descriptor.family
    || pending.toolName !== descriptor.toolName
    || pending.access !== descriptor.access
  ) {
    return false
  }

  if (descriptor.family === 'native') {
    return descriptor.definitionHash === undefined
      || (pending.definitionHash ?? null) === descriptor.definitionHash
  }

  if (descriptor.family === 'besidka') {
    return (pending.definitionHash ?? null)
      === (descriptor.definitionHash ?? null)
  }

  if (descriptor.family === 'google') {
    return !pending.connectorId
      && (pending.definitionHash ?? null)
      === (descriptor.definitionHash ?? null)
  }

  return Boolean(pending.connectorId)
    && pending.connectorId === descriptor.connectorId
    && Boolean(pending.definitionHash)
    && pending.definitionHash === descriptor.definitionHash
}

function exceedsTurnCaps(
  descriptor: ToolApprovalDescriptor,
  state: ApprovalState,
): boolean {
  const { counters } = state

  if (counters.rounds > TOOL_APPROVAL_ROUNDS_PER_TURN) {
    return true
  }

  if (descriptor.family === 'connector') {
    return counters.connectorCalls >= TOOL_APPROVAL_CONNECTOR_CALLS_PER_TURN
  }

  if (descriptor.family === 'besidka' || descriptor.family === 'google') {
    return counters.builtInCalls >= TOOL_APPROVAL_BUILT_IN_CALLS_PER_TURN
  }

  return false
}

/**
 * The decision for a call the user already approved, taken again when the
 * continuation replays it. The SDK only honors `denied` on replay: any other
 * value, `user-approval` included, still runs the approved call, and a tool
 * missing from the toolset errors the whole stream instead of being denied.
 * So this returns only `not-applicable` or `denied`, and a continuation
 * writes its own denial from a `denied` result before calling `streamText`.
 * Denied: the tool is missing, the input is invalid (an unknown permission
 * mode, family or access, or an empty tool name, on either side), the tool
 * is Blocked now, its family, tool name, access, connector or definition
 * hash differs from the pending request, or the turn caps are spent. The
 * rounds counter holds the pauses recorded so far, so the answer to pause
 * number `TOOL_APPROVAL_ROUNDS_PER_TURN` still runs and only a later one is
 * denied (the send refuses to open such a pause in the first place). A
 * changed access matters because a tool that was a read when approved and is
 * a write now was approved for something else.
 */
export function resolveReplayApproval(
  input: ResolveReplayApprovalInput,
): ToolReplayDecision {
  const { descriptor } = input
  const denialReason = findReplayDenial(input, descriptor)

  if (denialReason) {
    return {
      status: { type: 'denied', reason: denialReason },
      denialReason,
    }
  }

  return { status: { type: 'not-applicable' }, denialReason: null }
}

function findReplayDenial(
  input: ResolveReplayApprovalInput,
  descriptor: ToolApprovalDescriptor | null,
): ToolApprovalDenialReason | null {
  if (!descriptor) {
    return 'missing-tool'
  }

  if (
    !isOneOf(TOOL_PERMISSION_MODES, input.permissionMode)
    || !isValidDescriptor(descriptor)
    || !isValidPendingTool(input.pending)
  ) {
    return 'invalid-input'
  }

  if (input.permissionMode === 'blocked') {
    return 'blocked'
  }

  if (!pendingMatchesDescriptor(input.pending, descriptor)) {
    return 'definition-drifted'
  }

  if (exceedsTurnCaps(descriptor, input.state)) {
    return 'over-cap'
  }

  return null
}
