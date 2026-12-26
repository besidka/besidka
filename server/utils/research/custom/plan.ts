import type {
  ResearchPlan,
  ResearchPlanPart,
} from '~~/server/utils/research/custom/types.d'
import type { ResearchModel } from '~~/server/utils/research/custom/model'
import type { ResearchTracker } from '~~/server/utils/research/custom/tracker'
import { z } from 'zod'
import { generateResearchText } from '~~/server/utils/research/custom/generate'
import { addReasoningRoom } from '~~/server/utils/research/custom/reasoning'
import {
  buildPlanInstructions,
  buildRequestPrompt,
} from '~~/server/utils/research/custom/prompts'
import {
  describeResearchSubject,
  parseResearchJson,
} from '~~/server/utils/research/subject'

const PLAN_OUTPUT_TOKENS = 8000
const SUBJECT_OUTPUT_TOKENS = 1000
const PLAN_ATTEMPTS = 2
const MAX_QUESTIONS = 4
const TITLE_CHARACTERS = 200
const QUESTION_CHARACTERS = 400

/** The name goes into later prompts, so it can hold nothing but a name. */
const LANGUAGE_PATTERN = /^\p{L}[\p{L}\p{M} ()-]{1,39}$/u

const RUSSIAN_NAME_PATTERN = /^(russian|русский|російська)/iu
const UKRAINIAN_LETTERS = /[іїєґ]/iu
const RUSSIAN_LETTERS = /[ыэъё]/iu

const planSchema = z.object({
  language: z.string().trim().regex(LANGUAGE_PATTERN).optional()
    .catch(undefined),
  title: z.string().trim().default(''),
  parts: z.array(z.object({
    title: z.string().trim().min(1),
    questions: z.array(z.string().trim().min(1)).default([]),
  })).min(1),
})

/**
 * A small model sometimes calls two words of Ukrainian Russian and still
 * writes the plan in Ukrainian. The title shows which one it is.
 */
function resolvePlanLanguage(
  language: string | undefined,
  title: string,
): string | undefined {
  const isUkrainianTitle = UKRAINIAN_LETTERS.test(title)
    && !RUSSIAN_LETTERS.test(title)

  return language && RUSSIAN_NAME_PATTERN.test(language) && isUkrainianTitle
    ? 'Ukrainian'
    : language
}

export function parseResearchPlan(
  text: string,
  maxParts: number,
): ResearchPlan | null {
  const parsed = planSchema.safeParse(parseResearchJson(text))

  if (!parsed.success) {
    return null
  }

  return {
    language: resolvePlanLanguage(parsed.data.language, parsed.data.title),
    title: parsed.data.title.slice(0, TITLE_CHARACTERS),
    parts: parsed.data.parts.slice(0, maxParts).map((part) => {
      const questions = part.questions.length > 0
        ? part.questions
        : [part.title]

      return {
        title: part.title.slice(0, TITLE_CHARACTERS),
        questions: questions.slice(0, MAX_QUESTIONS).map((question) => {
          return question.slice(0, QUESTION_CHARACTERS)
        }),
      }
    }),
  }
}

/** Four angles that fit any topic, for a model that cannot write a plan. */
export function createFallbackResearchPlan(
  brief: string,
  maxParts: number,
): ResearchPlan {
  const topic = brief.replace(/\s+/g, ' ').trim().slice(0, 300)
  const parts: ResearchPlanPart[] = [
    'Background and key facts',
    'Current state and recent changes',
    'Data, evidence and comparison of options',
    'Criticism, risks and open questions',
  ].map((title) => {
    return { title, questions: [`${topic} (${title.toLowerCase()})`] }
  })

  return { title: topic.slice(0, 100), parts: parts.slice(0, maxParts) }
}

interface PlanResearchInput {
  model: ResearchModel
  tracker: ResearchTracker
  signal: AbortSignal
  brief: string
  /** The end of the chat before the request, empty when there is none. */
  chatContext?: string
  maxParts: number
  now: number
}

async function requestText(
  input: PlanResearchInput,
  request: { instructions: string, prompt: string, outputTokens: number },
): Promise<{ text: string, error: unknown }> {
  const { model, signal, tracker } = input

  return await generateResearchText({
    model,
    tracker,
    signal,
    instructions: request.instructions,
    prompt: request.prompt,
    maxOutputTokens: addReasoningRoom(
      request.outputTokens,
      model.reasoningLevel,
    ),
  })
}

/** `null` when the model twice writes no plan that can be read. */
async function requestPlan(
  input: PlanResearchInput,
  subject: string | undefined,
): Promise<ResearchPlan | null> {
  const { brief, maxParts, now } = input

  for (let attempt = 1; attempt <= PLAN_ATTEMPTS; attempt += 1) {
    const { error, text } = await requestText(input, {
      instructions: buildPlanInstructions(maxParts, now, subject),
      prompt: buildRequestPrompt(brief, subject),
      outputTokens: PLAN_OUTPUT_TOKENS,
    })
    const plan = parseResearchPlan(text, maxParts)

    if (plan) {
      return plan
    }

    if (error) {
      throw error
    }
  }

  return null
}

/** Splits the brief into parts. Throws only when the model cannot answer. */
export async function planResearch(
  input: PlanResearchInput,
): Promise<ResearchPlan> {
  const { brief, chatContext, maxParts } = input
  const subject = await describeResearchSubject({
    request: brief,
    chatContext,
    generate: async (request) => {
      const { error, text } = await requestText(input, {
        ...request,
        outputTokens: SUBJECT_OUTPUT_TOKENS,
      })

      if (error && !text) {
        throw error
      }

      return text
    },
  })
  const plan = await requestPlan(input, subject)
    ?? createFallbackResearchPlan(subject ?? brief, maxParts)

  return subject ? { ...plan, subject } : plan
}
