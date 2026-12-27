import { desc, eq } from 'drizzle-orm'
import { createError } from 'evlog'
import {
  SKILL_MCP_DELETE_BATCH,
  SKILL_MCP_FILE_MAX_CHARS,
  SKILL_MCP_FILES_MAX,
  SKILL_ARGUMENT_HINT_MAX,
  SKILL_MCP_LIST_LIMIT_MAX,
  SKILL_MCP_READS_PER_HOUR,
  SKILL_MCP_WRITES_PER_HOUR,
  SKILL_MCP_ARCHIVE_MAX_BYTES,
} from '#shared/utils/skills-policy'
import { sanitizeConnectorText } from '#shared/utils/connectors-text'
import { SKILL_DESCRIPTION_MAX } from '#shared/utils/skills/frontmatter'
import { isSkillVersionFromGoogleChat } from '#shared/utils/skills/google-chat-update'
import type { SkillChange } from '#shared/utils/skills/edit'
import * as schema from '~~/server/db/schema'
import { createAuthRateLimitStorage } from '~~/server/utils/auth-rate-limit'
import {
  evaluateFeature,
  getFeatureEvaluationConfig,
  isFeatureActive,
  loadFeatureRules,
  loadUserFeatureState,
} from '~~/server/utils/features/evaluate'
import type { FeatureKv } from '~~/server/utils/features/evaluate'
import type { LoggerLike } from '~~/server/utils/files/logger'
import {
  clampMcpLimit,
  createInvalidMcpCursorError,
} from '~~/server/utils/mcp/private/chats'
import { toIsoTimestamp } from '~~/server/utils/mcp/private/text'
import {
  readable,
  withReadableDetails,
} from '~~/server/utils/mcp/readable-error'
import { deleteUserSkill } from '~~/server/utils/skills/cleanup'
import { acceptPendingSkillVersion } from '~~/server/utils/skills/pending'
import { isDecodableSkillPublicId } from '~~/server/utils/skills/ids'
import { commitSkillImport } from '~~/server/utils/skills/import/commit'
import { previewGithubImport } from '~~/server/utils/skills/import/github-preview'
import { createSkillImportPreview } from '~~/server/utils/skills/import/preview'
import { enforceSkillImportLimitForTool } from '~~/server/utils/skills/import/rate-limit'
import type {
  SkillStageBucket,
  SkillStageKv,
} from '~~/server/utils/skills/import/stage'
import {
  createSkillSourceVersion,
  readSkillArchive,
} from '~~/server/utils/skills/import/zip'
import type { SpaceId } from '~~/server/utils/spaces/filters'
import {
  createSkillForMcpClient,
  renameSkillForMcpClient,
  setSkillCommandForMcpClient,
  stageSkillUpdateForMcpClient,
  toMcpSkillFindings,
} from '~~/server/utils/skills/versions/mcp'
import type {
  McpSkillCommandResult,
  McpSkillFileInput,
  McpSkillFinding,
} from '~~/server/utils/skills/versions/mcp'
import { resolveSkillCommand } from '~~/server/utils/skills/versions/settings'
import {
  findOwnedSkillByReference,
  loadOwnedSkill,
  loadVersionFiles,
  loadVersionRow,
  readBlobText,
} from '~~/server/utils/skills/versions/read'
import type { SkillRow } from '~~/server/utils/skills/versions/read'
import type { SkillWriteBucket } from '~~/server/utils/skills/versions/write'

type DbClient = ReturnType<typeof useDb>

export const MCP_SKILL_LIST_DEFAULT_LIMIT = 20
export const MCP_SKILL_LIST_MAX_LIMIT = SKILL_MCP_LIST_LIMIT_MAX
export const MCP_SKILL_FILES_MAX = SKILL_MCP_FILES_MAX
export const MCP_SKILL_FILE_MAX_CHARS = SKILL_MCP_FILE_MAX_CHARS
export const MCP_SKILL_DELETE_MAX = SKILL_MCP_DELETE_BATCH
export const MCP_SKILL_COPY_LEFT_MESSAGE = 'The skills in providerCopyFailed '
  + 'are deleted in Besidka, but their copy may still be in the Anthropic '
  + 'workspace of the user. Tell the user to delete it in the Anthropic '
  + 'Console, under Skills, by the names in copyNames.'
export const MCP_SKILL_ID_PATTERN = /^[A-Za-z0-9]{1,64}$/
export const MCP_SKILL_REFERENCE_PATTERN = /^[A-Za-z0-9-]{1,64}$/
export const MCP_SKILL_REFERENCE_DESCRIPTION = 'Skill id from list_skills, or '
  + 'the exact name of the skill'
export const MCP_SKILL_NOT_FOUND_MESSAGE = 'Skill not found. Use list_skills '
  + 'to see your skills and their ids.'
export const MCP_SKILLS_UNAVAILABLE_MESSAGE
  = 'Skills are not available for this account.'
