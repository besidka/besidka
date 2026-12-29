import type { Tools } from '#shared/types/chats.d'
import type { OrganizationFeatureGroupKey } from '#shared/utils/organization-features'
import type { OrganizationPolicy } from '~~/server/utils/organizations/policy'
import { eq } from 'drizzle-orm'
import { isWebSearchTool } from '#shared/utils/message-metadata'
import * as schema from '~~/server/db/schema'
import {
  assertFeatureGroupAllowed,
  isFeatureGroupOff,
} from '~~/server/utils/organizations/policy'

/**
 * One rule for a tool that somebody turned off, for the organization of the
 * chat (BES-856) and for an offer on a key of the site (BES-863): a tool that
 * a person asks for is refused with the reason, and never left out in silence.
 * See "Tools of a chat" in `docs/organizations.md`.
 */

type DbClient = ReturnType<typeof useDb>

interface SavedMessage {
  id: string
  tools?: Tools | null
}

/**
 * A new chat saves its first message with the tools before the model is known,
 * and every retry of that message takes the saved tools. So the refusal also
 * takes them off the message: the person was told once, and the next send
 * without the tool goes through. A send that still asks for the tool is
 * refused again.
 */
export async function dropRefusedTools(
  db: DbClient,
  message: SavedMessage | undefined,
  keepTools: (savedTools: Tools) => Tools,
): Promise<void> {
  const savedTools = message?.tools ?? []
  const keptTools = keepTools(savedTools)

  if (message && keptTools.length < savedTools.length) {
    await db
      .update(schema.messages)
      .set({ tools: keptTools })
      .where(eq(schema.messages.id, message.id))
  }
}

function getToolGroupKey(tool: Tools[number]): OrganizationFeatureGroupKey {
  if (isWebSearchTool(tool)) {
    return 'web-search'
  }

  return tool === 'image_generation' ? 'image-generation' : 'code-execution'
}

/** Refuses a tool that the organization of the chat turned off. */
export function assertToolsAllowed(
  policy: OrganizationPolicy | null,
  tools: Readonly<Tools>,
): void {
  for (const tool of tools) {
    assertFeatureGroupAllowed(policy, getToolGroupKey(tool))
  }
}

/** The same for a send, whose first message may be saved with the tool. */
export async function refuseOffTools(input: {
  db: DbClient
  policy: OrganizationPolicy | null
  tools: Readonly<Tools>
  firstUserMessage?: SavedMessage
}): Promise<void> {
  const { db, firstUserMessage, policy, tools } = input

  try {
    assertToolsAllowed(policy, [...firstUserMessage?.tools ?? [], ...tools])
  } catch (exception) {
    await dropRefusedTools(db, firstUserMessage, (savedTools) => {
      return savedTools.filter((tool) => {
        return !isFeatureGroupOff(policy, getToolGroupKey(tool))
      })
    })

    throw exception
  }
}
