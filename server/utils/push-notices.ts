import { and, eq } from 'drizzle-orm'
import * as schema from '~~/server/db/schema'

type DbClient = ReturnType<typeof useDb>

export interface PushNotice {
  title: string
  url: string
}

/** Leaves a notice for the open page of a device, instead of a push. */
export async function holdPushNotice(
  db: DbClient,
  userId: number,
  subscriptionId: number,
  notice: PushNotice,
): Promise<number> {
  const { id } = await db.insert(schema.pushNotices)
    .values({ userId, subscriptionId, title: notice.title, url: notice.url })
    .returning({ id: schema.pushNotices.id })
    .get()

  return id
}

/**
 * True when the page has not taken the notice, so the push has to go out.
 * The delete is the claim: the page and the server never both show it. An
 * error counts as not taken, because an extra push is better than none.
 */
export async function takeBackPushNotice(
  db: DbClient,
  noticeId: number,
): Promise<boolean> {
  try {
    const taken = await db.delete(schema.pushNotices)
      .where(eq(schema.pushNotices.id, noticeId))
      .returning({ id: schema.pushNotices.id })

    return taken.length > 0
  } catch (exception) {
    void exception

    return true
  }
}

/**
 * Hands the held notices of a device to its open page. The user is matched
 * too: a browser that changed hands keeps its subscription row.
 */
export async function takePushNotices(
  db: DbClient,
  userId: number,
  subscriptionId: number,
): Promise<PushNotice[]> {
  return await db.delete(schema.pushNotices)
    .where(and(
      eq(schema.pushNotices.subscriptionId, subscriptionId),
      eq(schema.pushNotices.userId, userId),
    ))
    .returning({
      title: schema.pushNotices.title,
      url: schema.pushNotices.url,
    })
}
