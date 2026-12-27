import { createAnthropic } from '@ai-sdk/anthropic'
import { uploadSkill } from 'ai'
import { and, eq, isNotNull, isNull } from 'drizzle-orm'
import { createError } from 'evlog'
import {
  SKILL_CONTAINER_MAX_BYTES,
  SKILL_PROVIDER_DISPLAY_TITLE_MAX,
  encodeProviderSkillVersion,
  isProviderCopyCurrent,
  isProviderCopyLive,
  listProviderCopyNames,
  parseProviderSkillVersion,
  renameSkillMarkdown,
  toProviderSkillName,
} from '#shared/utils/skills/scripts'
import type { ProviderCopyState } from '#shared/utils/skills/scripts'
import * as schema from '~~/server/db/schema'
import { ANTHROPIC_API_VERSION } from '~~/server/utils/code-execution/container-files'
import { exceptionSummary } from '~~/server/utils/evlog-attributes'
import type { LoggerLike } from '~~/server/utils/files/logger'
import { personalKeyScope, readApiKey } from '~~/server/utils/keys/resolver'
import {
  loadVersionFiles,
  readBlobBytes,
} from '~~/server/utils/skills/versions/read'
import type {
  SkillReadBucket,
  SkillRow,
} from '~~/server/utils/skills/versions/read'

type DbClient = ReturnType<typeof useDb>

export const ANTHROPIC_SKILLS_URL = 'https://api.anthropic.com/v1/skills'
export const ANTHROPIC_SKILLS_BETA = 'skills-2025-10-02'
export const PROVIDER_SKILL_REQUEST_TIMEOUT_MS = 10_000
export const PROVIDER_SKILL_DELETE_MAX_ROUNDS = 5

const SAFE_ID_PATTERN = /^(?!\.+$)[A-Za-z0-9_.-]{1,200}$/
const ERROR_TYPE_PATTERN = /^[a-z_]{1,64}$/
const NOT_FOUND_STATUS = 404
const NOT_FOUND_ERROR_TYPE = 'not_found_error'
const SKILL_MD_PATH = 'SKILL.md'
const textDecoder = new TextDecoder()
const textEncoder = new TextEncoder()

export type ProviderSkillDeleteOutcome = 'deleted' | 'already-gone' | 'failed'

export type SkillUploader = (input: {
  apiKey: string
  files: Array<{ path: string, data: Uint8Array }>
  displayTitle: string
}) => Promise<{
  providerSkillId: string
  latestVersion: string | null
}>

export interface ProviderSkillReference {
  skillId: string
  name: string
  providerSkillId: string
  providerVersion: string
}

export interface UploadableSkill {
  id: string
  name: string
  currentVersion: number
  providerSkillId: string | null
  providerSkillVersion: string | null
  providerUploadedName: string | null
  providerDeletedAt: Date | null
}

export const uploadSkillWithAnthropic: SkillUploader = async (input) => {
  const result = await uploadSkill({
    api: createAnthropic({ apiKey: input.apiKey }).skills(),
    files: input.files,
    displayTitle: input.displayTitle,
  })
  const providerSkillId = result.providerReference.anthropic

  if (!providerSkillId) {
    throw new TypeError('The provider returned no skill id')
  }

  return {
    providerSkillId,
    latestVersion: result.latestVersion ?? null,
  }
}

function buildDeleteHeaders(
  apiKey: string,
  isBeta: boolean,
): Record<string, string> {
  return {
    'x-api-key': apiKey,
    'anthropic-version': ANTHROPIC_API_VERSION,
    ...(isBeta ? { 'anthropic-beta': ANTHROPIC_SKILLS_BETA } : {}),
  }
}

function createProviderSkillError(
  message: string,
  why: string,
  fix: string,
  status = 502,
) {
  return createError({ message, status, why, fix })
}

/**
 * The Anthropic key of one user, decrypted for this call only. Never logged
 * and never stored anywhere else.
 */
export async function loadAnthropicApiKey(
  db: DbClient,
  userId: number,
): Promise<string | null> {
  return await readApiKey({
    db,
    scope: personalKeyScope(userId),
    provider: 'anthropic',
  })
}

/**
 * The same key, but a key that cannot be read (a decrypt failure) is `null`
 * and logged without any detail, so a delete that needs it reports a failed
 * provider delete instead of blocking the user.
 */