export const MCP_SKILL_FINDINGS_SHOWN = 100

const SKILLS_FLAG = 'skills'
const SKILLS_IMPORT_URL_FLAG = 'skills.import-url'
const ARCHIVE_FILE_NAME_PATTERN = /\.(?:zip|skill)$/i
const BASE64_PATTERN = /^[A-Za-z0-9+/]*={0,2}$/
const SKILLS_PAGE_PATH = '/chats/skills'
const LIST_CURSOR_PREFIX = 'skills:'
const MAX_LIST_OFFSET = 1000
const WRITE_LIMIT_KEY_PREFIX = 'mcp:rate-limit:skill-writes'
const READ_LIMIT_KEY_PREFIX = 'mcp:rate-limit:skill-reads'
const BUDGET_WINDOW_SECONDS = 60 * 60
const BUDGET_UNAVAILABLE_RETRY_SECONDS = 60

export type McpSkillKind = 'skill' | 'command'

export const SKILL_PENDING_GOOGLE_VERSION_MESSAGE = 'This version was written '
  + 'in a chat that holds Google data and waits until the user accepts it, '
  + 'so it cannot be read here before that. Read the current version instead.'

export interface McpSkillContext {
  db: DbClient
  kv: FeatureKv & SkillStageKv
  bucket: SkillWriteBucket & SkillStageBucket
  userId: number
  spaceId: SpaceId
  clientId: string
  logger: LoggerLike
  siteUrl: string
  /**
   * The user approved this very call in a chat and saw everything it saves,
   * so its update is accepted at once. Never set over MCP, where the user
   * answers a question instead (`updateMcpSkillWithQuestion`).
   */
  acceptsUpdate?: boolean
  isGoogleDerived?: () => boolean
}

export interface McpSkillListInput {
  cursor?: string
  limit?: number
  kind?: McpSkillKind
}

export interface McpSkillGetInput {
  id: string
  version?: number
  path?: string
}

export interface McpSkillCreateInput {
  files: McpSkillFileInput[]
  argumentHint?: string
  command?: string | null
}

export interface McpSkillUpdateInput {
  id: string
  baseVersion?: number
  changes?: SkillChange[]
  command?: string | null
}

export interface McpSkillImportInput {
  url?: string
  path?: string
  archiveBase64?: string
  fileName?: string
  asUpdateOf?: string
  name?: string
  command?: string | null
}

export interface McpSkillRenameInput {
  id: string
  name: string
}

export interface McpSkillDeleteInput {
  ids: string[]
}

export interface McpSkillSummary {
  id: string
  name: string
  description: string
  enabled: boolean
  status: string
  licenseClass: string
  sourceKind: string
  sourceUrl: string | null
  sourceRef: string | null
  version: number
  pendingVersion: number | null
  filesCount: number
  bytes: number
  createdVia: string
  modelInvocable: boolean
  slashCommand: boolean
  command: string | null
  argumentHint: string | null
  updatedAt: string | null
}

function createUnavailableError() {
  return createError({
    message: MCP_SKILLS_UNAVAILABLE_MESSAGE,
    status: 404,
    why: 'feature_unavailable',
  })
}

function createNotFoundError() {
  return createError({
    status: 404,
    message: MCP_SKILL_NOT_FOUND_MESSAGE,
  })
}

export function buildReviewUrl(siteUrl: string, skillId: string): string {
  return `${siteUrl}${SKILLS_PAGE_PATH}?skill=${encodeURIComponent(skillId)}`
}

/**
 * The link that opens the update dialog itself, with the diff and one Accept
 * button, instead of the skill's page.
 */
export function buildUpdateReviewUrl(siteUrl: string, skillId: string): string {
  return `${buildReviewUrl(siteUrl, skillId)}&review=1`
}

function createTooManyCallsError(
  what: string,
  max: number,
  retryAfter: number | null,
) {
  const wait = retryAfter === null ? 'a while' : `${retryAfter} seconds`

  return createError({
    status: 429,
    message: `Too many ${what} through connected apps. At most ${max} an `
      + `hour. Wait ${wait} and try again.`,
  })
}

async function consumeHourlyBudget(
  kv: FeatureKv,
  userId: number,
  keyPrefix: string,
  max: number,
  what: string,
): Promise<void> {
  let result: { allowed: boolean, retryAfter: number | null }

  try {
    result = await createAuthRateLimitStorage(
      kv as never,
      keyPrefix,
    ).consume(String(userId), {
      window: BUDGET_WINDOW_SECONDS,
      max,
    })
  } catch {
    throw createTooManyCallsError(
      what,
      max,
      BUDGET_UNAVAILABLE_RETRY_SECONDS,
    )
  }

  if (!result.allowed) {
    throw createTooManyCallsError(what, max, result.retryAfter)
  }
}

