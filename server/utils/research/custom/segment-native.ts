import { createError } from 'evlog'
import { estimateMemoryTokens } from '#shared/utils/memory-tokens'
import type { ResearchNotes } from '~~/server/utils/research/custom/types.d'
import type {
  ResearchSegmentInput,
} from '~~/server/utils/research/custom/segment'
import {
  getAffordableNativeOutputTokens,
  getAffordableNativeSearches,
} from '~~/server/utils/research/custom/estimate'
import { generateResearchText } from '~~/server/utils/research/custom/generate'
import {
  RESEARCH_RATE_LIMIT_WAIT_MS,
} from '~~/server/utils/research/custom/rate-limit'
import { fitReasoningRoom } from '~~/server/utils/research/custom/reasoning'
import type { ResearchModel } from '~~/server/utils/research/custom/model'
import {
  NATIVE_RESEARCH_MAX_SEARCHES,
  type ResearchNativeSearch,
} from '~~/server/utils/research/custom/native-search'
import {
  buildNativeSegmentInstructions,
  buildSegmentPrompt,
  NATIVE_SEARCH_REMINDER,
} from '~~/server/utils/research/custom/prompts'

const ATTEMPTS = 2

const SEARCH_DISABLED = /web search[\w ]{0,20} not enabled/i

/** The searches and the notes are one answer here. */
const ANSWER_OUTPUT_TOKENS = 12_000

/** An administrator of the Anthropic account can turn its web search off. */
function toSearchError(
  error: unknown,
  { providerId }: ResearchNativeSearch,
): unknown {
  if (
    providerId !== 'anthropic'
    || !(error instanceof Error)
    || !SEARCH_DISABLED.test(error.message)
  ) {
    return error
  }

  return createError({
    message: 'Web search is turned off in your Anthropic account.',
    status: 400,
    why: 'The model searches the web itself, and your account does not allow'
      + ' it.',
    fix: 'Turn on web search in the settings of the Claude Console, or add an'
      + ' Exa or Brave Search key.',
    cause: error,
  })
}

function createNoMoneyError(): Error {
  return createError({
    message: 'The cost limit left no money for this part.',
    status: 402,
    why: 'One more search and its notes could cost more than what is left.',
    fix: 'Set a higher cost limit, then start again.',
  })
}

/** Adds the search options without losing the ones that the model has. */
function withSearchOptions(
  model: ResearchModel,
  options: ResearchModel['providerOptions'],
): ResearchModel {
  const providerOptions = { ...model.providerOptions }

  for (const [name, values] of Object.entries(options)) {
    providerOptions[name] = { ...providerOptions[name], ...values }
  }

  return { ...model, providerOptions }
}

/**
 * Researches one part with the web search of the model's own provider. The
 * whole part is one request, so Besidka cannot stop it between two searches:
 * the limit of searches goes out with the request, smaller when the share of
 * the cost cap is small. A repeated answer gets only the searches that the
 * first one left. An answer without a search or without a citation is
 * what the model remembers, not research, so it never becomes notes.
 */
export async function researchSegmentNatively(
  input: Omit<ResearchSegmentInput, 'client'>,
  search: ResearchNativeSearch,
): Promise<ResearchNotes> {
  const { allowance, brief, costShareUsd, part, signal, tracker } = input
  const model = search.model ?? input.model
  const prompt = buildSegmentPrompt(input)
  let hasSearched = false
  let lastError: unknown

  tracker.addTrace({ kind: 'thought', text: part.title })

  for (let attempt = 1; attempt <= ATTEMPTS; attempt += 1) {
    const searchesLeft = allowance.searchCalls
      - tracker.getProgress().usage.searchCalls

    if (attempt > 1 && searchesLeft <= 0) {
      break
    }

    const money = {
      shareUsd: costShareUsd === null
        ? null
        : costShareUsd - tracker.getKnownCostUsd(),
      price: search.price,
      pricePerMillion: search.pricePerMillion,
      briefTokens: estimateMemoryTokens(brief, search.tokenFamily),
    }
    const maxSearches = getAffordableNativeSearches({
      ...money,
      limit: Math.min(searchesLeft, NATIVE_RESEARCH_MAX_SEARCHES),
      reasoning: model.reasoningLevel,
    })

    if (maxSearches === 0) {
      lastError = attempt === 1 ? createNoMoneyError() : undefined

      break
    }

    const recorder = search.createRecorder({
      tracker,
      price: search.price,
      sourceLimit: allowance.sources,
    })
    const request = search.createRequest(maxSearches)
    const answer = await generateResearchText({
      maxRateLimitWaitMs: RESEARCH_RATE_LIMIT_WAIT_MS,
      model: withSearchOptions(model, request.providerOptions),
      tracker,
      signal,
      instructions: buildNativeSegmentInstructions({
        searchCalls: maxSearches,
        citesWithLinks: search.citesWithLinks,
        language: input.plan.language,
        now: input.now,
      }),
      prompt: attempt === 1 ? prompt : `${prompt}\n\n${NATIVE_SEARCH_REMINDER}`,
      maxOutputTokens: fitReasoningRoom({
        answerTokens: ANSWER_OUTPUT_TOKENS,
        reasoningLevel: model.reasoningLevel,
        affordableTokens: getAffordableNativeOutputTokens({
          ...money,
          searches: maxSearches,
        }),
      }),
      tools: request.tools,
      onPart: recorder.onPart,
    })
    const notes = recorder.getNotes()

    if (notes) {
      return { title: part.title, ...notes }
    }

    signal.throwIfAborted()

    hasSearched ||= recorder.hasSearched()
    lastError = answer.error

    if (lastError) {
      break
    }
  }

  throw toSearchError(lastError, search) ?? createError({
    message: hasSearched
      ? 'The model gave no sources for this part.'
      : 'The model did not search the web for this part.',
    status: 502,
    why: 'Without sources the answer could come from its memory.',
    fix: 'Add an Exa or Brave Search key or pick another model, then start'
      + ' again.',
  })
}
