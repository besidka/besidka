export const SEARCH_RESULT_TITLE_MAX_LENGTH = 160

/**
 * A result title short enough to be a title. The title of an X post is the
 * whole post, and titles stay in the stored message after the page text is
 * dropped (`persist-redaction.ts`), so a longer one is cut with an ellipsis.
 */
export function toSearchResultTitle(title: string): string {
  const characters = Array.from(title)

  if (characters.length <= SEARCH_RESULT_TITLE_MAX_LENGTH) {
    return title
  }

  const kept = characters
    .slice(0, SEARCH_RESULT_TITLE_MAX_LENGTH - 1)
    .join('')
    .trimEnd()

  return `${kept}…`
}