/**
 * Checks the caller's `skills` flag without a request, like the app routes.
 * Any failure is the same generic 404 and runs before an id is looked at, so
 * a tool never reveals whether an id exists. The flag is checked here and
 * not with the toolkit's per-tool `enabled` guard, which would hide the
 * tools from anonymous `tools/list`.
 */
export async function assertMcpSkillsAvailable(
  context: Pick<McpSkillContext, 'db' | 'kv' | 'userId' | 'logger'>,
): Promise<void> {
  if (!await isMcpSkillFeatureActive(context, SKILLS_FLAG)) {
    throw createUnavailableError()
  }
}

async function isMcpSkillFeatureActive(
  context: Pick<McpSkillContext, 'db' | 'kv' | 'userId' | 'logger'>,
  flag: string,
): Promise<boolean> {
  const [rules, userState] = await Promise.all([
    loadFeatureRules(context.kv, context.db, context.logger),
    loadUserFeatureState(context.db, context.userId),
  ])
  const resolution = await evaluateFeature(flag, {
    rules,
    userState,
    config: getFeatureEvaluationConfig(),
  })

  return isFeatureActive(flag, resolution, userState, null)
}

function createInvalidInputError(message: string) {
  return createError({ status: 400, message })
}

/**
 * One hourly counter shared by create, update and rename, taken only when a
 * call has passed its checks and is about to write, so a refused call costs
 * nothing. The KV counter is not atomic, and it fails closed: when KV cannot
 * be read or written the call is refused with a 429 instead of being let
 * through uncounted.
 */
export async function enforceMcpSkillWriteLimit(
  context: Pick<McpSkillContext, 'kv' | 'userId'>,
): Promise<void> {
  await consumeHourlyBudget(
    context.kv,
    context.userId,
    WRITE_LIMIT_KEY_PREFIX,
    SKILL_MCP_WRITES_PER_HOUR,
    'skill changes',
  )
}

/**
 * A loose hourly cap on `list_skills` and `get_skill`, on top of the
 * per-minute limit of every private tool, because a read can fetch a file
 * from storage.
 */
export async function enforceMcpSkillReadLimit(
  context: Pick<McpSkillContext, 'kv' | 'userId'>,
): Promise<void> {
  await consumeHourlyBudget(
    context.kv,
    context.userId,
    READ_LIMIT_KEY_PREFIX,
    SKILL_MCP_READS_PER_HOUR,
    'skill reads',
  )
}

function encodeListCursor(offset: number): string {
  return btoa(`${LIST_CURSOR_PREFIX}${offset}`)
}

function decodeListCursor(cursor: string | undefined): number {
  if (!cursor) {
    return 0
  }

  let decoded: string

  try {
    decoded = atob(cursor)
  } catch {
    throw createInvalidMcpCursorError()
  }

  const offset = decoded.startsWith(LIST_CURSOR_PREFIX)
    ? Number(decoded.slice(LIST_CURSOR_PREFIX.length))
    : Number.NaN

  if (!Number.isInteger(offset) || offset < 0 || offset > MAX_LIST_OFFSET) {
    throw createInvalidMcpCursorError()
  }

  return offset
}

function toSkillSummary(skill: SkillRow): McpSkillSummary {
  return {
    id: skill.id,
    name: skill.name,
    description: sanitizeConnectorText(
      skill.description,
      SKILL_DESCRIPTION_MAX,
    ),
    enabled: skill.enabled,
    status: skill.status,
    licenseClass: skill.licenseClass,
    sourceKind: skill.sourceKind,
    sourceUrl: skill.sourceUrl,
    sourceRef: skill.sourceRef,
    version: skill.currentVersion,
    pendingVersion: skill.pendingVersion,
    filesCount: skill.filesCount,
    bytes: skill.bytes,
    createdVia: skill.createdVia,
    modelInvocable: skill.modelInvocable,
    slashCommand: skill.slashName !== null,
    command: skill.slashName,
    argumentHint: skill.argumentHint === null
      ? null
      : sanitizeConnectorText(skill.argumentHint, SKILL_ARGUMENT_HINT_MAX),
    updatedAt: toIsoTimestamp(skill.updatedAt),
  }
}

export async function loadSkillOrNotFound(
  context: McpSkillContext,
  skillId: string,
): Promise<SkillRow> {
  try {
    return await loadOwnedSkill(context.db, context.userId, skillId)
  } catch (exception) {
    if ((exception as { status?: number }).status === 404) {
      throw createNotFoundError()
    }

    throw exception
  }
}

export async function loadSkillByReferenceOrNotFound(
  context: McpSkillContext,
  reference: string,
): Promise<SkillRow> {
  const skill = await findOwnedSkillByReference(
    context.db,
    context.userId,
    reference,
  )

  if (!skill) {
    throw createNotFoundError()
  }

  return skill
}

function limitFindings(findings: McpSkillFinding[]) {
  return {
    findings: findings.slice(0, MCP_SKILL_FINDINGS_SHOWN),
    findingsTotal: findings.length,
  }
}

