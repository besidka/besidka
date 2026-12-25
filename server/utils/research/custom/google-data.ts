import { createError } from 'evlog'

/**
 * A run writes its own search queries and sends them to a search provider, so
 * it never starts from a chat with Google data. Chats turn web search off
 * there for the same reason.
 */
export function assertNoGoogleDataForResearch(holdsGoogleData: boolean): void {
  if (!holdsGoogleData) {
    return
  }

  throw createError({
    message: 'Deep research is not available in a chat with Google data.',
    status: 403,
    why: 'Its web searches could carry your Google content to a search engine.',
    fix: 'Start the research in a new chat.',
  })
}
