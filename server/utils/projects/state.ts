import { and, eq } from 'drizzle-orm'
import * as schema from '~~/server/db/schema'

/**
 * The pin and the last activity of a person in a project that somebody else
 * owns (BES-818). The owner has both on the project itself.
 */

type DbClient = ReturnType<typeof useDb>

const { projectMembers, projectStates } = schema

export async function findProjectState(
  db: DbClient,
  userId: number,
  projectId: string,
) {
  const [state] = await db
    .select({
      pinnedAt: projectStates.pinnedAt,
      activityAt: projectStates.activityAt,
    })
    .from(projectStates)
    .where(and(
      eq(projectStates.projectId, projectId),
      eq(projectStates.userId, userId),
    ))
    .limit(1)

  return state ?? null
}

/**
 * When the person last used a project that somebody else owns. Before that it
 * is when they were added, the same as in `selectOpenProjects`.
 */
export async function findOwnActivityAt(
  db: DbClient,
  userId: number,
  project: { id: string, createdAt: Date },
  state: { activityAt: Date | null } | null,
): Promise<Date> {
  if (state?.activityAt) {
    return state.activityAt
  }

  const [member] = await db
    .select({ createdAt: projectMembers.createdAt })
    .from(projectMembers)
    .where(and(
      eq(projectMembers.projectId, project.id),
      eq(projectMembers.userId, userId),
    ))
    .limit(1)

  return member?.createdAt ?? project.createdAt
}

/** The caller has checked that the person can open the project. */
export async function saveProjectState(
  db: DbClient,
  userId: number,
  project: { id: string, organizationId: number | null },
  state: { pinnedAt?: Date | null, activityAt?: Date | null },
): Promise<void> {
  if (project.organizationId === null) {
    return
  }

  await db.insert(projectStates)
    .values({
      projectId: project.id,
      organizationId: project.organizationId,
      userId,
      ...state,
    })
    .onConflictDoUpdate({
      target: [projectStates.projectId, projectStates.userId],
      set: { ...state, updatedAt: new Date() },
    })
}
