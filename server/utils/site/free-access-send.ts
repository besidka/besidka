import type { Tools } from '#shared/types/chats.d'
import type { KeyScope } from '~~/server/utils/keys/resolver'
import { eq } from 'drizzle-orm'
import { OWN_KEY_TOOL_LABELS } from '#shared/utils/free-access'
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

/**
 * The tools of the first answer in a chat. The saved message decides, so a
 * retry runs as the first try did. But a refusal takes a tool off the saved
 * message, and a person who then adds an own key and still asks for that tool
 * must get it, not an answer without it (BES-801).
 */
export function resolveFirstMessageTools(
  scope: Pick<KeyScope, 'siteService'>,
  savedTools: Tools,
  requestedTools: Tools,
): Tools {
  const isRefusedToolAsked = scope.siteService !== undefined
    && requestedTools.some((tool) => {
      return OWN_KEY_TOOL_LABELS[tool] && !savedTools.includes(tool)
    })

  return isRefusedToolAsked ? requestedTools : savedTools
}
