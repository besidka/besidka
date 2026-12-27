import { eq } from 'drizzle-orm'
import type { Tools } from '#shared/types/chats.d'
import type {
  AutoWebSearchOutcome,
  WebSearchMode,
} from '#shared/utils/auto-web-search'
import {
  canObserveWebSearch,
  didMessageSearchTheWeb,
} from '#shared/utils/auto-web-search'
import {
  JEV_AUTO_WEB_SEARCH,
  JEV_AUTO_WEB_SEARCH_FACTUAL,
  JEV_AUTO_WEB_SEARCH_PRACTICAL,
  JEV_AUTO_WEB_SEARCH_SPECIFIC_WORK,
  JEV_EXPLICIT_SEARCH_PHRASES,
  JEV_GAME_GUIDE_PHRASES,
  JEV_RECENCY_PHRASES,
  JEV_SOURCES_PHRASES,
  JEV_URL_OR_DOMAIN_PATTERN,
  matchesJevPhrases,
} from '#shared/utils/jev-policy'
import { isWebSearchTool } from '#shared/utils/message-metadata'
import * as schema from '~~/server/db/schema'
import { createJevDecisionModel } from '~~/server/utils/jev/client'
import type { JevDecideResult, JevQuestions } from '~~/server/utils/jev/client'
import { recordJevRoleLog } from '~~/server/utils/jev/logging'
import type { JevLogger } from '~~/server/utils/jev/logging'
import { resolveJevRoleApiKey } from '~~/server/utils/jev/roles'
import {
  buildSendPathJevState,
  decideSendPathJev,
} from '~~/server/utils/jev/send-path'
import type {
  SendPathJevExtra,
  SendPathTurn,
} from '~~/server/utils/jev/send-path'
import type { KeyScope } from '~~/server/utils/keys/resolver'

type DbClient = ReturnType<typeof useDb>

const AUTO_WEB_SEARCH_ROLE = 'autoWebSearch'
const QUESTION_COUNT = 4

const AUTO_WEB_SEARCH_POLICIES = [
  JEV_AUTO_WEB_SEARCH,
  JEV_AUTO_WEB_SEARCH_SPECIFIC_WORK,
  JEV_AUTO_WEB_SEARCH_PRACTICAL,
  JEV_AUTO_WEB_SEARCH_FACTUAL,
] as const

export interface AutoWebSearchResolution {
  tools: Tools
  outcome: AutoWebSearchOutcome | null
  forceSearch: boolean
  score?: number
  jevResult?: JevDecideResult
}

export interface AutoWebSearchAnswer {
  outcome: Exclude<AutoWebSearchOutcome, 'forced'>
  score: number | null
  scores: number[]
  confident: boolean
}

export interface ResolveAutoWebSearchInput {
  db: DbClient
  scope: KeyScope
  mode: WebSearchMode
  chosenTools: Tools
  defaultTools: Tools
  persistedTools: Tools | null
  messageText: string
  recentTurns: readonly SendPathTurn[]
  extraJev?: SendPathJevExtra
  logger?: JevLogger
}

export function hasWebSearchTool(tools: Tools): boolean {
  return tools.some(isWebSearchTool)
}

export function withoutWebSearchTools(tools: Tools): Tools {
  return tools.filter((tool) => {
    return !isWebSearchTool(tool)
  })
}

/**
 * A URL or domain, a recency phrase, an explicit request to search the web,
 * a phrase that marks game help, or a request for sources makes a search
 * certain: such a message is searched without asking Jev.
 */
export function shouldForceAutoWebSearch(messageText: string): boolean {
  return JEV_URL_OR_DOMAIN_PATTERN.test(messageText)
    || matchesJevPhrases(messageText, JEV_RECENCY_PHRASES)
    || matchesJevPhrases(messageText, JEV_EXPLICIT_SEARCH_PHRASES)
    || matchesJevPhrases(messageText, JEV_GAME_GUIDE_PHRASES)
    || matchesJevPhrases(messageText, JEV_SOURCES_PHRASES)
}

