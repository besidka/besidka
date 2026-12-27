import type { BackgroundRunRow } from '~~/server/utils/chats/background/runs'
import type { ResearchRuntime } from '~~/server/utils/research/runtime'
import { isInReachableSpace } from '~~/server/utils/spaces/filters'

type NotifiedRun = Pick<
  BackgroundRunRow,
  'chatId' | 'userId' | 'appOrigin' | 'status' | 'reason'
>

interface PushText {
  title: string
  body: string
}

/** What the user reads when the background part ends, or null for nothing. */
export function describeBackgroundRunEnd(
  run: Pick<NotifiedRun, 'status' | 'reason'>,
): PushText | null {
  if (run.status === 'completed') {
    return {
      title: 'Your response is ready',
      body: 'Open the chat to see what Besidka generated for you.',
    }
  }

  if (run.status === 'needs-approval') {
    return {
      title: 'Your task needs your approval',
      body: 'Open the chat to allow or deny the next step.',
    }
  }

  if (run.status === 'failed') {
    return {
      title: 'Your task stopped',
      body: 'Something interrupted it. Open the chat to see what is done.',
    }
  }

  if (run.status !== 'paused' || run.reason === 'feature-off') {
    return null
  }

  return {
    title: 'Your task is paused',
    body: run.reason === 'cost-limit'
      ? 'It reached your cost limit. Open the chat to continue.'
      : 'It reached its limit in the background. Open the chat to continue.',
  }
}

export async function notifyBackgroundRunEnd(input: {
  db: ReturnType<typeof useDb>
  run: NotifiedRun
  runtime: ResearchRuntime
}): Promise<void> {
  const { db, run, runtime } = input
  const { vapid, waitUntil } = runtime
  const text = describeBackgroundRunEnd(run)

  if (!text || !waitUntil || !isPushConfigured(vapid)) {
    return
  }

  const chat = await db.query.chats.findFirst({
    where: { id: run.chatId, RAW: isInReachableSpace },
    columns: { slug: true },
  })

  if (!chat) {
    return
  }

  waitUntil(sendPushNotificationToUser(
    db,
    run.userId,
    { ...text, url: `/chats/${chat.slug}` },
    vapid,
    waitUntil,
    run.appOrigin ?? undefined,
    { skipActiveDevices: true },
  ))
}
