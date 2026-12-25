import type { SearchProvider } from '#shared/types/message-usage.d'

/** Everyone that can run a web search for an answer. */
const SEARCH_PROVIDERS = [
  'google',
  'anthropic',
  'openai',
  'xai',
  'deepseek',
  'moonshotai',
  'qwen',
  'brave',
  'exa',
] as const satisfies readonly SearchProvider[]

export function isSearchProvider(value: unknown): value is SearchProvider {
  return typeof value === 'string'
    && (SEARCH_PROVIDERS as readonly string[]).includes(value)
}
