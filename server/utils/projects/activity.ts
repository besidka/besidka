import { and, eq } from 'drizzle-orm'
import * as schema from '~~/server/db/schema'
import { findOpenProject } from '~~/server/utils/projects/access'
import { saveProjectState } from '~~/server/utils/projects/state'
import { isInReachableSpace } from '~~/server/utils/spaces/filters'

/**
 * This person wrote in a chat of the project. In a project that somebody else
 * owns only this person sees it, because chats are private (BES-818).
 */
export async function touchProjectActivity(
  db: ReturnType<typeof useDb>,
  userId: number,
  projectId: string,
  activityAt: Date,
): Promise<void> {
  const owned = await db.update(schema.projects)
    .set({ activityAt })
    .where(and(
      eq(schema.projects.id, projectId),
      eq(schema.projects.userId, userId),
      isInReachableSpace(schema.projects),
    ))
    .returning({ id: schema.projects.id })

  if (owned.length > 0) {
    return
  }

  const project = await findOpenProject(db, userId, projectId)

  if (project) {
    await saveProjectState(db, userId, project, { activityAt })
  }
}

export async function refreshProjectActivityAt(
  projectIds: Array<string | null | undefined>,
  userId: number,
  db: ReturnType<typeof useDb>,
) {
  const uniqueProjectIds = [...new Set(projectIds)].filter(
    (projectId): projectId is string => {
      return projectId !== null && projectId !== undefined
    },
  )

  for (const projectId of uniqueProjectIds) {
    const project = await findOpenProject(db, userId, projectId)

    if (!project) {
      continue
    }

    const latestChat = await db.query.chats.findFirst({
      where: { projectId: project.id, userId, RAW: isInReachableSpace },
      columns: {
        activityAt: true,
      },
      orderBy: { activityAt: 'desc' },
    })

    if (project.role !== 'owner') {
      await saveProjectState(db, userId, project, {
        activityAt: latestChat?.activityAt ?? null,
      })

      continue
    }

    await db.update(schema.projects)
      .set({
        activityAt: latestChat?.activityAt ?? project.createdAt,
      })
      .where(and(
        eq(schema.projects.id, project.id),
        eq(schema.projects.userId, userId),
        isInReachableSpace(schema.projects),
      ))
  }
}