export async function loadAnthropicApiKeyOrNull(
  db: DbClient,
  userId: number,
  logger: LoggerLike,
): Promise<string | null> {
  try {
    return await loadAnthropicApiKey(db, userId)
  } catch (exception) {
    logger.set({
      attributes: {
        skills: { providerKey: exceptionSummary(exception) },
      },
    })

    return null
  }
}

async function requestProvider(input: {
  url: string
  method: 'GET' | 'DELETE'
  apiKey: string
  fetcher: typeof fetch
  isBeta?: boolean
}): Promise<Response> {
  const { fetcher } = input

  return await fetcher(input.url, {
    method: input.method,
    headers: buildDeleteHeaders(input.apiKey, input.isBeta !== false),
    redirect: 'manual',
    signal: AbortSignal.timeout(PROVIDER_SKILL_REQUEST_TIMEOUT_MS),
  })
}

type ProviderDeleteStep
  = | 'skill-delete'
    | 'versions-list'
    | 'version-delete'
    | 'beta-skill-delete'

interface ProviderDeleteFailure {
  step: ProviderDeleteStep
  status: number
  errorType: string | null
}

class ProviderDeleteStepError extends Error {
  constructor(readonly failure: ProviderDeleteFailure) {
    super(`${failure.step} answered ${failure.status}`)
  }
}

/**
 * The `error.type` of an Anthropic error body (such as
 * `invalid_request_error`), never its message, which can name the skill.
 */
async function readProviderErrorType(
  response: Response,
): Promise<string | null> {
  try {
    const body = await response.json() as { error?: { type?: unknown } }
    const type = body?.error?.type

    return typeof type === 'string' && ERROR_TYPE_PATTERN.test(type)
      ? type
      : null
  } catch {
    return null
  }
}

async function describeFailure(
  step: ProviderDeleteStep,
  response: Response,
): Promise<ProviderDeleteFailure> {
  return {
    step,
    status: response.status,
    errorType: await readProviderErrorType(response),
  }
}

async function listProviderVersions(input: {
  providerSkillId: string
  apiKey: string
  fetcher: typeof fetch
}): Promise<string[] | 'already-gone'> {
  const response = await requestProvider({
    url: `${ANTHROPIC_SKILLS_URL}/${encodeURIComponent(input.providerSkillId)}/versions?limit=100`,
    method: 'GET',
    apiKey: input.apiKey,
    fetcher: input.fetcher,
  })

  if (response.status === NOT_FOUND_STATUS) {
    await response.body?.cancel()

    return 'already-gone'
  }

  if (!response.ok) {
    throw new ProviderDeleteStepError(
      await describeFailure('versions-list', response),
    )
  }

  const body = await response.json() as { data?: unknown }
  const entries = Array.isArray(body.data) ? body.data : []

  return entries.flatMap((entry) => {
    const version = (entry as { version?: unknown } | null)?.version

    return typeof version === 'string' && SAFE_ID_PATTERN.test(version)
      ? [version]
      : []
  })
}

/**
 * The beta order (`skills-2025-10-02`): every version first, then the skill,
 * because the beta refuses to delete a skill that still has versions.
 */
async function deleteProviderSkillVersionByVersion(input: {
  providerSkillId: string
  apiKey: string
  fetcher: typeof fetch
}): Promise<ProviderSkillDeleteOutcome> {
  const skillUrl = `${ANTHROPIC_SKILLS_URL}/${encodeURIComponent(input.providerSkillId)}`

  for (let round = 0; round < PROVIDER_SKILL_DELETE_MAX_ROUNDS; round += 1) {
    const versions = await listProviderVersions(input)

    if (versions === 'already-gone') {
      return 'already-gone'
    }

    if (versions.length === 0) {
      break
    }

    for (const version of versions) {
      const response = await requestProvider({
        url: `${skillUrl}/versions/${encodeURIComponent(version)}`,
        method: 'DELETE',
        apiKey: input.apiKey,
        fetcher: input.fetcher,
      })

      if (!response.ok && response.status !== NOT_FOUND_STATUS) {
        throw new ProviderDeleteStepError(
          await describeFailure('version-delete', response),
        )
      }

      await response.body?.cancel()
    }
  }

  const response = await requestProvider({
    url: skillUrl,
    method: 'DELETE',
    apiKey: input.apiKey,
    fetcher: input.fetcher,
  })

  if (response.status === NOT_FOUND_STATUS) {
    await response.body?.cancel()

    return 'already-gone'
  }

  if (!response.ok) {
    throw new ProviderDeleteStepError(
      await describeFailure('beta-skill-delete', response),
    )
  }

  await response.body?.cancel()

  return 'deleted'
}

