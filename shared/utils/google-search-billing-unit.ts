export type GoogleSearchBillingUnit = 'query' | 'grounded-prompt'

/**
 * Gemini 3.x bills Grounding with Google Search per deduplicated non-empty
 * search query; Gemini 2.5 and earlier instead bill per grounded
 * prompt/request regardless of how many queries that request ran. The AI
 * SDK's Google provider exposes no generation field to read this from, so it
 * is inferred from the model id string. Google's page covers "Gemini 3 and
 * newer", so Gemini 4 bills per query too (rechecked 2026-12-13). A Gemini
 * name without a version (`gemini-helium`) is newer than the numbered ones
 * and bills per query as well (checked 2026-12-22). See
 * https://ai.google.dev/gemini-api/docs/google-search.
 */
export function getGoogleSearchBillingUnit(
  modelId: string,
): GoogleSearchBillingUnit | undefined {
  const match = modelId.match(/^gemini-(\d+)?/)

  if (!match) {
    return undefined
  }

  if (!match[1]) {
    return 'query'
  }

  return Number(match[1]) >= 3 ? 'query' : 'grounded-prompt'
}
