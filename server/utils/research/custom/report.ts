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
  buildReportInstructions,
  buildReportPrompt,
} from '~~/server/utils/research/custom/prompts'

const REPORT_OUTPUT_TOKENS = 24_000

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

export async function writeResearchReport(input: {
  model: ResearchModel
  tracker: ResearchTracker
  signal: AbortSignal
  brief: string
  plan: ResearchPlan
  notes: readonly ResearchNotes[]
  preset: ResearchPreset
  now: number
}): Promise<ResearchReport> {
  const { brief, model, notes, plan, tracker } = input
  const merged = mergeResearchNotes(notes)
  const written = await generateResearchText({
    model,
    tracker,
    signal: input.signal,
    instructions: buildReportInstructions(input.preset, input.now),
    prompt: buildReportPrompt({
      brief,
      title: plan.title,
      merged,
      missingParts: getMissingParts(plan, notes),
    }),
    maxOutputTokens: REPORT_OUTPUT_TOKENS,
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

  return {
    ...finishResearchReport(written.text, merged.sources),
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
  }
}