/**
 * Deletes one skill at Anthropic with the user's own key (BES-583). The
 * Skills API is out of beta, and without the beta header one
 * `DELETE /v1/skills/{id}` removes the skill with all its versions. Only when
 * that call is refused does it fall back to the beta order: every version,
 * then the skill. Sequential, one request at a time. A 404 means it is gone
 * already. Never throws, and logs the outcome with the failing step, status
 * and error type only, never the id, the key or the provider's message.
 */
export async function deleteProviderSkill(input: {
  providerSkillId: string
  apiKey: string
  logger: LoggerLike
  fetcher?: typeof fetch
}): Promise<ProviderSkillDeleteOutcome> {
  const fetcher = input.fetcher ?? fetch

  if (!SAFE_ID_PATTERN.test(input.providerSkillId)) {
    return 'failed'
  }

  let directFailure: ProviderDeleteFailure | null = null

  try {
    const response = await requestProvider({
      url: `${ANTHROPIC_SKILLS_URL}/${encodeURIComponent(input.providerSkillId)}`,
      method: 'DELETE',
      apiKey: input.apiKey,
      fetcher,
      isBeta: false,
    })

    if (response.status === NOT_FOUND_STATUS) {
      await response.body?.cancel()

      return 'already-gone'
    }

    if (response.ok) {
      await response.body?.cancel()

      return 'deleted'
    }

    directFailure = await describeFailure('skill-delete', response)

    const outcome = await deleteProviderSkillVersionByVersion({
      providerSkillId: input.providerSkillId,
      apiKey: input.apiKey,
      fetcher,
    })

    input.logger.set({
      attributes: {
        skills: {
          providerDelete: { outcome, fallback: true, direct: directFailure },
        },
      },
    })

    return outcome
  } catch (exception) {
    input.logger.set({
      attributes: {
        skills: {
          providerDelete: exception instanceof ProviderDeleteStepError
            ? {
              outcome: 'failed',
              ...exception.failure,
              ...(directFailure ? { direct: directFailure } : {}),
            }
            : {
              outcome: 'failed',
              ...exceptionSummary(exception),
              ...(directFailure ? { direct: directFailure } : {}),
            },
        },
      },
    })

    return 'failed'
  }
}

export type ProviderSkillPresence = 'present' | 'missing' | 'unknown'

/**
 * Whether this key can see one skill at Anthropic. `missing` only when
 * Anthropic itself says that the skill does not exist for the key (another
 * workspace, or deleted in the Console); a network failure, a timeout or any
 * other answer is `unknown`. Never throws.
 */
export async function readProviderSkillPresence(input: {
  providerSkillId: string
  apiKey: string
  logger: LoggerLike
  fetcher?: typeof fetch
}): Promise<ProviderSkillPresence> {
  if (!SAFE_ID_PATTERN.test(input.providerSkillId)) {
    return 'missing'
  }

  try {
    const response = await requestProvider({
      url: `${ANTHROPIC_SKILLS_URL}/${encodeURIComponent(input.providerSkillId)}`,
      method: 'GET',
      apiKey: input.apiKey,
      fetcher: input.fetcher ?? fetch,
    })

    if (response.status === NOT_FOUND_STATUS) {
      const errorType = await readProviderErrorType(response)

      return errorType === NOT_FOUND_ERROR_TYPE ? 'missing' : 'unknown'
    }

    await response.body?.cancel()

    return response.ok ? 'present' : 'unknown'
  } catch (exception) {
    input.logger.set({
      attributes: {
        skills: { providerPresence: exceptionSummary(exception) },
      },
    })

    return 'unknown'
  }
}

export interface StoredProviderCopy {
  providerSkillId: string
  providerSkillVersion: string
  providerUploadedName: string
}

