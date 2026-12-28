import { and, eq, isNull, sql } from 'drizzle-orm'
import { createError } from 'evlog'
import { PROJECT_INSTRUCTIONS_CHANGED_CODE } from '#shared/utils/project-sharing'
import * as schema from '~~/server/db/schema'
import {
  isOpenProject,
  requireOpenProject,
} from '~~/server/utils/projects/access'
import {
  loadInstructionsAuthor,
} from '~~/server/utils/projects/instructions-author'

type DbClient = ReturnType<typeof useDb>

export interface SavedProjectInstructions {
  instructions: string | null
  instructionsVersion: number
  instructionsUpdatedAt: Date
}

/**
 * Saves the instructions if nobody changed them since `version`, the one that
 * the person read (BES-818). The check and the write are one statement, so
 * two people who save together cannot overwrite each other. Without a version
 * (a tab from before the update, a tool) only a project that nobody else can
 * open is saved.
 */
export async function updateProjectInstructions(
  db: DbClient,
  userId: number,
  projectId: string,
  input: { instructions: string | null, version?: number },
): Promise<SavedProjectInstructions> {
  const { projects } = schema

  await requireOpenProject(db, userId, projectId, 'edit')

  const now = new Date()
  const [saved] = await db.update(projects)
    .set({
      instructions: input.instructions,
      instructionsVersion:
        sql`coalesce(${projects.instructionsVersion}, 0) + 1`,
      instructionsUpdatedAt: now,
      instructionsUpdatedBy: userId,
      updatedAt: now,
    })
    .where(and(
      eq(projects.id, projectId),
      isOpenProject(projects, userId, 'edit'),
      input.version === undefined
        ? isNull(projects.audience)
        : sql`coalesce(${projects.instructionsVersion}, 0) = ${input.version}`,
    ))
    .returning({ version: projects.instructionsVersion })

  if (saved) {
    return {
      instructions: input.instructions,
      instructionsVersion: saved.version ?? 0,
      instructionsUpdatedAt: now,
    }
  }

  const current = await requireOpenProject(db, userId, projectId, 'edit')
  const author = await loadInstructionsAuthor(db, current)

  throw createError({
    message: 'The instructions changed since you opened them',
    status: 409,
    code: PROJECT_INSTRUCTIONS_CHANGED_CODE,
    why: author && author.id !== userId
      ? `${author.name} saved a newer version. Yours is not saved.`
      : 'A newer version was saved. Yours is not saved.',
    fix: 'Look at the newer version, then save yours again.',
  })
}
