import { deleteAutoWebSearchFeedbackForChats } from '~~/server/utils/chats/auto-web-search-feedback'
import { deleteVoiceCallsForChats } from '~~/server/utils/voice-chat/calls'
import { createError } from 'evlog'
import { and, eq, inArray } from 'drizzle-orm'
import * as schema from '~~/server/db/schema'
import { refreshProjectActivityAt } from '~~/server/utils/projects/activity'
import { markProjectsMemoryStale } from '~~/server/utils/projects/memory'
import {
  cleanupFilesOrphanedByChatDeletion,
  deleteConnectorImagesOfDeletedChats,
  findChatsOriginFiles,
  withoutConnectorImageFiles,
} from '~~/server/utils/files/chat-deletion-cleanup'
import { findChatsConnectorImageFiles } from '~~/server/utils/files/connector-images'
import { exceptionMessage } from '~~/server/utils/evlog-attributes'
import { detachChatsFromMemory } from '~~/server/utils/memory/chat-deletion'
import { detachArtifactsFromChats } from '~~/server/utils/artifacts/store'
import { cleanupDocumentsForDeletedChats } from '~~/server/utils/documents/cleanup'
import { cleanupSkillsForDeletedChats } from '~~/server/utils/skills/cleanup'
import {
  cleanupConnectorsForDeletedChats,
} from '~~/server/utils/connectors/cleanup'
import {
  cleanupToolApprovalsForDeletedChats,
} from '~~/server/utils/tool-approval/cleanup'
import { cancelCustomResearchRuns } from '~~/server/utils/research/custom/end'
import { removeChatsFromSearchIndex } from '~~/server/utils/search/index-writer'
import { defineEventHandler, readValidatedBody } from 'nuxt/server'
import { useRequestLogger } from '~~/server/utils/logging/request-logger'
import { isInReachableSpace } from '~~/server/utils/spaces/filters'

export default defineEventHandler(async (event) => {
  const logger = useRequestLogger(event)
  const body = await readValidatedBody(event, z.object({
    chatIds: z.array(z.string().nonempty()).min(1).max(90),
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
    chatIdsCount: body.data.chatIds.length,
  })
  const chats = await db.query.chats.findMany({
    where: {
      userId,
      id: { in: body.data.chatIds },
      RAW: isInReachableSpace,
    },
    columns: {
      id: true,
      slug: true,
      projectId: true,
    },
  })

  logger.set({
    attributes: {
      chatBulkDelete: {
        chatSlugs: chats.map(chat => chat.slug),
      },
    },
  })

  const connectorImageFiles = await findChatsConnectorImageFiles(
    db,
    chats.map(chat => chat.id),
    userId,
  )
  const originFiles = withoutConnectorImageFiles(
    await findChatsOriginFiles(chats.map(chat => chat.id), userId),
    connectorImageFiles,
  )

  await cancelCustomResearchRuns(
    db,
    { userId, chatIds: chats.map(chat => chat.id) },
    logger,
  )

  await detachChatsFromMemory({
    db,
    userId,
    chatIds: chats.map(chat => chat.id),
    logger,
  })

  await detachArtifactsFromChats({
    db,
    userId,
    chatIds: chats.map(chat => chat.id),
  })

  await removeChatsFromSearchIndex({
    db,
    userId,
    chatIds: body.data.chatIds,
    logger,
    stage: 'chat-delete-bulk',
  })

  await db.delete(schema.chats)
    .where(and(
      eq(schema.chats.userId, userId),
      isInReachableSpace(schema.chats),
      inArray(schema.chats.id, body.data.chatIds),
    ))

  await refreshProjectActivityAt(
    chats.map(chat => chat.projectId),
    userId,
    db,
  )
  await markProjectsMemoryStale(
    chats.map(chat => chat.projectId),
    userId,
    db,
  )

  try {
    await cleanupFilesOrphanedByChatDeletion(originFiles, userId, logger)
  } catch (exception) {
    logger.set({
      orphanedFileCleanup: {
        phase: 'cleanup',
        candidateCount: originFiles.length,
      },
      attributes: {
        orphanedFileCleanup: {
          error: exceptionMessage(exception),
        },
      },
    })
  }

  await deleteConnectorImagesOfDeletedChats(
    db,
    userId,
    connectorImageFiles,
    logger,
  )

  await cleanupDocumentsForDeletedChats(db, {
    userId,
    chatIds: chats.map(chat => chat.id),
    logger,
  })

  await cleanupSkillsForDeletedChats(db, {
    userId,
    chatIds: chats.map(chat => chat.id),
    logger,
  })

  await cleanupConnectorsForDeletedChats(db, {
    userId,
    chatIds: chats.map(chat => chat.id),
    logger,
  })

  await cleanupToolApprovalsForDeletedChats(db, {
    userId,
    chatIds: chats.map(chat => chat.id),
    logger,
  })

  await deleteAutoWebSearchFeedbackForChats(
    db,
    userId,
    chats.map(chat => chat.id),
  )

  await deleteVoiceCallsForChats(
    db,
    userId,
    chats.map(chat => chat.id),
  )

  return { success: true }
})