export function autoWebSearchJevQuestions(): JevQuestions {
  return Object.fromEntries(
    AUTO_WEB_SEARCH_POLICIES.map((policy) => {
      return [policy.questionId, policy.question]
    }),
  )
}

/**
 * Reads the Auto web search answer from a send-path Jev result, which may
 * carry other roles' answers too. A failed call or a missing answer is a
 * `fallback`, which searches.
 */
export function readAutoWebSearchAnswer(
  result: JevDecideResult,
): AutoWebSearchAnswer {
  if (!result.ok) {
    return { outcome: 'fallback', score: null, scores: [], confident: false }
  }

  const scores: number[] = []
  let needsSearch = false

  for (const policy of AUTO_WEB_SEARCH_POLICIES) {
    const score = result.probabilities[policy.questionId]

    if (typeof score !== 'number') {
      return {
        outcome: 'fallback',
        score: null,
        scores: [],
        confident: false,
      }
    }

    scores.push(score)
    needsSearch = needsSearch || score >= policy.searchAtOrAbove
  }

  const score = Math.max(...scores)

  return {
    outcome: needsSearch ? 'searched' : 'skipped',
    score,
    scores,
    confident: needsSearch
      && score >= JEV_AUTO_WEB_SEARCH.forceAtOrAbove,
  }
}

export function applyAutoWebSearchOutcome(
  tools: Tools,
  outcome: AutoWebSearchOutcome,
): Tools {
  return outcome === 'skipped' ? withoutWebSearchTools(tools) : tools
}

function reusedOutcome(persistedTools: Tools): AutoWebSearchOutcome {
  return hasWebSearchTool(persistedTools) ? 'searched' : 'skipped'
}

/**
 * An Auto web search decision that may still be waiting on its Jev call.
 * `baseTools` are known at once: they are the final tools, or the final
 * tools without the web-search tools while the Jev call is in flight, since
 * Jev only ever removes web-search tools. The send prepares everything that
 * does not depend on web search from `baseTools` while `resolution` settles.
 * `resolution` never rejects.
 */
export interface AutoWebSearchRun {
  baseTools: Tools
  resolution: Promise<AutoWebSearchResolution>
}

function settledRun(resolution: AutoWebSearchResolution): AutoWebSearchRun {
  return {
    baseTools: resolution.tools,
    resolution: Promise.resolve(resolution),
  }
}

/**
 * Resolves the web-search tools for one user message in the Auto mode.
 *
 * Auto applies only when the client asks for it and the user has a
 * TypeSafe AI key with the `autoWebSearch` role on; otherwise
 * `defaultTools` come back unchanged, as without the key. A message already
 * persisted under the same id (a retry, or a new chat's first message its
 * first POST already resolved) reuses its persisted tools, so the decision
 * is made once per message id; this holds even when the client sent no
 * tools while its model capability was still loading. The PUT that creates
 * a chat never asks Jev: the first POST passes the PUT's tools as both the
 * chosen and the default tools, with `persistedTools: null` until decided.
 * A new message needs a chosen web-search provider. Otherwise a URL, a
 * domain or a recency phrase forces a search, then one Jev call decides,
 * and any Jev failure searches. Only a `skipped` outcome removes the
 * web-search tools. `forceSearch` is set for a forced message and for a
 * search Jev is confident about (any score at or above
 * `JEV_AUTO_WEB_SEARCH.forceAtOrAbove`): the send then makes the model's
 * first step call the search tool where it can (BES-549); a fallback or a
 * reused decision is never forced. `extraJev` rides in that one call (the
 * skill selector's questions), and the raw result comes back as `jevResult`
 * only when the call was made, so the other role reads its answers without
 * a second call.
 */
export async function resolveAutoWebSearch(
  input: ResolveAutoWebSearchInput,
): Promise<AutoWebSearchResolution> {
  const run = await startAutoWebSearch(input)

  return await run.resolution
}

