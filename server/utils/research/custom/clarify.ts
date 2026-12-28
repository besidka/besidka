import { withGatewayPrice } from '~~/server/utils/organizations/model-price'
import { assertModelAllowed, loadKeyScopePolicy } from '~~/server/utils/organizations/policy'
import { getScopeSpaceId } from '~~/server/utils/keys/resolver'
import type { RequestEvent } from 'nuxt/server'
import { z } from 'zod'
import { createError } from 'evlog'
import type { GatewayId } from '#shared/types/gateways.d'
import type {
  ResearchClarificationQuestion,
  ResearchClarificationResponse,
} from '#shared/types/research.d'
import type { LoggerLike } from '~~/server/utils/files/logger'
import { normalizeChatError } from '~~/server/utils/chats/errors'
import { useChatProvider } from '~~/server/utils/chats/provider'
import { isDirectModelProvider } from '~~/server/utils/ai/resolve-cheapest-model'
import {
  loadSendableResearchChatContext,
} from '~~/server/utils/research/chat-context'
import { createEmptyResearchUsage } from '~~/server/utils/research/custom/budget'
import { generateResearchText } from '~~/server/utils/research/custom/generate'
import { resolveResearchModel } from '~~/server/utils/research/custom/model'
import {
  buildRequestPrompt,
  getForcedLanguageRule,
  OWN_WORDS_FIELD,
  OWN_WORDS_RULE,
  OWN_WORDS_STEP,
  SUBJECT_RULE,
} from '~~/server/utils/research/custom/prompts'
import {
  isResearchMockTopic,
  requireCustomResearch,
} from '~~/server/utils/research/custom/start'
import { describeResearchSubject } from '~~/server/utils/research/subject'
import type { ResearchTracker } from '~~/server/utils/research/custom/tracker'
import type {
  CustomResearchSelection,
} from '~~/server/utils/research/custom/types.d'
import {
  isCyrillicButNotUkrainian,
  isUkrainianRequest,
} from '~~/server/utils/research/custom/ukrainian'
import {
  MOCK_RESEARCH_CLARIFICATIONS,
} from '~~/server/utils/research/mock-clarifications'
import type { KeyScope } from '~~/server/utils/keys/resolver'
import { readModelKeyOwnerType } from '~~/server/utils/gateways/key-owner'

const CLARIFY_TIMEOUT_MS = 45_000
const CLARIFY_OUTPUT_TOKENS = 3000
const MAX_QUESTIONS = 3
const MAX_OPTIONS = 5
const QUESTION_CHARACTERS = 300
const OPTION_CHARACTERS = 80

const questionsSchema = z.object({
  ownWords: z.string().default('').catch(''),
  questions: z.array(z.object({
    question: z.string().trim().min(1),
    options: z.array(z.string().trim().min(1)).default([]),
  })),
})

function buildInstructions(
  subject: string | undefined,
  language?: string,
): string {
  const languageRule = language
    ? getForcedLanguageRule(language)
    : OWN_WORDS_RULE

  return [
    'A user wants a deep web research report. Write the clarifying questions '
    + 'whose answers would change the report the most, such as audience, time '
    + 'frame, region, depth or angle.',
    'Write between 1 and 3 short questions. Write none when the request is '
    + 'already precise.',
    'Give a question 3 to 5 short options when a small set of answers fits, '
    + 'else an empty list.',
    `${OWN_WORDS_STEP} Then write the questions and options in the language of `
    + '"ownWords", also when the user asks for a report in another one. '
    + languageRule,
    ...(subject ? [SUBJECT_RULE] : []),
    'Answer with JSON only, in this shape:',
    `{${OWN_WORDS_FIELD}"questions":[{"question":"First question?",`
    + '"options":["One","Two"]}]}',
  ].join('\n')
}

function parseAnswer(text: string): z.infer<typeof questionsSchema> | null {
  try {
    const value: unknown = JSON.parse(
      text.slice(text.indexOf('{'), text.lastIndexOf('}') + 1),
    )

    return questionsSchema.safeParse(value).data ?? null
  } catch {
    return null
  }
}

/** The model sometimes answers "Чи це правда?" with questions in Russian. */
function hasMistakenlyRussianQuestions(text: string): boolean {
  const answer = parseAnswer(text)

  return answer !== null
    && isUkrainianRequest(answer.ownWords)
    && isCyrillicButNotUkrainian(JSON.stringify(answer.questions))
}