export async function listMcpSkills(
  context: McpSkillContext,
  input: McpSkillListInput,
) {
  await assertMcpSkillsAvailable(context)
  await enforceMcpSkillReadLimit(context)

  const limit = clampMcpLimit(
    input.limit,
    MCP_SKILL_LIST_DEFAULT_LIMIT,
    MCP_SKILL_LIST_MAX_LIMIT,
  )
  const offset = decodeListCursor(input.cursor)
  const rows = await context.db.select()
    .from(schema.skills)
    .where(eq(schema.skills.userId, context.userId))
    .orderBy(desc(schema.skills.updatedAt), desc(schema.skills.id))
  const matching = rows.filter((row) => {
    if (input.kind === undefined) {
      return true
    }

    return input.kind === 'command'
      ? row.slashName !== null
      : row.slashName === null
  })
  const page = matching.slice(offset, offset + limit)
  const hasMore = matching.length > offset + limit

  return {
    skills: page.map(toSkillSummary),
    nextCursor: hasMore ? encodeListCursor(offset + limit) : null,
  }
}

/**
 * The files of one version. A pending version from a chat with Google data
 * is readable only inside such a chat until the user accepts it: a connected
 * app and any other chat would otherwise get text the user has not reviewed.
 */
export async function getMcpSkill(
  context: McpSkillContext,
  input: McpSkillGetInput,
) {
  await assertMcpSkillsAvailable(context)
  await enforceMcpSkillReadLimit(context)

  const skill = await loadSkillByReferenceOrNotFound(context, input.id)
  const version = input.version ?? skill.currentVersion
  const versionRow = await loadVersionRow(
    context.db,
    context.userId,
    skill.id,
    version,
  )

  if (!versionRow) {
    throw createError({
      status: 404,
      message: 'Version not found. It does not exist or was removed with '
        + 'the older versions.',
    })
  }

  if (
    version === skill.pendingVersion
    && isSkillVersionFromGoogleChat(versionRow)
    && context.isGoogleDerived?.() !== true
  ) {
    throw createError({
      status: 403,
      message: SKILL_PENDING_GOOGLE_VERSION_MESSAGE,
      why: 'The version was written in a chat that holds Google data.',
      fix: 'Read the current version, or wait until the user accepts this one.',
    })
  }

  const files = await loadVersionFiles(
    context.db,
    context.userId,
    skill.id,
    version,
  )
  const detail = {
    ...toSkillSummary(skill),
    inspectedVersion: version,
    isCurrentVersion: version === skill.currentVersion,
    isPendingVersion: version === skill.pendingVersion,
    files: files.map((file) => {
      return { path: file.path, bytes: file.bytes, kind: file.kind }
    }),
  }

  if (input.path === undefined) {
    return detail
  }

  const file = files.find((candidate) => {
    return candidate.path === input.path
  })

  if (!file) {
    throw createError({
      status: 404,
      message: 'This version has no file at that path. Call get_skill '
        + 'without path to see the file list.',
    })
  }

  const text = await readable(async () => {
    return await readBlobText({
      bucket: context.bucket,
      userId: context.userId,
      skillId: skill.id,
      blobSha256: file.blobSha256,
    })
  })
  const truncated = text.length > MCP_SKILL_FILE_MAX_CHARS

  return {
    ...detail,
    path: file.path,
    text: truncated ? text.slice(0, MCP_SKILL_FILE_MAX_CHARS) : text,
    truncated,
  }
}