/**
 * Where the copy of a skill is recorded. Every owner of a key has copies of
 * its own: a person on their `skills` rows, an organization in
 * `skill_organization_copies` (BES-794).
 */
export interface ProviderCopyStore {
  readCopy: (skillId: string) => Promise<ProviderCopyState | null>
  /** False when the copy may not be kept, so the caller deletes it again. */
  saveCopy: (
    skillId: string,
    copy: StoredProviderCopy,
    apiKey: string,
  ) => Promise<boolean>
  /** The copy is gone at Anthropic. */
  forgetCopy: (skillId: string, providerSkillId: string) => Promise<void>
}

/**
 * Anthropic refuses a title that its workspace already has, whoever uploaded
 * it, although its docs do not say so (seen live on 2026-12-27). So each
 * upload gets a random part. The first word helps to find the copies in the
 * Anthropic Console.
 */
function createCopyTitle(skillName: string): string {
  return `Besidka ${crypto.randomUUID().slice(0, 8)}: ${skillName}`
    .slice(0, SKILL_PROVIDER_DISPLAY_TITLE_MAX)
}

export function createPersonalCopyStore(
  db: DbClient,
  userId: number,
): ProviderCopyStore {
  const { skills } = schema

  function isOwnSkill(skillId: string) {
    return and(eq(skills.id, skillId), eq(skills.userId, userId))
  }

  return {
    async readCopy(skillId) {
      const [copy] = await db.select({
        providerSkillId: skills.providerSkillId,
        providerSkillVersion: skills.providerSkillVersion,
        providerUploadedName: skills.providerUploadedName,
        providerDeletedAt: skills.providerDeletedAt,
      })
        .from(skills)
        .where(isOwnSkill(skillId))
        .limit(1)

      return copy ?? null
    },
    async saveCopy(skillId, copy) {
      const stored = await db.update(skills)
        .set({ ...copy, providerDeletedAt: null })
        .where(and(isOwnSkill(skillId), isNull(skills.providerSkillId)))
        .returning({ id: skills.id })

      return stored.length > 0
    },
    async forgetCopy(skillId) {
      await db.update(skills)
        .set({
          providerSkillId: null,
          providerSkillVersion: null,
          providerUploadedName: null,
          providerDeletedAt: new Date(),
        })
        .where(isOwnSkill(skillId))
    },
  }
}

export interface ProviderCopyRemoval {
  attempted: number
  deleted: number
  failed: number
}

/**
 * Deletes the Anthropic copy of one skill and, only when it is gone, forgets
 * it. A failed delete keeps the id, so the user can retry or remove it in the
 * Anthropic Console.
 */
export async function removeProviderCopy(input: {
  db: DbClient
  userId: number
  skill: Pick<SkillRow,
  'id' | 'providerSkillId' | 'providerSkillVersion'
  | 'providerUploadedName' | 'providerDeletedAt'
  >
  apiKey: string | null
  logger: LoggerLike
  store?: ProviderCopyStore
  fetcher?: typeof fetch
}): Promise<ProviderSkillDeleteOutcome | 'none'> {
  const {
    skill,
    store = createPersonalCopyStore(input.db, input.userId),
  } = input

  if (!isProviderCopyLive({
    providerSkillId: skill.providerSkillId,
    providerSkillVersion: skill.providerSkillVersion,
    providerUploadedName: skill.providerUploadedName,
    providerDeletedAt: skill.providerDeletedAt,
  }) || !skill.providerSkillId) {
    return 'none'
  }

  if (!input.apiKey) {
    return 'failed'
  }

  const outcome = await deleteProviderSkill({
    providerSkillId: skill.providerSkillId,
    apiKey: input.apiKey,
    logger: input.logger,
    fetcher: input.fetcher,
  })

  if (outcome !== 'failed') {
    await store.forgetCopy(skill.id, skill.providerSkillId)
  }

  return outcome
}

/**
 * Removes the Anthropic copies of every skill of one user, one skill at a
 * time, before the key is purged. Best effort: a missing key or a failed
 * delete is counted, never thrown, so the account deletion goes on.
 */
