import type { ResearchPreset } from '#shared/types/research-custom.d'
import type {
  ResearchNotes,
  ResearchPlan,
  ResearchReport,
} from '~~/server/utils/research/custom/types.d'
import type { ResearchModel } from '~~/server/utils/research/custom/model'
import type { ResearchTracker } from '~~/server/utils/research/custom/tracker'
import { createError } from 'evlog'
import {
  finishResearchReport,
  mergeResearchNotes,
} from '~~/server/utils/research/custom/citations'
import { generateResearchText } from '~~/server/utils/research/custom/generate'
import {
  RESEARCH_RATE_LIMIT_WAIT_MS,
} from '~~/server/utils/research/custom/rate-limit'
import { addReasoningRoom } from '~~/server/utils/research/custom/reasoning'
import {
  buildReportInstructions,
  buildReportPrompt,
} from '~~/server/utils/research/custom/prompts'

const REPORT_OUTPUT_TOKENS = 24_000

/** Less than this is no report, so the notes are delivered instead. */
const MIN_REPORT_OUTPUT_TOKENS = 2000

/** A cut report shorter than this is worth less than a second attempt. */
const MIN_PARTIAL_CHARACTERS = 2000

function getMissingParts(
  plan: ResearchPlan,
  notes: readonly ResearchNotes[],
): string[] {
  const done = new Set(notes.map(note => note.title))

  return plan.parts
    .map(part => part.title)
    .filter(title => !done.has(title))
}

/**
 * One attempt at the report. Without a single source nobody can check it, so
 * it counts as failed, like one that broke off early. The second attempt or
 * the notes with their links take its place.
 */
export async function writeResearchReport(input: {
  model: ResearchModel
  tracker: ResearchTracker
  signal: AbortSignal
  brief: string
  plan: ResearchPlan
  notes: readonly ResearchNotes[]
  preset: ResearchPreset
  /** What the cost cap pays for with a prompt of this length. */
  getAffordableTokens: (prompt: string) => number
  now: number
}): Promise<ResearchReport> {
  const { brief, model, notes, plan, tracker } = input
  const merged = mergeResearchNotes(notes)
  const instructions = buildReportInstructions(
    input.preset,
    plan.language,
    input.now,
  )
  const prompt = buildReportPrompt({
    brief,
    title: plan.title,
    merged,
    missingParts: getMissingParts(plan, notes),
    language: plan.language,
  })
  const affordableTokens = input.getAffordableTokens(
    `${instructions}\n${prompt}`,
  )

  const { reasoningLevel } = model

  if (
    affordableTokens
    < addReasoningRoom(MIN_REPORT_OUTPUT_TOKENS, reasoningLevel)
  ) {
    throw createError({
      message: 'The cost limit leaves no room for the report.',
      status: 402,
      why: 'The research has used up the limit that you set.',
      fix: 'Set a higher limit, then start again.',
    })
  }

  const written = await generateResearchText({
    maxRateLimitWaitMs: RESEARCH_RATE_LIMIT_WAIT_MS,
    model,
    tracker,
    signal: input.signal,
    instructions,
    prompt,
    maxOutputTokens: Math.min(
      addReasoningRoom(REPORT_OUTPUT_TOKENS, reasoningLevel),
      affordableTokens,
    ),
  })
  const isComplete = !written.error && written.finishReason === 'stop'

  if (
    !written.text
    || (!isComplete && written.text.length < MIN_PARTIAL_CHARACTERS)
  ) {
    throw written.error ?? createError({
      message: 'The model did not finish the report.',
      status: 502,
      why: `The model stopped with "${written.finishReason ?? 'unknown'}".`,
      fix: 'Pick another model, then start again.',
    })
  }

  const finished = finishResearchReport(written.text, merged.sources)

  if (finished.sources.length === 0 && merged.sources.length > 0) {
    throw createError({
      message: 'The model wrote a report without sources.',
      status: 502,
      why: 'The notes name their sources, but the report cites none of them.',
      fix: 'Pick another model, then start again.',
    })
  }

  return {
    ...finished,
    isTruncated: !isComplete,
    isNotesOnly: false,
  }
}

/**
 * The report of last resort. The user paid for the research, so when the
 * model cannot write the report twice, the notes with their links are still
 * delivered.
 */
export function createNotesOnlyReport(
  plan: ResearchPlan | null,
  notes: readonly ResearchNotes[],
  stopNotice?: string,
): ResearchReport {
  const merged = mergeResearchNotes(notes)
  const heading = plan?.title ? `# ${plan.title}\n\n` : ''
  const body = merged.parts.map((part) => {
    return `## ${part.title}\n\n${part.notes}`
  }).join('\n\n')

  return {
    ...finishResearchReport(`${heading}${body}`, merged.sources),
    isTruncated: false,
    isNotesOnly: true,
    ...(stopNotice ? { stopNotice } : {}),
  }
}
