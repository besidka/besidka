import type { Tools } from '#shared/types/chats.d'
import type { KeyScope } from '~~/server/utils/keys/resolver'
import { eq } from 'drizzle-orm'
import * as schema from '~~/server/db/schema'
import {
  assertToolsOnSiteKey,
  withoutOwnKeyTools,
} from '~~/server/utils/site/free-access-tools'

type DbClient = ReturnType<typeof useDb>

/**
 * Refuses a send that asks a key of the site for a tool it does not pay for.
 * A new chat saves its first message with the tools before any key is known,
 * and every retry of that message takes the saved tools. So the refusal also
 * takes them off the message: the person was told once, and the next send
 * without the tool goes through. A send that still asks for the tool is
 * refused again.
 */
export async function refuseToolsOnSiteKey(input: {
  db: DbClient
  scope: KeyScope
  /** What the send would use. */
  tools: Readonly<Tools>
  /** What the request asks for, also when the saved tools win over it. */
  requestedTools: Readonly<Tools>
  firstUserMessage?: { id: string, tools?: Tools | null }
}): Promise<void> {
  const { db, firstUserMessage, requestedTools, scope, tools } = input

  try {
    assertToolsOnSiteKey(scope, [...tools, ...requestedTools])
  } catch (exception) {
    const savedTools = firstUserMessage?.tools ?? []
    const keptTools = withoutOwnKeyTools(savedTools)

    if (firstUserMessage && keptTools.length < savedTools.length) {
      await db
        .update(schema.messages)
        .set({ tools: keptTools })
        .where(eq(schema.messages.id, firstUserMessage.id))
    }

    throw exception
  }
}
