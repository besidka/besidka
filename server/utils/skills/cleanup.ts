import { and, eq, inArray } from 'drizzle-orm'
import { listProviderCopyNames } from '#shared/utils/skills/scripts'
import * as schema from '~~/server/db/schema'
import { invalidateStorageCache } from '~~/server/api/v1/storage/index.get'
import { exceptionMessage } from '~~/server/utils/evlog-attributes'
import type { LoggerLike } from '~~/server/utils/files/logger'
import {
  anonymizeOrganizationCopies,
  removeOrganizationCopies,
} from '~~/server/utils/skills/organization-copies'
import {
  loadAnthropicApiKeyOrNull,
  removeAllProviderCopies,
  removeProviderCopy,
} from '~~/server/utils/skills/provider-upload'
import type { ProviderSkillDeleteOutcome } from '~~/server/utils/skills/provider-upload'
import {
  deleteSkillPrefix,
  skillPrefix,
  skillStagingUserPrefix,
  skillUserPrefix,
} from '~~/server/utils/skills/storage'
import type { SkillBlobBucket } from '~~/server/utils/skills/storage'
import {
  deleteSkillJevMarks,
  purgeUserSkillJevMarks,
} from '~~/server/utils/skills/jev/store'

type DbClient = ReturnType<typeof useDb>

const MAX_BATCH_QUERY_PARAMS = 90

export interface PurgeUserSkillsResult {
  providerCopiesDeleted: number
  providerCopiesFailed: number
  skillsDeleted: number
  skillVersionsDeleted: number
  skillFilesDeleted: number
  skillChatSettingsDeleted: number
  projectSkillsDeleted: number
  skillObjectsDeleted: number
  skillStagingObjectsDeleted: number
}

export interface DeleteUserSkillResult {
  skillDeleted: boolean
  skillVersionsDeleted: number
  skillFilesDeleted: number
  skillChatSettingsDeleted: number
  projectSkillsDeleted: number
  skillObjectsDeleted: number
  objectCleanupFailed: boolean
  providerCopy: ProviderSkillDeleteOutcome | 'none'
  providerCopyNames: string[]
  /** Copies in workspaces of organizations that the sweep tries again. */
  organizationCopiesLeft: number
}

export interface SkillChatCleanupResult {
  rowsDeleted: number
}

function chunkItems<T>(items: T[], chunkSize: number): T[][] {
  const chunks: T[][] = []

  for (let index = 0; index < items.length; index += chunkSize) {
    chunks.push(items.slice(index, index + chunkSize))
  }

  return chunks
}

/**
 * Chats are deleted: their per-chat skill choices go with them. The table
 * has no foreign key to `chats`, so nothing cascades. Best effort, never
 * throws: a leftover row only names a chat that no longer exists.
 */
export async function cleanupSkillsForDeletedChats(
  db: DbClient,
  input: { userId: number, chatIds: string[], logger: LoggerLike },
): Promise<SkillChatCleanupResult> {
  const result: SkillChatCleanupResult = { rowsDeleted: 0 }

  try {
    for (const chunk of chunkItems(
      [...new Set(input.chatIds)],
      MAX_BATCH_QUERY_PARAMS,
    )) {
      const rows = await db.delete(schema.skillChatSettings)
        .where(and(
          eq(schema.skillChatSettings.userId, input.userId),
          inArray(schema.skillChatSettings.chatPublicId, chunk),
        ))
        .returning({ id: schema.skillChatSettings.id })

      result.rowsDeleted += rows.length
    }
  } catch (exception) {
    input.logger.set({
      attributes: {
        skills: {
          cleanup: {
            chatDelete: {
              ...result,
              error: exceptionMessage(exception),
            },
          },
        },
      },
    })

    return result
  }

  if (result.rowsDeleted > 0) {
    input.logger.set({
      attributes: { skills: { cleanup: { chatDelete: result } } },
    })
  }

  return result
}

/**
 * Account deletion. None of the four skills tables has a foreign key to
 * `users`, so the rows are deleted explicitly: first the rows, then the R2
 * prefixes `user-skills/u<userId>/` and `skills-staging/u<userId>/`. A row
 * deleted before its blobs would leave unreachable objects behind if the R2
 * step then failed, but the retry of the account deletion lists the prefix
 * again, so the order loses nothing. Errors are rethrown so the account
 * deletion aborts and stays retryable.
 */
export async function purgeUserSkills(
  db: DbClient,
  userId: number,
  logger: LoggerLike,
  bucket: SkillBlobBucket = useFileStorage(),
): Promise<PurgeUserSkillsResult> {
  const providerCopies = await removeAllProviderCopies({ db, userId, logger })

  await anonymizeOrganizationCopies(db, userId)

  const skillChatSettings = await db.delete(schema.skillChatSettings)
    .where(eq(schema.skillChatSettings.userId, userId))
    .returning({ id: schema.skillChatSettings.id })
  const projectSkills = await db.delete(schema.projectSkills)
    .where(eq(schema.projectSkills.userId, userId))
    .returning({ id: schema.projectSkills.id })
  const skillFiles = await db.delete(schema.skillFiles)
    .where(eq(schema.skillFiles.userId, userId))
    .returning({ id: schema.skillFiles.id })
  const skillVersions = await db.delete(schema.skillVersions)
    .where(eq(schema.skillVersions.userId, userId))
    .returning({ id: schema.skillVersions.id })
  const skills = await db.delete(schema.skills)
    .where(eq(schema.skills.userId, userId))
    .returning({ id: schema.skills.id })
  const skillObjectsDeleted = await deleteSkillPrefix(
    skillUserPrefix(userId),
    bucket,
  )
  const skillStagingObjectsDeleted = await deleteSkillPrefix(
    skillStagingUserPrefix(userId),
    bucket,
  )
  await purgeUserSkillJevMarks({ userId })

  const result: PurgeUserSkillsResult = {
    providerCopiesDeleted: providerCopies.deleted,
    providerCopiesFailed: providerCopies.failed,
    skillsDeleted: skills.length,
    skillVersionsDeleted: skillVersions.length,
    skillFilesDeleted: skillFiles.length,
    skillChatSettingsDeleted: skillChatSettings.length,
    projectSkillsDeleted: projectSkills.length,
    skillObjectsDeleted,
    skillStagingObjectsDeleted,
  }

  logger.set({ attributes: { skills: { cleanup: { purge: result } } } })

  return result
}

