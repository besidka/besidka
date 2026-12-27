import { createError } from 'evlog'
import { moveChatsToProject } from '~~/server/utils/chats/lifecycle'
import { defineEventHandler, readValidatedBody } from 'nuxt/server'
import { useRequestLogger } from '~~/server/utils/logging/request-logger'
import { isOpenProject } from '~~/server/utils/projects/access'
import { isInReachableSpace } from '~~/server/utils/spaces/filters'
import { SPACE_MISMATCH_CODE } from '#shared/utils/spaces'

export default defineEventHandler(async (event) => {
  const logger = useRequestLogger(event)

  const body = await readValidatedBody(event, z.object({
    chatIds: z.array(z.string().nonempty()).min(1).max(100),
    projectId: z.string().nonempty().nullable(),
  }).safeParse)

  if (body.error) {
    throw createError({
      message: 'Invalid request body',
      status: 400,
      why: body.error.message,
    })
  }

  const session = await useUserSession()

  if (!session) {
    return useUnauthorizedError()
  }

  const db = useDb()
  const userId = parseInt(session.user.id)

  logger.set({
    userId,
    chatCount: body.data.chatIds.length,
    projectId: body.data.projectId,
  })

  const chats = await db.query.chats.findMany({
    where: {
      userId,
      id: { in: body.data.chatIds },
      RAW: isInReachableSpace,
    },
    columns: {
      id: true,
      organizationId: true,
      projectId: true,
    },
  })
  const chatsToMove = chats.filter((chat) => {
    return chat.projectId !== body.data.projectId
  })

  if (chatsToMove.length === 0) {
    return { success: true }
  }

  if (body.data.projectId !== null) {
    const project = await db.query.projects.findFirst({
      where: {
        id: body.data.projectId!,
        RAW: table => isOpenProject(table, userId),
      },
      columns: { id: true, organizationId: true },
    })

    if (!project) {
      throw createError({
        message: 'Project not found',
        status: 403,
        why: 'Project does not exist or you cannot open it',
      })
    }

    const isFromAnotherSpace = chatsToMove.some((chat) => {
      return chat.organizationId !== project.organizationId
    })

    if (isFromAnotherSpace) {
      throw createError({
        message: 'This project is in another space',
        status: 409,
        code: SPACE_MISMATCH_CODE,
        why: 'A chat stays in its personal or organization space.',
        fix: 'Choose a project from the same space.',
      })
    }

    await moveChatsToProject(db, userId, chatsToMove, project)

    return { success: true }
  }

  await moveChatsToProject(db, userId, chatsToMove, null)

  return { success: true }
})