export async function removeAllProviderCopies(input: {
  db: DbClient
  userId: number
  logger: LoggerLike
  fetcher?: typeof fetch
}): Promise<ProviderCopyRemoval> {
  const result: ProviderCopyRemoval = { attempted: 0, deleted: 0, failed: 0 }
  const rows = await input.db.select({
    id: schema.skills.id,
    providerSkillId: schema.skills.providerSkillId,
    providerSkillVersion: schema.skills.providerSkillVersion,
    providerUploadedName: schema.skills.providerUploadedName,
    providerDeletedAt: schema.skills.providerDeletedAt,
  })
    .from(schema.skills)
    .where(and(
      eq(schema.skills.userId, input.userId),
      isNotNull(schema.skills.providerSkillId),
      isNull(schema.skills.providerDeletedAt),
    ))

  if (rows.length === 0) {
    return result
  }

  let apiKey: string | null = null

  try {
    apiKey = await loadAnthropicApiKey(input.db, input.userId)
  } catch (exception) {
    input.logger.set({
      attributes: {
        skills: { providerPurge: { key: exceptionSummary(exception) } },
      },
    })
  }

  for (const row of rows) {
    result.attempted += 1

    const outcome = await removeProviderCopy({
      db: input.db,
      userId: input.userId,
      skill: row,
      apiKey,
      logger: input.logger,
      fetcher: input.fetcher,
    })

    if (outcome === 'failed') {
      result.failed += 1
    } else {
      result.deleted += 1
    }
  }

  input.logger.set({ attributes: { skills: { providerPurge: result } } })

  return result
}

export interface LiveProviderCopy {
  skillId: string
  name: string
}

/**
 * The skills that still have a copy in the user's Anthropic workspace, for
 * the warning shown before the Anthropic key is removed. The name is the one
 * the copy has there, which a rename in Besidka does not change.
 */
export async function listLiveProviderCopies(
  db: DbClient,
  userId: number,
): Promise<LiveProviderCopy[]> {
  const rows = await db.select({
    skillId: schema.skills.id,
    name: schema.skills.name,
    uploadedName: schema.skills.providerUploadedName,
  })
    .from(schema.skills)
    .where(and(
      eq(schema.skills.userId, userId),
      isNotNull(schema.skills.providerSkillId),
      isNull(schema.skills.providerDeletedAt),
    ))

  return rows.map((row) => {
    const [name = row.name] = listProviderCopyNames(row.name, row.uploadedName)

    return { skillId: row.skillId, name }
  })
}

/**
 * Runs before a new Anthropic key replaces the saved one. A copy that the new
 * key can see is in the same workspace and stays. Any other copy is deleted
 * with the old key, because no later request could reach it. Returns the
 * copies that could not be deleted, so the user can be told to delete them.
 */
export async function releaseProviderCopiesForNewKey(input: {
  db: DbClient
  userId: number
  newApiKey: string
  logger: LoggerLike
  fetcher?: typeof fetch
}): Promise<LiveProviderCopy[]> {
  const { db, userId, logger, fetcher } = input
  const copies = await listLiveProviderCopies(db, userId)

  if (copies.length === 0) {
    return []
  }

  const oldApiKey = await loadAnthropicApiKeyOrNull(db, userId, logger)

  if (oldApiKey === input.newApiKey) {
    return []
  }

  const leftCopies: LiveProviderCopy[] = []

  for (const copy of copies) {
    const [skill] = await db.select({
      id: schema.skills.id,
      providerSkillId: schema.skills.providerSkillId,
      providerSkillVersion: schema.skills.providerSkillVersion,
      providerUploadedName: schema.skills.providerUploadedName,
      providerDeletedAt: schema.skills.providerDeletedAt,
    })
      .from(schema.skills)
      .where(and(
        eq(schema.skills.id, copy.skillId),
        eq(schema.skills.userId, userId),
      ))
      .limit(1)

    if (!skill?.providerSkillId) {
      continue
    }

    const presence = await readProviderSkillPresence({
      providerSkillId: skill.providerSkillId,
      apiKey: input.newApiKey,
      logger,
      fetcher,
    })

    if (presence === 'present') {
      continue
    }

    const outcome = await removeProviderCopy({
      db,
      userId,
      skill,
      apiKey: oldApiKey,
      logger,
      fetcher,
    })

    if (outcome === 'failed') {
      leftCopies.push(copy)
    }
  }

  logger.set({
    attributes: {
      skills: {
        providerKeyChange: {
          copies: copies.length,
          left: leftCopies.length,
        },
      },
    },
  })

  return leftCopies
}

