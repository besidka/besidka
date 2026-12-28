import { createError } from 'evlog'
import { isPersistedMessageRole } from '#shared/utils/chat-message-role'
import * as schema from '~~/server/db/schema'
import { findVisibleBackgroundRun } from '~~/server/utils/chats/background/runs'
import { resolveActiveShareBySlug } from '~~/server/utils/chats/share'
import { reconstructGeneratedImageParts } from '~~/server/utils/files/reconstruct-generated-image-parts'
import { markDeletedConnectorImages } from '~~/server/utils/files/connector-images'
import { rewriteBranchedChatFileParts } from '~~/server/utils/files/rewrite-share-file-urls'
import { isCustomResearchJob } from '~~/server/utils/research/custom/job'
import { toResearchJobView } from '~~/server/utils/research/job-view'
import { listChatVoiceCalls } from '~~/server/utils/voice-chat/cost'
import { chatHoldsGoogleData } from '~~/server/utils/tool-approval/google'
import { defineEventHandler } from 'nuxt/server'
import { getDecodedRouterParams } from '~~/server/utils/http/get-decoded-router-params'
import { toOpenProjectId } from '~~/server/utils/projects/access'
import { listOpenFileKeys } from '~~/server/utils/space-shares/reader'
import { isInReachableSpace } from '~~/server/utils/spaces/filters'

const RECENTLY_FAILED_RESEARCH_JOB_WINDOW_MS = 24 * 60 * 60 * 1000

export default defineEventHandler(async (event) => {
  const params = z.object({
    slug: z.ulid(),
  }).safeParse(getDecodedRouterParams(event))

  if (params.error) {
    throw createError({
      message: 'Invalid request parameters',
      status: 400,
      why: params.error.message,
    })
  }

  const session = await useUserSession()

  if (!session) {
    return useUnauthorizedError()
  }

  const userId = parseInt(session.user.id)
  const db = useDb()

  const chat = await db.query.chats.findFirst({
    where: {
      slug: params.data.slug,
      userId,
      RAW: isInReachableSpace,
    },
    columns: {
      id: true,
      slug: true,
      organizationId: true,
      title: true,
      projectId: true,
      branchedFromShareSlug: true,
      memoryExcluded: true,
      googleDataAt: true,
    },
    with: {
      messages: {
        columns: {
          id: true,
          publicId: true,
          role: true,
          parts: true,
          tools: true,
          reasoning: true,
          createdAt: true,
          usage: true,
          voiceInput: true,
          voiceCallId: true,
          readAloud: true,
        },
      },
    },
  })

  if (!chat) {
    throw createError({
      message: 'Chat not found.',
      status: 404,
    })
  }

  const messages = chat.messages
    .filter((message) => {
      return isPersistedMessageRole(message.role)
    })
    .map(message => ({
      ...message,
      id: message.publicId ?? message.id,
    }))

  const sourceShare = chat.branchedFromShareSlug
    ? await resolveActiveShareBySlug(chat.branchedFromShareSlug)
    : null

  const resolvedMessages = chat.branchedFromShareSlug
    ? await rewriteBranchedChatFileParts(
      messages,
      userId,
      sourceShare?.id ?? null,
      sourceShare
        ? undefined
        : await listOpenFileKeys(db, userId, chat.branchedFromShareSlug),
    )
    : messages

  async function restoreMessageImages() {
    return await markDeletedConnectorImages(
      db,
      userId,
      await reconstructGeneratedImageParts(resolvedMessages, userId),
    )
  }

  const [
    messagesWithGeneratedImages,
    voiceCalls,
    latestResearchJob,
    backgroundRun,
    projectId,
  ] = await Promise.all([
    restoreMessageImages(),
    listChatVoiceCalls(db, userId, chat.id),
    db.query.researchJobs.findFirst({
      where: { chatId: chat.id },
      orderBy: { id: 'desc' },
    }),
    findVisibleBackgroundRun(db, chat.id),
    toOpenProjectId(db, userId, chat.projectId),
  ])

  const { googleDataAt, ...chatColumns } = chat

  return {
    ...chatColumns,
    projectId,
    holdsGoogleData: chatHoldsGoogleData({
      googleDataAt,
      messages: chat.messages,
    }),
    messages: messagesWithGeneratedImages,
    voiceChatCost: voiceCalls.reduce((sum, entry) => sum + entry.cost, 0),
    activeResearchJob: isVisibleResearchJob(
      latestResearchJob,
      messages.at(-1)?.id,
    )
      ? toResearchJobView(latestResearchJob)
      : null,
    backgroundRun,
  }
})

/**
 * A custom run that ended without a report stays visible while its question
 * is the last message. Without it the page would take that question for an
 * unanswered chat message and send it to the model again.
 */
function isVisibleResearchJob(
  job: typeof schema.researchJobs.$inferSelect | undefined,
  lastMessageId: string | undefined,
): job is typeof schema.researchJobs.$inferSelect {
  if (!job) {
    return false
  }

  if (job.status === 'pending' || job.status === 'running') {
    return true
  }

  if (isCustomResearchJob(job) && job.status !== 'completed') {
    return lastMessageId === job.userMessageId
  }

  if (job.status !== 'failed' || !job.completedAt) {
    return false
  }

  return Date.now() - job.completedAt.getTime()
    < RECENTLY_FAILED_RESEARCH_JOB_WINDOW_MS
}
