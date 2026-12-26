import type { MessageReadAloud } from './read-aloud.d'
import type { MessageVoiceInput } from './voice-input.d'
import type { KnowledgeDecisionMode } from '#shared/types/project-knowledge.d'
import type { AutoWebSearchOutcome } from '#shared/utils/auto-web-search'

export type SearchBillingUnit = 'query' | 'grounded-prompt' | 'search'

// The provider that actually ran the search: the native integrations
// (Google, Anthropic, OpenAI, xAI, DeepSeek, Moonshot AI, Qwen) plus the two
// BYOK vendors (Brave, Exa).
// Populated by the send path (server/utils/ai/message-usage.ts) so the
// context-menu cost row can say "Web search (Brave)" instead of a bare
// "Web search".
export type SearchProvider
  = | 'google'
    | 'anthropic'
    | 'openai'
    | 'xai'
    | 'deepseek'
    | 'moonshotai'
    | 'qwen'
    | 'brave'
    | 'exa'

export type MessageUsage = {
  model: string
  provider: string
  inputTokens: number
  outputTokens: number
  reasoningTokens?: number
  cachedInputTokens?: number
  // Reported by the provider, or estimated for Gemini 4, whose API bills
  // cache writes without a count of them. An estimate sets costEstimated.
  cacheWriteTokens?: number
  totalTokens: number
  inputCost?: number
  outputCost?: number
  // Set when the cost is not measured from reported tokens alone: a flat
  // per-task research estimate (addResearchCostEstimateToUsage), estimated
  // cache writes (buildMessageUsage), both in
  // server/utils/ai/message-usage.ts, or a gateway price estimate.
  costEstimated?: boolean
  // A blended total cost in USD, upstream-reported rather than derived from
  // the static per-model cost map. Written only by restored gateway sends —
  // OpenRouter's providerMetadata.openrouter.usage.cost, Vercel's async
  // getGenerationInfo() total, or a catalog-pricing estimate for Cloudflare,
  // which reports no cost at all. getPerMessageCost() prefers this over the
  // inputCost/outputCost split whenever it is set, since a gateway never
  // reports the split itself and inventing a decomposition would fabricate
  // numbers.
  totalCost?: number
  // Google Search grounding, Anthropic's web_search server tool, OpenAI's
  // web_search Responses tool, and the BYOK Brave/Exa search tools are all
  // billed separately from tokens and deliberately kept out of outputCost:
  // the provider bill is higher than the token cost alone and must stay
  // visible as its own line. searchCost is always an approximation (the
  // app cannot know a BYOK user's real billing tier), so the UI always
  // renders it with "~". searchCost is never set when the search fee is
  // already inside a gateway's blended totalCost (OpenRouter's `web`
  // plugin, Vercel's `perplexitySearch()`) — that would double-count the
  // same charge.
  searchUnits?: number
  searchBillingUnit?: SearchBillingUnit
  searchCost?: number
  searchProvider?: SearchProvider
  knowledgeTokens?: number
  knowledgeMode?: KnowledgeDecisionMode
  autoWebSearch?: AutoWebSearchOutcome
  // The highest TypeSafe AI score of the Auto decision, when Jev was asked.
  autoWebSearchScore?: number
  // The search tool an Auto web search send offered, whether or not it ran:
  // the user's Brave or Exa key, or the model's own `native` search.
  autoWebSearchProvider?: 'brave' | 'exa' | 'native'
  firstStepInputTokens?: number
  lastStepOutputTokens?: number
}

export type ChatMessageMetadata = {
  usage?: MessageUsage
  createdAt?: string | number | Date
  voiceInput?: MessageVoiceInput[]
  readAloud?: MessageReadAloud
}