async function buildUploadFiles(input: {
  db: DbClient
  bucket: SkillReadBucket
  userId: number
  skill: UploadableSkill
  providerName: string
  isRenamed: boolean
}): Promise<Array<{ path: string, data: Uint8Array }>> {
  const { skill } = input
  const rows = await loadVersionFiles(
    input.db,
    input.userId,
    skill.id,
    skill.currentVersion,
  )
  const totalBytes = rows.reduce((sum, row) => sum + row.bytes, 0)

  if (totalBytes > SKILL_CONTAINER_MAX_BYTES) {
    throw createProviderSkillError(
      'This skill is too large to upload',
      'Anthropic accepts at most 30 MB for one skill.',
      'Remove large files from the skill, or turn scripts off for it.',
      413,
    )
  }

  const files: Array<{ path: string, data: Uint8Array }> = []

  for (const row of rows) {
    const bytes = await readBlobBytes({
      bucket: input.bucket,
      userId: input.userId,
      skillId: skill.id,
      blobSha256: row.blobSha256,
    })
    let data = bytes

    if (row.path === SKILL_MD_PATH && input.isRenamed) {
      const renamed = renameSkillMarkdown(
        textDecoder.decode(bytes),
        skill.name,
        input.providerName,
      )

      if (renamed === null) {
        throw createProviderSkillError(
          'This skill cannot be renamed for the upload',
          'Its SKILL.md has no name line in the frontmatter.',
          'Add a name to the SKILL.md frontmatter.',
          400,
        )
      }

      data = textEncoder.encode(renamed)
    }

    files.push({ path: `${input.providerName}/${row.path}`, data })
  }

  if (!files.some(file => file.path.endsWith(`/${SKILL_MD_PATH}`))) {
    throw createProviderSkillError(
      'This skill cannot be uploaded',
      'It has no SKILL.md.',
      'Restore an earlier version, or delete the skill.',
      400,
    )
  }

  return files
}

async function readConcurrentCopy(input: {
  store: ProviderCopyStore
  skill: UploadableSkill
  fallbackName: string
}): Promise<ProviderSkillReference> {
  const latest = await input.store.readCopy(input.skill.id)
  const pinned = parseProviderSkillVersion(latest?.providerSkillVersion)

  if (
    latest?.providerSkillId
    && pinned
    && isProviderCopyCurrent(latest, input.skill.currentVersion)
  ) {
    return {
      skillId: input.skill.id,
      name: latest.providerUploadedName ?? input.fallbackName,
      providerSkillId: latest.providerSkillId,
      providerVersion: pinned.providerVersion,
    }
  }

  throw createProviderSkillError(
    'The skill could not be stored after the upload',
    'Another request changed the copy of this skill at the same time.',
    'Try again.',
    409,
  )
}

/**
 * Makes sure the Anthropic copy of one skill matches its `current_version`
 * and returns the pinned reference. A copy made from the same version is
 * reused after one request that asks whether the key still sees it: a copy
 * made with another key, or deleted in the Console, is forgotten and uploaded
 * again. When that request fails for any other reason the copy is used as it
 * is. A stale copy is deleted first and a new one is uploaded (the SDK only
 * creates skills, so a new version is a new skill).
 * The returned version is the one Anthropic assigned; a response without it
 * fails closed, because an omitted version would mean "latest". The id, the
 * encoded version and the uploaded name are written to D1 only after the
 * upload succeeded. `skill` holds the copy that `store` has for it.
 */
