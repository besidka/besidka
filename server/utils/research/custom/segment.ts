import type { StopCondition, ToolSet } from 'ai'
import { stepCountIs } from 'ai'
import type { KnowledgeTokenFamily } from '#shared/types/project-knowledge.d'
import type { ResearchPricePerMillion } from '#shared/types/research-custom.d'
import { estimateMemoryTokens } from '#shared/utils/memory-tokens'
import type {
  ResearchNotes,
  ResearchPlan,
  ResearchPlanPart,
} from '~~/server/utils/research/custom/types.d'
import type {
  ResearchSegmentAllowance,
} from '~~/server/utils/research/custom/budget'
import type { ResearchModel } from '~~/server/utils/research/custom/model'
import type {
  ResearchSearchClient,
} from '~~/server/utils/research/custom/search-provider'
import type {
  ResearchNativeSearch,
} from '~~/server/utils/research/custom/native-search'
import type { ResearchTracker } from '~~/server/utils/research/custom/tracker'
import { createError } from 'evlog'
import {
  getAffordableOutputTokens,
} from '~~/server/utils/research/custom/budget'
import { generateResearchText } from '~~/server/utils/research/custom/generate'
import {
  RESEARCH_RATE_LIMIT_WAIT_MS,
} from '~~/server/utils/research/custom/rate-limit'
import { fitReasoningRoom } from '~~/server/utils/research/custom/reasoning'
import { createResearchLimiter } from '~~/server/utils/research/custom/limiter'
import {
  buildNotesPrompt,
  buildSegmentInstructions,
  buildSegmentPrompt,
} from '~~/server/utils/research/custom/prompts'
import {
  researchSegmentNatively,
} from '~~/server/utils/research/custom/segment-native'
import {
  createResearchSourceBook,
} from '~~/server/utils/research/custom/sources'
import {
  createResearchToolbox,
  type ResearchToolbox,
} from '~~/server/utils/research/custom/tools'

export const RESEARCH_SEGMENT_MAX_TOOL_STEPS = 8

const NOTES_OUTPUT_TOKENS = 8000
const DIGEST_CHARACTERS = 60_000

export interface ResearchSegmentInput {
  model: ResearchModel
  client: ResearchSearchClient | ResearchNativeSearch
  tracker: ResearchTracker
  signal: AbortSignal
  brief: string
  plan: ResearchPlan
  part: ResearchPlanPart
  priorNotes: readonly ResearchNotes[]
  allowance: ResearchSegmentAllowance
  /** `null` when the run has no cost cap. */
  costShareUsd: number | null
  pricePerMillion: ResearchPricePerMillion | null
  tokenFamily: KnowledgeTokenFamily
  /** How long the model may search before it has to write. */
  searchMs: number
  now: number
}

/**
 * Whether one more search round and the notes after it would go over the
 * share of the segment, if each costs what the latest request did.
 */
function isCostShareSpent(input: ResearchSegmentInput): boolean {
  if (input.costShareUsd === null) {
    return false
  }

  const { tracker } = input

  return tracker.getKnownCostUsd() + 2 * tracker.getLastRequestCostUsd()
    >= input.costShareUsd
}

/** The room for the reasoning shrinks with the money of the segment. */
function getNotesOutputTokens(
  input: ResearchSegmentInput,
  text: string,
): number {
  return fitReasoningRoom({
    answerTokens: NOTES_OUTPUT_TOKENS,
    reasoningLevel: input.model.reasoningLevel,
    affordableTokens: getAffordableOutputTokens({
      costCapUsd: input.costShareUsd,
      usage: input.tracker.getProgress().usage,
      pricePerMillion: input.pricePerMillion,
      inputTokens: estimateMemoryTokens(text, input.tokenFamily),
    }),
  })
}

function hasCitation(notes: string): boolean {
  return /\[\s*S\d+/i.test(notes)
}

/**
 * Some models answer from memory and never call a tool. Their part is then
 * searched with the questions of the plan.
 */
async function searchPlanQuestions(
  toolbox: ResearchToolbox,
  input: ResearchSegmentInput,
): Promise<void> {
  const questions = input.part.questions.slice(0, input.allowance.searchCalls)

  await Promise.allSettled(questions.map((question) => {
    return toolbox.search(question)
  }))
  await input.tracker.save()
}

/**
 * Researches one part: the model searches and reads in a loop, then writes
 * notes with the ids of its sources. The notes come from a second request
 * without tools when the loop ends without them, for any reason except a
 * canceled run, so searches that were paid for are never lost.
 */
export async function researchSegment(
  input: ResearchSegmentInput,
): Promise<ResearchNotes> {
  const { allowance, brief, client, model, part, signal, tracker } = input

  if (client.provider === 'native') {
    return await researchSegmentNatively(input, client)
  }

  const sources = createResearchSourceBook(allowance.sources)
  const searchSignal = AbortSignal.any([
    signal,
    AbortSignal.timeout(input.searchMs),
  ])
  const toolbox = createResearchToolbox({
    client,
    allowance,
    sources,
    tracker,
    limiter: createResearchLimiter(client.maxParallelRequests),
    signal,
  })
  const shouldStop: StopCondition<ToolSet> = () => {
    return Boolean(toolbox.getFatalError()) || isCostShareSpent(input)
  }
  const instructions = buildSegmentInstructions({
    canReadPages: client.readPage !== null && allowance.pageReads > 0,
    searchCalls: allowance.searchCalls,
    pageReads: allowance.pageReads,
    language: input.plan.language,
    now: input.now,
  })
  const prompt = buildSegmentPrompt(input)

  tracker.addTrace({ kind: 'thought', text: part.title })

  const loop = await generateResearchText({
    maxRateLimitWaitMs: RESEARCH_RATE_LIMIT_WAIT_MS,
    model,
    tracker,
    signal: searchSignal,
    instructions,
    prompt,
    maxOutputTokens: getNotesOutputTokens(input, `${instructions}\n${prompt}`),
    tools: toolbox.tools,
    stopWhen: [stepCountIs(RESEARCH_SEGMENT_MAX_TOOL_STEPS), shouldStop],
  })

  signal.throwIfAborted()

  if (sources.list().length === 0 && !toolbox.getFatalError()) {
    await searchPlanQuestions(toolbox, input)
  }

  if (sources.list().length === 0) {
    throw toolbox.getLastError() ?? loop.error ?? createError({
      message: 'The search found nothing for this part.',
      status: 502,
      why: 'No search of this part returned a page.',
      fix: 'Make the question more precise, then start again.',
    })
  }

  if (loop.finishReason === 'stop' && hasCitation(loop.text)) {
    return { title: part.title, notes: loop.text, sources: sources.list() }
  }

  const notesPrompt = buildNotesPrompt({
    brief,
    part,
    language: input.plan.language,
    digest: sources.toDigest(DIGEST_CHARACTERS),
  })
  const written = await generateResearchText({
    maxRateLimitWaitMs: RESEARCH_RATE_LIMIT_WAIT_MS,
    model,
    tracker,
    signal,
    instructions,
    prompt: notesPrompt,
    maxOutputTokens: getNotesOutputTokens(
      input,
      `${instructions}\n${notesPrompt}`,
    ),
  })

  if (!written.text) {
    throw written.error ?? createError({
      message: 'The model wrote no research notes.',
      status: 502,
      why: 'The answer of the model was empty.',
      fix: 'Pick another model, then start again.',
    })
  }

  return { title: part.title, notes: written.text, sources: sources.list() }
}