/**
 * Does the quick part of `resolveAutoWebSearch` (the key read, a reused or
 * forced decision) and starts the Jev call without waiting for it, so the
 * send can read the database, convert files and prepare tools while the
 * call runs (BES-553). Await `resolution` before the final tools are needed.
 */
export async function startAutoWebSearch(
  input: ResolveAutoWebSearchInput,
): Promise<AutoWebSearchRun> {
  const unchanged: AutoWebSearchResolution = {
    tools: input.defaultTools,
    outcome: null,
    forceSearch: false,
  }

  if (input.mode !== 'auto') {
    return settledRun(unchanged)
  }

  if (!input.persistedTools && !hasWebSearchTool(input.chosenTools)) {
    return settledRun(unchanged)
  }

  const apiKey = await resolveJevRoleApiKey({
    db: input.db,
    scope: input.scope,
    role: AUTO_WEB_SEARCH_ROLE,
    logger: input.logger,
  })

  if (!apiKey) {
    return settledRun(unchanged)
  }

  if (input.persistedTools) {
    const outcome = reusedOutcome(input.persistedTools)

    recordJevRoleLog(AUTO_WEB_SEARCH_ROLE, {
      status: 'ok',
      counts: { reused: 1, [outcome]: 1 },
    }, input.logger)

    return settledRun({
      tools: input.persistedTools,
      outcome,
      forceSearch: false,
    })
  }

  if (!hasWebSearchTool(input.defaultTools)) {
    return settledRun(unchanged)
  }

  if (shouldForceAutoWebSearch(input.messageText)) {
    recordJevRoleLog(AUTO_WEB_SEARCH_ROLE, {
      status: 'ok',
      counts: { forced: 1 },
    }, input.logger)

    return settledRun({
      tools: input.defaultTools,
      outcome: 'forced',
      forceSearch: true,
    })
  }

  const model = createJevDecisionModel(apiKey, input.scope)

  if (!model) {
    return settledRun(unchanged)
  }

  return {
    baseTools: withoutWebSearchTools(input.defaultTools),
    resolution: decideAutoWebSearch(model, input),
  }
}

async function decideAutoWebSearch(
  model: NonNullable<ReturnType<typeof createJevDecisionModel>>,
  input: ResolveAutoWebSearchInput,
): Promise<AutoWebSearchResolution> {
  const result = await decideSendPathJev({
    model,
    state: buildSendPathJevState({
      messageText: input.messageText,
      recentTurns: input.recentTurns.slice(-JEV_AUTO_WEB_SEARCH.recentTurns),
    }),
    questions: autoWebSearchJevQuestions(),
    extra: input.extraJev,
  })
  const answer = readAutoWebSearchAnswer(result)

  recordJevRoleLog(AUTO_WEB_SEARCH_ROLE, {
    status: result.status,
    calls: 1,
    questions: QUESTION_COUNT,
    inputTokens: result.ok ? result.inputTokens ?? undefined : undefined,
    latencyMs: result.latencyMs,
    counts: {
      [answer.outcome]: 1,
      ...(answer.confident ? { forcedSearch: 1 } : {}),
    },
    scores: answer.scores.length === 0 ? undefined : answer.scores,
  }, input.logger)

  return {
    tools: applyAutoWebSearchOutcome(input.defaultTools, answer.outcome),
    outcome: answer.outcome,
    forceSearch: answer.confident,
    ...(answer.score === null ? {} : { score: answer.score }),
    jevResult: result,
  }
}

export interface AutoWebSearchResultLog {
  outcome: AutoWebSearchOutcome
  searched: 'true' | 'false' | 'unknown'
  provider?: string
  model?: string
  searchProvider?: string
}

/**
 * What an Auto send ended with, for the `autoWebSearchResult` log field:
 * the outcome, whether a search really ran (`unknown` where the provider
 * hides it), and the provider, model and search provider. Never the message
 * text. Read with `autoWebSearchJev` on the same event for the scores.
 */
