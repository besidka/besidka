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
  asksForRussian,
  hasOnlyUkrainianLetters,
  isRussianText,
  isUkrainianRequest,
} from '~~/server/utils/research/custom/ukrainian'
import {
  describeResearchSubject,
  LANGUAGE_PATTERN,
  parseResearchJson,
} from '~~/server/utils/research/subject'

const PLAN_OUTPUT_TOKENS = 8000
const SUBJECT_OUTPUT_TOKENS = 1000
const PLAN_ATTEMPTS = 2
const MAX_QUESTIONS = 4
const TITLE_CHARACTERS = 200
const QUESTION_CHARACTERS = 400

const RUSSIAN_NAME_PATTERN = /^(russian|русский|російська)/iu
const UKRAINIAN_NAME_PATTERN = /^(ukrainian|украинский|українська)/iu

interface PlanAnswer {
  plan: ResearchPlan
  /** The model's copy of what the user says, without a quoted text. */
  ownWords: string
}

const planSchema = z.object({
  ownWords: z.string().default('').catch(''),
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
  const isMistake = language
    && RUSSIAN_NAME_PATTERN.test(language)
    && hasOnlyUkrainianLetters(title)

  return isMistake ? 'Ukrainian' : language
}

/**
 * A short Ukrainian question above a text in another language, such as "Чи це
 * правда?", sometimes gets a plan in Russian. A plan that names any other
 * language is what the user asked for.
 */
function isMistakenlyRussian(
  { ownWords, plan }: PlanAnswer,
  brief: string,
): boolean {
  const language = plan.language ?? 'Ukrainian'
  const isRussian = RUSSIAN_NAME_PATTERN.test(language)
    || (UKRAINIAN_NAME_PATTERN.test(language)
      && isRussianText(JSON.stringify([plan.title, plan.parts])))

  return isRussian && isUkrainianRequest(ownWords) && !asksForRussian(brief)
}

function parsePlanAnswer(text: string, maxParts: number): PlanAnswer | null {
  const parsed = planSchema.safeParse(parseResearchJson(text))

  if (!parsed.success) {
    return null
  }

  const plan: ResearchPlan = {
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

  return { plan, ownWords: parsed.data.ownWords }
}

export function parseResearchPlan(
  text: string,
  maxParts: number,
): ResearchPlan | null {
  return parsePlanAnswer(text, maxParts)?.plan ?? null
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
  language?: string,
): Promise<PlanAnswer | null> {
  const { brief, maxParts, now } = input

  for (let attempt = 1; attempt <= PLAN_ATTEMPTS; attempt += 1) {
    const { error, text } = await requestText(input, {
      instructions: buildPlanInstructions(maxParts, now, subject, language),
      prompt: buildRequestPrompt(brief, subject),
      outputTokens: PLAN_OUTPUT_TOKENS,
    })
    const answer = parsePlanAnswer(text, maxParts)

    if (answer) {
      return answer
    }

    if (error) {
      throw error
    }
  }

  return null
}

/** A plan in the wrong language is better than none when this fails. */
async function correctPlanLanguage(
  input: PlanResearchInput,
  subject: string | undefined,
  plan: ResearchPlan,
): Promise<ResearchPlan> {
  const language = 'Ukrainian'

  try {
    const corrected = await requestPlan(input, subject, language)

    return { ...(corrected?.plan ?? plan), language }
  } catch {
    return { ...plan, language }
  }
}

/** Splits the brief into parts. Throws only when the model cannot answer. */
export async function planResearch(
  input: PlanResearchInput,
): Promise<ResearchPlan> {
  const { brief, chatContext, maxParts } = input
  const described = await describeResearchSubject({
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
  const subject = described?.text
  const answer = await requestPlan(input, subject)
  let plan = answer?.plan
    ?? createFallbackResearchPlan(subject ?? brief, maxParts)

  if (answer && isMistakenlyRussian(answer, brief)) {
    plan = await correctPlanLanguage(input, subject, plan)
  }

  return subject ? { ...plan, subject } : plan
}