/**
 * Deletes the Anthropic copy of the skill before its rows go. A failed
 * delete, also one without a key, does not stop the skill from being
 * deleted; the outcome is returned so the caller can point the user to the
 * Anthropic Console (BES-445). The names of a copy that stayed are returned
 * with it, because its row is the only record of them.
 */
async function removeSkillProviderCopy(
  db: DbClient,
  input: { userId: number, skillId: string, logger: LoggerLike },
): Promise<Pick<DeleteUserSkillResult, 'providerCopy' | 'providerCopyNames'>> {
  const [skill] = await db.select({
    id: schema.skills.id,
    name: schema.skills.name,
    providerSkillId: schema.skills.providerSkillId,
    providerSkillVersion: schema.skills.providerSkillVersion,
    providerUploadedName: schema.skills.providerUploadedName,
    providerDeletedAt: schema.skills.providerDeletedAt,
  })
    .from(schema.skills)
    .where(and(
      eq(schema.skills.userId, input.userId),
      eq(schema.skills.id, input.skillId),
    ))
    .limit(1)

  if (!skill?.providerSkillId || skill.providerDeletedAt) {
    return { providerCopy: 'none', providerCopyNames: [] }
  }

  const providerCopy = await removeProviderCopy({
    db,
    userId: input.userId,
    skill,
    apiKey: await loadAnthropicApiKeyOrNull(db, input.userId, input.logger),
    logger: input.logger,
  })

  return {
    providerCopy,
    providerCopyNames: providerCopy === 'failed'
      ? listProviderCopyNames(skill.name, skill.providerUploadedName)
      : [],
  }
}

/**
 * Deletes one skill of a user: its per-chat choices, files, versions and row
 * in one batch, then every object under its R2 prefix. The rows go first, so
 * a skill never survives without its files. A failed prefix delete is not
 * fatal: the objects belong to no row any more and the hourly sweep removes
 * them. The skill id is logged, because the D1 restore runbook replays
 * deletes from the logs (docs/d1-restore-reconciliation.md). The names of a
 * copy that stayed are never logged.
 */
export async function deleteUserSkill(
  db: DbClient,
  input: { userId: number, skillId: string, logger: LoggerLike },
  bucket: SkillBlobBucket = useFileStorage(),
): Promise<DeleteUserSkillResult> {
  const { userId, skillId, logger } = input
  const copyRemoval = await removeSkillProviderCopy(db, input)

  const [chatSettings, projectPins, files, versions, skills] = await db.batch([
    db.delete(schema.skillChatSettings)
      .where(and(
        eq(schema.skillChatSettings.userId, userId),
        eq(schema.skillChatSettings.skillId, skillId),
      ))
      .returning({ id: schema.skillChatSettings.id }),
    db.delete(schema.projectSkills)
      .where(and(
        eq(schema.projectSkills.userId, userId),
        eq(schema.projectSkills.skillId, skillId),
      ))
      .returning({ id: schema.projectSkills.id }),
    db.delete(schema.skillFiles)
      .where(and(
        eq(schema.skillFiles.userId, userId),
        eq(schema.skillFiles.skillId, skillId),
      ))
      .returning({ id: schema.skillFiles.id }),
    db.delete(schema.skillVersions)
      .where(and(
        eq(schema.skillVersions.userId, userId),
        eq(schema.skillVersions.skillId, skillId),
      ))
      .returning({
        id: schema.skillVersions.id,
        version: schema.skillVersions.version,
      }),
    db.delete(schema.skills)
      .where(and(
        eq(schema.skills.userId, userId),
        eq(schema.skills.id, skillId),
      ))
      .returning({ id: schema.skills.id }),
  ])
  const result: DeleteUserSkillResult = {
    skillDeleted: skills.length > 0,
    skillVersionsDeleted: versions.length,
    skillFilesDeleted: files.length,
    skillChatSettingsDeleted: chatSettings.length,
    projectSkillsDeleted: projectPins.length,
    skillObjectsDeleted: 0,
    objectCleanupFailed: false,
    ...copyRemoval,
    organizationCopiesLeft: 0,
  }

  if (!result.skillDeleted) {
    return result
  }

  const organizationCopies = await removeOrganizationCopies({
    db,
    owner: { userId, skillId },
    logger,
  })

  result.organizationCopiesLeft = organizationCopies.left

  await invalidateStorageCache(userId, logger)

  await deleteSkillJevMarks({
    userId,
    skillId,
    versions: versions.map(row => row.version),
  })

  try {
    result.skillObjectsDeleted = await deleteSkillPrefix(
      skillPrefix(userId, skillId),
      bucket,
    )
  } catch (exception) {
    result.objectCleanupFailed = true

    logger.set({
      attributes: {
        skills: {
          cleanup: {
            skillDeleteObjectsError: exceptionMessage(exception),
          },
        },
      },
    })
  }

  const { providerCopyNames: _names, ...logged } = result

  logger.set({
    attributes: {
      skills: { cleanup: { skillDelete: { skillId, ...logged } } },
    },
  })

  return result
}