export async function ensureProviderSkill(input: {
  db: DbClient
  bucket: SkillReadBucket
  userId: number
  skill: UploadableSkill
  apiKey: string
  logger: LoggerLike
  store?: ProviderCopyStore
  uploader?: SkillUploader
  fetcher?: typeof fetch
}): Promise<ProviderSkillReference> {
  const {
    db,
    skill,
    store = createPersonalCopyStore(db, input.userId),
  } = input
  const naming = toProviderSkillName(skill.name)

  if (!naming.ok) {
    throw createProviderSkillError(
      'This skill name cannot be uploaded',
      'The name does not fit the provider rules.',
      'Rename the skill and try again.',
      400,
    )
  }

  const copy = {
    providerSkillId: skill.providerSkillId,
    providerSkillVersion: skill.providerSkillVersion,
    providerUploadedName: skill.providerUploadedName,
    providerDeletedAt: skill.providerDeletedAt,
  }
  let isCopyMissing = false

  if (isProviderCopyCurrent(copy, skill.currentVersion)) {
    const pinned = parseProviderSkillVersion(skill.providerSkillVersion)

    if (skill.providerSkillId && pinned) {
      const presence = await readProviderSkillPresence({
        providerSkillId: skill.providerSkillId,
        apiKey: input.apiKey,
        logger: input.logger,
        fetcher: input.fetcher,
      })

      isCopyMissing = presence === 'missing'
    }

    if (skill.providerSkillId && pinned && !isCopyMissing) {
      return {
        skillId: skill.id,
        name: skill.providerUploadedName ?? naming.providerName,
        providerSkillId: skill.providerSkillId,
        providerVersion: pinned.providerVersion,
      }
    }
  }

  if (isCopyMissing && skill.providerSkillId) {
    await store.forgetCopy(skill.id, skill.providerSkillId)
  } else if (isProviderCopyLive(copy)) {
    const outcome = await removeProviderCopy({
      db,
      userId: input.userId,
      skill: { id: skill.id, ...copy },
      apiKey: input.apiKey,
      logger: input.logger,
      store,
      fetcher: input.fetcher,
    })

    if (outcome === 'failed') {
      throw createProviderSkillError(
        'The earlier upload could not be replaced',
        'Anthropic did not delete the older copy of this skill.',
        'Try again, or delete it in the Anthropic Console.',
      )
    }
  }

  const files = await buildUploadFiles({
    db,
    bucket: input.bucket,
    userId: input.userId,
    skill,
    providerName: naming.providerName,
    isRenamed: naming.isRenamed,
  })
  const uploader = input.uploader ?? uploadSkillWithAnthropic
  let uploaded: Awaited<ReturnType<SkillUploader>>

  try {
    uploaded = await uploader({
      apiKey: input.apiKey,
      files,
      displayTitle: createCopyTitle(skill.name),
    })
  } catch (exception) {
    input.logger.set({
      attributes: {
        skills: { providerUpload: exceptionSummary(exception) },
      },
    })

    throw createProviderSkillError(
      'The skill could not be uploaded to Anthropic',
      'Anthropic refused the upload or could not be reached.',
      'Check your Anthropic key and try again.',
    )
  }

  const pinnedVersion = uploaded.latestVersion

  if (
    !pinnedVersion
    || !SAFE_ID_PATTERN.test(pinnedVersion)
    || !SAFE_ID_PATTERN.test(uploaded.providerSkillId)
  ) {
    await deleteProviderSkill({
      providerSkillId: uploaded.providerSkillId,
      apiKey: input.apiKey,
      logger: input.logger,
      fetcher: input.fetcher,
    })

    throw createProviderSkillError(
      'The skill could not be pinned to a version',
      'Anthropic returned no version for the upload.',
      'Try again later.',
    )
  }

  let isCopyStored = false

  try {
    isCopyStored = await store.saveCopy(skill.id, {
      providerSkillId: uploaded.providerSkillId,
      providerSkillVersion: encodeProviderSkillVersion({
        besidkaVersion: skill.currentVersion,
        providerVersion: pinnedVersion,
      }),
      providerUploadedName: naming.providerName,
    }, input.apiKey)
  } catch (exception) {
    input.logger.set({
      attributes: {
        skills: { providerUpload: { store: exceptionSummary(exception) } },
      },
    })
  }

  if (!isCopyStored) {
    await deleteProviderSkill({
      providerSkillId: uploaded.providerSkillId,
      apiKey: input.apiKey,
      logger: input.logger,
      fetcher: input.fetcher,
    })

    return await readConcurrentCopy({
      store,
      skill,
      fallbackName: naming.providerName,
    })
  }

  input.logger.set({
    attributes: {
      skills: {
        providerUpload: {
          renamed: naming.isRenamed,
          files: files.length,
          replaced: isProviderCopyLive(copy),
        },
      },
    },
  })

  return {
    skillId: skill.id,
    name: naming.providerName,
    providerSkillId: uploaded.providerSkillId,
    providerVersion: pinnedVersion,
  }
}