function normalizeCommandInput(
  command: string | null | undefined,
): string | null | undefined {
  if (command === undefined || command === null) {
    return command
  }

  const trimmed = command.trim().replace(/^\//, '')

  return trimmed.length === 0 ? null : trimmed
}

async function assertCommandAvailable(
  context: McpSkillContext,
  command: string | null | undefined,
  exceptSkillId?: string,
): Promise<void> {
  if (!command) {
    return
  }

  await readable(async () => {
    return await resolveSkillCommand({
      db: context.db,
      userId: context.userId,
      command,
      exceptSkillId,
    })
  })
}

function describeCommandResult(result: McpSkillCommandResult) {
  if (!result.changed) {
    return { command: result.command }
  }

  return {
    command: result.command,
    previousCommand: result.previousCommand,
  }
}

/**
 * Sets the command after a create or an import already wrote the skill and
 * spent the write budget. A command another write took in the meantime does
 * not undo the skill: the result carries a warning instead.
 */
async function applyCommandAfterWrite(
  context: McpSkillContext,
  skillId: string,
  command: string | null | undefined,
): Promise<{ command?: string | null, warning?: string }> {
  if (command === undefined) {
    return {}
  }

  try {
    const result = await readable(async () => {
      return await setSkillCommandForMcpClient({
        db: context.db,
        userId: context.userId,
        skillId,
        command,
        logger: context.logger,
      })
    })

    return { command: result.command }
  } catch (exception) {
    return {
      warning: 'The skill is saved, but its command was not set: '
        + `${(exception as Error).message}`,
    }
  }
}

export async function createMcpSkill(
  context: McpSkillContext,
  input: McpSkillCreateInput,
) {
  await assertMcpSkillsAvailable(context)

  const command = normalizeCommandInput(input.command)

  await assertCommandAvailable(context, command)

  const created = await readable(async () => {
    return await createSkillForMcpClient({
      db: context.db,
      bucket: context.bucket,
      userId: context.userId,
      clientId: context.clientId,
      files: input.files,
      argumentHint: input.argumentHint,
      beforeWrite: () => enforceMcpSkillWriteLimit(context),
      logger: context.logger,
    })
  })
  const commandResult = await applyCommandAfterWrite(
    context,
    created.id,
    command,
  )
  const reviewUrl = buildReviewUrl(context.siteUrl, created.id)

  return {
    id: created.id,
    name: created.name,
    version: created.version,
    enabled: false,
    status: 'needs-review',
    command: commandResult.command ?? null,
    licenseClass: created.licenseClass,
    filesCount: created.filesCount,
    bytes: created.bytes,
    ...limitFindings(created.findings),
    warnings: commandResult.warning
      ? [...created.warnings, commandResult.warning]
      : created.warnings,
    reviewUrl,
    message: 'The skill is saved switched off. The user must review and '
      + `enable it in Besidka at ${reviewUrl}.`,
  }
}

async function stageMcpFileChanges(
  context: McpSkillContext,
  input: McpSkillUpdateInput & { changes: SkillChange[] },
) {
  if (input.baseVersion === undefined) {
    throw createInvalidInputError('Send baseVersion with changes: the current '
      + 'version number you read with get_skill.')
  }

  const baseVersion = input.baseVersion

  return await readable(async () => {
    return await stageSkillUpdateForMcpClient({
      db: context.db,
      bucket: context.bucket,
      userId: context.userId,
      clientId: context.clientId,
      skillId: input.id,
      baseVersion,
      changes: input.changes,
      isGoogleDerived: context.isGoogleDerived,
      beforeWrite: () => enforceMcpSkillWriteLimit(context),
      logger: context.logger,
    })
  })
}

async function updateMcpSkillCommandOnly(
  context: McpSkillContext,
  skillId: string,
  command: string | null,
) {
  const result = await readable(async () => {
    return await setSkillCommandForMcpClient({
      db: context.db,
      userId: context.userId,
      skillId,
      command,
      beforeWrite: () => enforceMcpSkillWriteLimit(context),
      logger: context.logger,
    })
  })
  const skill = await loadSkillOrNotFound(context, skillId)

  if (!result.changed) {
    return {
      id: skill.id,
      name: skill.name,
      unchanged: true,
      version: skill.currentVersion,
      command: result.command,
      message: 'The skill already has this command, so nothing was saved.',
    }
  }

  const reviewUrl = buildReviewUrl(context.siteUrl, skill.id)

  return {
    id: skill.id,
    name: skill.name,
    unchanged: false,
    version: skill.currentVersion,
    enabled: skill.enabled,
    status: skill.status,
    ...describeCommandResult(result),
    reviewUrl,
    message: result.command === null
      ? 'The command is removed; the skill can still be used by its name.'
      : `The command is now /${result.command} and the skill is switched `
        + 'off. The user must review and enable it in Besidka at '
        + `${reviewUrl}.`,
  }
}

/**
 * Accepts the update that was staged, because the user approved it on a chat
 * card that showed everything in it, or in a question of a connected app
 * (docs/skills.md, section 11). An update
 * that needs more than this approval, such as a tick for a new license, stays
 * pending and the caller gets the reason.
 */
export async function acceptApprovedUpdate(
  context: McpSkillContext,
  staged: { id: string, pendingVersion: number, sha256: string },
): Promise<{ version: number } | { reason: string }> {
  try {
    const accepted = await readable(async () => {
      return await acceptPendingSkillVersion({
        db: context.db,
        bucket: context.bucket,
        userId: context.userId,
        skillId: staged.id,
        version: staged.pendingVersion,
        sha256: staged.sha256,
      })
    })

    return { version: accepted.version }
  } catch (exception) {
    const reason = exception instanceof Error
      ? exception.message
      : String(exception)

    context.logger.set({
      attributes: { skills: { mcp: { acceptError: reason } } },
    })

    return { reason: getExceptionStatus(exception) < 500 ? reason : '' }
  }
}

function getExceptionStatus(exception: unknown): number {
  return (exception as { status?: number } | null)?.status ?? 500
}

export function describeSkillState(skill: SkillRow, reviewUrl: string): string {
  return skill.enabled
    ? 'The skill is on.'
    : 'The skill is off. The user can switch it on in Besidka at '
      + `${reviewUrl}.`
}

/**
 * What the result says when a change took the place of an update that still
 * waited for the user. The new version is built on the version in use, so the
 * waiting change is gone, and the user has to hear it (BES-665).
 */
export function describeReplacedUpdate(
  replacedPendingVersion: number | null | undefined,
): string {
  return typeof replacedPendingVersion === 'number'
    ? ` This change replaced version ${replacedPendingVersion}, an update `
    + 'that was still waiting for the user, and does not contain its '
    + 'changes. Tell the user. If they want those changes too, call '
    + 'update_skill again with both.'
    : ''
}

export function describePendingUpdate(
  skill: SkillRow,
  reviewUrl: string,
): string {
  const state = skill.enabled
    ? `The skill stays on and keeps using version ${skill.currentVersion} `
    + 'until then.'
    : 'The skill is off.'

  return 'The update waits for the user. Give them this link: it shows the '
    + `changes and one button to accept them: ${reviewUrl}. ${state}`
}

/**
 * Changes a skill's files, its command, or both. File changes are staged as a
 * pending version. A chat call the user approved with the whole text on its
 * card accepts them at once, unless the skill itself still waits for a
 * review. The command comes last, so a new one always leaves the skill off
 * with `needs-review`, also after an accepted update.
 */
export async function updateMcpSkill(
  context: McpSkillContext,
  input: McpSkillUpdateInput,
) {
  await assertMcpSkillsAvailable(context)

  const current = await loadSkillByReferenceOrNotFound(context, input.id)
  const skillId = current.id
  const command = normalizeCommandInput(input.command)
  const changes = input.changes ?? []

  if (changes.length === 0 && command === undefined) {
    throw createInvalidInputError('Send changes to the files, a command, or '
      + 'both.')
  }

  if (changes.length === 0) {
    return await updateMcpSkillCommandOnly(context, skillId, command ?? null)
  }

  await assertCommandAvailable(context, command, skillId)

  const staged = await stageMcpFileChanges(context, {
    ...input,
    id: skillId,
    changes,
  })
  const accepted = !staged.unchanged
    && context.acceptsUpdate === true
    && current.status === 'ready'
    ? await acceptApprovedUpdate(context, staged)
    : null
  const commandResult = await applyCommandAfterWrite(
    context,
    skillId,
    command,
  )
  const commandFields = command === undefined
    ? {}
    : { command: commandResult.command ?? null }
  const commandWarnings = commandResult.warning ? [commandResult.warning] : []

  if (staged.unchanged) {
    return {
      id: staged.id,
      name: staged.name,
      unchanged: true,
      version: staged.version,
      ...commandFields,
      ...(commandWarnings.length > 0 ? { warnings: commandWarnings } : {}),
      message: 'These file changes leave the skill as it is, so no version '
        + 'was saved.',
    }
  }

  const skill = await loadSkillOrNotFound(context, staged.id)
  const isAccepted = accepted !== null && 'version' in accepted
  const acceptWarnings = accepted && 'reason' in accepted && accepted.reason
    ? [`The update was not accepted yet: ${accepted.reason}`]
    : []
  const reviewUrl = isAccepted
    ? buildReviewUrl(context.siteUrl, staged.id)
    : buildUpdateReviewUrl(context.siteUrl, staged.id)
  const outcome = isAccepted
    ? `The user approved the update, so version ${accepted.version} is `
    + `now the current one. ${describeSkillState(skill, reviewUrl)}`
    : describePendingUpdate(skill, reviewUrl)

  return {
    id: staged.id,
    name: staged.name,
    unchanged: false,
    accepted: isAccepted,
    enabled: skill.enabled,
    status: skill.status,
    version: skill.currentVersion,
    baseVersion: staged.baseVersion,
    pendingVersion: isAccepted ? null : staged.pendingVersion,
    replacedPendingVersion: staged.replacedPendingVersion,
    sha256: staged.sha256,
    licenseClass: staged.licenseClass,
    filesCount: staged.filesCount,
    bytes: staged.bytes,
    diffSummary: staged.diffSummary,
    ...commandFields,
    ...limitFindings(staged.findings),
    warnings: [...staged.warnings, ...acceptWarnings, ...commandWarnings],
    reviewUrl,
    message: outcome + describeReplacedUpdate(staged.replacedPendingVersion),
  }
}

function decodeArchiveBase64(archiveBase64: string): Uint8Array {
  const compact = archiveBase64.replace(/\s+/g, '')

  if (compact.length === 0 || !BASE64_PATTERN.test(compact)) {
    throw createInvalidInputError('archiveBase64 must be the archive encoded '
      + 'as standard base64.')
  }

  const maxChars = Math.ceil(SKILL_MCP_ARCHIVE_MAX_BYTES / 3) * 4

  if (compact.length > maxChars) {
    throw createInvalidInputError('The archive is larger than '
      + `${SKILL_MCP_ARCHIVE_MAX_BYTES / 1024} KiB. Import it from a GitHub `
      + 'link, send its files as text with create_skill, or import it in '
      + 'Besidka.')
  }

  let binary: string

  try {
    binary = atob(compact)
  } catch {
    throw createInvalidInputError('archiveBase64 must be the archive encoded '
      + 'as standard base64.')
  }

  const bytes = new Uint8Array(binary.length)

  for (let index = 0; index < binary.length; index++) {
    bytes[index] = binary.charCodeAt(index)
  }

  return bytes
}

async function previewMcpImport(
  context: McpSkillContext,
  input: McpSkillImportInput,
) {
  if (input.url !== undefined) {
    return await previewGithubImport({
      db: context.db,
      kv: context.kv,
      bucket: context.bucket,
      userId: context.userId,
      body: { url: input.url, path: input.path },
      logger: context.logger,
    })
  }

  const bytes = decodeArchiveBase64(input.archiveBase64 ?? '')
  const archive = readSkillArchive(bytes)

  return await createSkillImportPreview({
    db: context.db,
    kv: context.kv,
    bucket: context.bucket,
    userId: context.userId,
    source: 'zip',
    sourceVersion: await createSkillSourceVersion(bytes),
    fileName: input.fileName?.slice(0, 255) ?? null,
    files: archive.files,
    folderName: archive.folderName,
    archiveWarnings: archive.warnings,
    logger: context.logger,
  })
}

function rethrowNameTaken(exception: unknown): never {
  const error = exception as {
    code?: string
    data?: { asUpdateOf?: string, name?: string }
  }

  if (error.code === 'name-taken' && error.data?.asUpdateOf) {
    throw createError({
      status: 409,
      message: `A skill named ${error.data.name ?? ''} exists (id `
        + `${error.data.asUpdateOf}). Call import_skill again with asUpdateOf: `
        + `"${error.data.asUpdateOf}" to save this as an update of that `
        + 'skill, or with name to import it as a new skill under another '
        + 'name.',
    })
  }

  throw withReadableDetails(exception)
}

/**
 * Imports a skill from a GitHub link or a `.zip` / `.skill` archive through
 * the app's own pipeline: the archive rules, the license gate, the content
 * scan and the one-hour stage, then the commit. A new skill is saved switched
 * off with status `needs-review`. An update of `asUpdateOf` waits as a pending
 * version and leaves that skill on or off as it was. The license tick moves to
 * the user's review. A link that holds several skills answers with the list to
 * pick from, like the app.
 */
export async function importMcpSkill(
  context: McpSkillContext,
  input: McpSkillImportInput,
) {
  await assertMcpSkillsAvailable(context)

  const hasUrl = input.url !== undefined
  const hasArchive = input.archiveBase64 !== undefined

  if (hasUrl === hasArchive) {
    throw createInvalidInputError('Send either url (a github.com link) or '
      + 'archiveBase64 (a .zip or .skill archive), not both.')
  }

  if (
    input.fileName !== undefined
    && !ARCHIVE_FILE_NAME_PATTERN.test(input.fileName)
  ) {
    throw createInvalidInputError('fileName must end in .zip or .skill.')
  }

  if (input.asUpdateOf !== undefined && input.name !== undefined) {
    throw createInvalidInputError('Send either asUpdateOf or name, not both: '
      + 'an update keeps the name of the skill it replaces.')
  }

  if (
    hasUrl
    && !await isMcpSkillFeatureActive(context, SKILLS_IMPORT_URL_FLAG)
  ) {
    throw createError({
      status: 404,
      message: 'Importing skills from a link is not available for this '
        + 'account. Send the files as text with create_skill instead.',
      why: 'feature_unavailable',
    })
  }

  if (input.asUpdateOf !== undefined) {
    await loadSkillOrNotFound(context, input.asUpdateOf)
  }

  const command = normalizeCommandInput(input.command)

  await assertCommandAvailable(context, command, input.asUpdateOf)
  await enforceSkillImportLimitForTool({
    kv: context.kv as never,
    userId: context.userId,
    logger: context.logger,
  })

  const preview = await readable(async () => {
    return await previewMcpImport(context, input)
  })

  if ('pick' in preview) {
    return {
      imported: false as const,
      pick: {
        candidates: preview.pick.candidates,
        total: preview.pick.total,
        truncated: preview.pick.truncated,
      },
      message: 'This link holds several skills. Call import_skill again '
        + 'with the same url and the path of the skill to import.',
    }
  }

  await enforceMcpSkillWriteLimit(context)

  let committed: Awaited<ReturnType<typeof commitSkillImport>>

  try {
    committed = await commitSkillImport({
      db: context.db,
      bucket: context.bucket,
      kv: context.kv,
      userId: context.userId,
      stageId: preview.stageId,
      name: input.name,
      asUpdateOf: input.asUpdateOf,
      connectedApp: { clientId: context.clientId },
      logger: context.logger,
    })
  } catch (exception) {
    rethrowNameTaken(exception)
  }

  const commandResult = await applyCommandAfterWrite(
    context,
    committed.id,
    command,
  )
  const skill = await loadSkillOrNotFound(context, committed.id)
  const reviewUrl = committed.kind === 'pending'
    ? buildUpdateReviewUrl(context.siteUrl, committed.id)
    : buildReviewUrl(context.siteUrl, committed.id)
  const needsLicenseTick = (committed.licenseClass === 'none'
    || committed.licenseClass === 'custom')
  && (committed.kind === 'created'
    || committed.licenseClass !== skill.licenseClass)
  const warnings = [
    ...preview.warnings,
    ...(needsLicenseTick
      ? ['The skill states no license or a custom one; the user confirms '
        + `the terms when they ${
          committed.kind === 'pending' ? 'accept the update' : 'enable it'
        }.`]
      : []),
    ...(commandResult.warning ? [commandResult.warning] : []),
  ]

  context.logger.set({
    attributes: {
      skills: {
        mcp: {
          import: {
            source: preview.source,
            outcome: committed.kind,
            files: committed.filesCount,
          },
        },
      },
    },
  })

  return {
    imported: true as const,
    kind: committed.kind,
    id: committed.id,
    name: committed.name,
    ...(committed.kind === 'pending'
      ? {
        pendingVersion: committed.pendingVersion,
        replacedPendingVersion: committed.replacedPendingVersion,
      }
      : { version: committed.version }),
    enabled: skill.enabled,
    status: skill.status,
    command: commandResult.command
      ?? (command === undefined ? undefined : null),
    source: preview.source,
    sourceUrl: preview.sourceUrl,
    sourceRef: preview.sourceRef,
    sourcePath: preview.sourcePath,
    licenseClass: committed.licenseClass,
    filesCount: committed.filesCount,
    ...limitFindings(toMcpSkillFindings(preview.findings)),
    warnings,
    reviewUrl,
    message: committed.kind === 'pending'
      ? describePendingUpdate(skill, reviewUrl)
      + describeReplacedUpdate(committed.replacedPendingVersion)
      : 'The skill is saved switched off. The user must review and enable '
        + `it in Besidka at ${reviewUrl}.`,
  }
}

export async function renameMcpSkill(
  context: McpSkillContext,
  input: McpSkillRenameInput,
) {
  await assertMcpSkillsAvailable(context)
  await loadSkillOrNotFound(context, input.id)

  const renamed = await readable(async () => {
    return await renameSkillForMcpClient({
      db: context.db,
      bucket: context.bucket,
      userId: context.userId,
      clientId: context.clientId,
      skillId: input.id,
      name: input.name,
      beforeWrite: () => enforceMcpSkillWriteLimit(context),
      logger: context.logger,
    })
  })

  if (renamed.unchanged) {
    return {
      id: renamed.id,
      name: renamed.name,
      unchanged: true,
      version: renamed.version,
    }
  }

  const reviewUrl = buildReviewUrl(context.siteUrl, renamed.id)

  return {
    id: renamed.id,
    name: renamed.name,
    previousName: renamed.previousName,
    unchanged: false,
    version: renamed.version,
    enabled: false,
    status: 'needs-review',
    warnings: renamed.warnings,
    reviewUrl,
    message: 'The skill is renamed and switched off. The user must review '
      + `and enable it in Besidka at ${reviewUrl}.`,
  }
}

/**
 * Deletes the caller's skills one at a time (each is a batch of rows plus an
 * R2 prefix delete). An id that is malformed, unknown or another user's is
 * reported as not found, the same way, and nothing else is revealed. A skill
 * whose Anthropic copy could not be deleted is deleted all the same, and
 * `providerCopyFailed` also lists its id with the names of the copy.
 */
export async function deleteMcpSkills(
  context: McpSkillContext,
  input: McpSkillDeleteInput,
) {
  await assertMcpSkillsAvailable(context)

  const deleted: string[] = []
  const notFound: string[] = []
  const providerCopyFailed: Array<{ id: string, copyNames: string[] }> = []

  for (const skillId of new Set(input.ids)) {
    if (!isDecodableSkillPublicId(skillId)) {
      notFound.push(skillId)

      continue
    }

    const result = await readable(async () => {
      return await deleteUserSkill(
        context.db,
        {
          userId: context.userId,
          skillId,
          logger: context.logger,
        },
        context.bucket,
      )
    })

    if (!result.skillDeleted) {
      notFound.push(skillId)

      continue
    }

    deleted.push(skillId)

    if (result.providerCopy === 'failed') {
      providerCopyFailed.push({
        id: skillId,
        copyNames: result.providerCopyNames,
      })
    }
  }

  return {
    deleted,
    notFound,
    ...(providerCopyFailed.length > 0
      ? {
        providerCopyFailed,
        message: MCP_SKILL_COPY_LEFT_MESSAGE,
      }
      : {}),
  }
}