/** No question at all is a valid answer, so a text without JSON is one too. */
export function parseResearchQuestions(
  text: string,
): ResearchClarificationQuestion[] {
  const questions = parseAnswer(text)?.questions ?? []

  return questions
    .slice(0, MAX_QUESTIONS)
    .map(({ question, options }, index): ResearchClarificationQuestion => {
      const id = `question-${index + 1}`
      const text = question.slice(0, QUESTION_CHARACTERS)

      if (options.length < 2) {
        return { id, question: text, kind: 'text' }
      }

      return {
        id,
        question: text,
        kind: 'choice',
        options: options.slice(0, MAX_OPTIONS).map((option) => {
          return option.slice(0, OPTION_CHARACTERS)
        }),
      }
    })
}

function createIdleTracker(): ResearchTracker {
  return {
    recordRequest: () => undefined,
    recordBrokenRequest: () => undefined,
    recordSearch: () => undefined,
    recordPageRead: () => undefined,
    setSources: () => undefined,
    addTrace: () => undefined,
    getKnownCostUsd: () => 0,
    getLastRequestCostUsd: () => 0,
    getProgress: () => {
      return { usage: createEmptyResearchUsage(), sources: 0, trace: [] }
    },
    save: async () => ({ isActive: true, stopRequested: false }),
  }
}

function toSelection(
  modelId: string,
  gatewayId: GatewayId | null,
): CustomResearchSelection {
  if (gatewayId) {
    return { providerId: null, gatewayId, modelId }
  }

  const { model, provider } = useChatProvider(modelId)

  return {
    providerId: isDirectModelProvider(provider.id) ? provider.id : null,
    gatewayId: null,
    modelId: model.id,
  }
}

/** One request to the picked model on the user's key, two in a chat. */
export async function clarifyCustomResearch(input: {
  event: RequestEvent
  logger: LoggerLike
  scope: KeyScope
  modelId: string
  gatewayId: GatewayId | null
  topic: string
  chatSlug: string | undefined
}): Promise<ResearchClarificationResponse> {
  const { chatSlug, event, gatewayId, logger, modelId, scope, topic } = input

  const { userId } = scope

  await requireCustomResearch(event, 'standard', getScopeSpaceId(scope))

  logger.set({ userId, operation: 'research-clarify' })

  if (isResearchMockTopic(topic)) {
    return MOCK_RESEARCH_CLARIFICATIONS
  }

  const selection = toSelection(modelId, gatewayId)

  const policy = await loadKeyScopePolicy(useDb(), scope)

  assertModelAllowed(
    policy,
    await withGatewayPrice(policy, selection, scope, logger),
  )

  const model = await resolveResearchModel(selection, scope, logger)
  const chatContext = await loadSendableResearchChatContext({
    db: useDb(),
    userId,
    chatSlug,
    topic,
  })
  const signal = AbortSignal.timeout(CLARIFY_TIMEOUT_MS)

  async function generate(
    request: { instructions: string, prompt: string },
  ): Promise<string> {
    const { error, text } = await generateResearchText({
      ...request,
      model,
      maxOutputTokens: CLARIFY_OUTPUT_TOKENS,
      tracker: createIdleTracker(),
      signal,
    })

    if (error) {
      throw createError({
        ...normalizeChatError({
          error,
          event,
          providerId: gatewayId ?? selection.providerId ?? undefined,
          keyOwner: await readModelKeyOwnerType(scope, selection),
          code: 'clarification-failed',
          message: 'Could not prepare research questions.',
        }),
      })
    }

    return text
  }

  const described = await describeResearchSubject({
    request: topic,
    chatContext,
    generate,
  })
  const subject = described?.text

  async function requestQuestions(language?: string): Promise<string> {
    return await generate({
      instructions: buildInstructions(subject, language),
      prompt: buildRequestPrompt(topic, subject),
    })
  }

  const text = await requestQuestions()
  const questions = parseResearchQuestions(
    hasMistakenlyRussianQuestions(text)
      ? await requestQuestions('Ukrainian').catch(() => text)
      : text,
  )

  logger.set({
    questionsCount: questions.length,
    ...(chatContext && !subject
      ? { attributes: { research: { isSubjectMissing: true } } }
      : {}),
  })

  return { questions }
}