export function buildAutoWebSearchResultLog(input: {
  outcome: AutoWebSearchOutcome
  parts: unknown
  searchUnits: unknown
  provider?: string
  model?: string
  searchProvider?: string
}): AutoWebSearchResultLog {
  const searched = didMessageSearchTheWeb(input.parts, input.searchUnits)
    ? 'true'
    : canObserveWebSearch(input.provider) ? 'false' : 'unknown'

  return {
    outcome: input.outcome,
    searched,
    provider: input.provider,
    model: input.model,
    searchProvider: input.searchProvider,
  }
}

export interface FirstMessageAutoWebSearchKey {
  chatId: string
  messageId: string
}

interface AutoWebSearchDecisionStore {
  get: (key: string) => Promise<string | null>
  put: (
    key: string,
    value: string,
    options?: { expirationTtl?: number },
  ) => Promise<unknown>
}

const FIRST_MESSAGE_DECISION_KEY_PREFIX = 'auto-web-search-first-message'
const FIRST_MESSAGE_DECISION_TTL_SECONDS = 24 * 60 * 60

function toDecisionStoreKey(key: FirstMessageAutoWebSearchKey): string {
  return `${FIRST_MESSAGE_DECISION_KEY_PREFIX}:${key.chatId}:${key.messageId}`
}

function hasSameTools(left: Tools, right: Tools): boolean {
  return left.length === right.length
    && left.every((tool, index) => tool === right[index])
}

/**
 * The tools the Auto mode may pick from for one send: the default tools,
 * plus the persisted tools a retry would reuse. The send path validates
 * this superset (gateway allowance, model support, search keys, transfer
 * consent) before Jev is asked, since Auto only ever removes web-search
 * tools or reuses persisted ones.
 */
export function collectAutoWebSearchCandidateTools(input: {
  mode: WebSearchMode
  defaultTools: Tools
  persistedTools: Tools | null
}): Tools {
  if (input.mode !== 'auto' || !input.persistedTools) {
    return input.defaultTools
  }

  return [...new Set([...input.defaultTools, ...input.persistedTools])]
}

/**
 * Whether a chat POST already decided Auto for a new chat's first message,
 * so a retry of that message reuses the decision. A KV failure reads as
 * undecided, which only costs one more Jev call.
 */
export async function hasFirstMessageAutoWebSearchDecision(
  store: AutoWebSearchDecisionStore,
  key: FirstMessageAutoWebSearchKey,
): Promise<boolean> {
  try {
    return await store.get(toDecisionStoreKey(key)) !== null
  } catch {
    return false
  }
}

/**
 * Stores the Auto decision for a new chat's first message: the resolved
 * tools go onto the persisted user row, as for any other message, then a
 * KV marker (`auto-web-search-first-message:<chat>:<message>`, one day)
 * says the row is decided. Nothing is written when Auto did not apply, and
 * a failed KV write only means a retry asks Jev again.
 */
export async function recordFirstMessageAutoWebSearchDecision(input: {
  db: DbClient
  kv: AutoWebSearchDecisionStore
  key: FirstMessageAutoWebSearchKey
  messageRowId: string
  persistedTools: Tools
  resolution: AutoWebSearchResolution
}): Promise<void> {
  if (!input.resolution.outcome) {
    return
  }

  if (!hasSameTools(input.persistedTools, input.resolution.tools)) {
    await input.db.update(schema.messages)
      .set({ tools: input.resolution.tools })
      .where(eq(schema.messages.id, input.messageRowId))
  }

  await writeDecisionMarker(input.kv, input.key, input.resolution.outcome)
}

async function writeDecisionMarker(
  store: AutoWebSearchDecisionStore,
  key: FirstMessageAutoWebSearchKey,
  outcome: AutoWebSearchOutcome,
): Promise<boolean> {
  try {
    await store.put(toDecisionStoreKey(key), outcome, {
      expirationTtl: FIRST_MESSAGE_DECISION_TTL_SECONDS,
    })

    return true
  } catch {
    return false
  }
}
