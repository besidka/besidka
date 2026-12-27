import type { UIMessage } from 'ai'
import type {
  ResearchMetadata,
  ResearchTraceEntry,
} from '#shared/types/research.d'
import type { ResearchSource } from '~~/server/utils/research/types.d'
import type * as schema from '~~/server/db/schema'
import type { VapidKeys } from '~~/server/utils/push'
import { isInReachableSpace } from '~~/server/utils/spaces/filters'

type DbClient = ReturnType<typeof useDb>

function isHttpUrl(value: string): boolean {
  try {
    const parsed = new URL(value)

    return parsed.protocol === 'http:' || parsed.protocol === 'https:'
  } catch {
    return false
  }
}

/** The parts of the chat message that holds a report, for both engines. */
export function buildResearchAssistantParts(input: {
  text: string
  sources: readonly ResearchSource[]
  trace?: readonly ResearchTraceEntry[]
  metadata: ResearchMetadata
}): UIMessage['parts'] {
  const safeSources = input.sources.filter((source) => {
    return isHttpUrl(source.url)
  })

  return [
    { type: 'text', text: input.text },
    ...safeSources.map(source => ({
      type: 'source-url' as const,
      sourceId: source.sourceId,
      url: source.url,
      title: source.title,
    })),
    { type: 'data-research' as const, data: input.metadata },
    ...(input.trace?.length
      ? [{
        type: 'data-research-trace' as const,
        data: { entries: input.trace },
      }]
      : []),
  ] as UIMessage['parts']
}

/** Sends the push notification about a report that is now in its chat. */
export async function notifyResearchReady(input: {
  db: DbClient
  job: Pick<
    typeof schema.researchJobs.$inferSelect,
    'chatId' | 'userId' | 'origin'
  >
  vapid: VapidKeys
  waitUntil?: (promise: Promise<unknown>) => void
}): Promise<void> {
  const { db, job, vapid, waitUntil } = input

  if (!waitUntil || !isPushConfigured(vapid)) {
    return
  }

  const chat = await db.query.chats.findFirst({
    where: { id: job.chatId, RAW: isInReachableSpace },
    columns: { slug: true },
  })

  if (!chat) {
    return
  }

  waitUntil(sendPushNotificationToUser(
    db,
    job.userId,
    {
      title: 'Your research is ready',
      body: 'Tap to view your report.',
      url: `/chats/${chat.slug}`,
      tag: 'besidka-research-ready',
    },
    vapid,
    waitUntil,
    job.origin ?? undefined,
    { skipActiveDevices: true },
  ))
}
