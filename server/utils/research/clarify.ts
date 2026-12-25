import type { LanguageModel } from 'ai'
import type {
  ResearchAnswer,
  ResearchClarificationResponse,
} from '#shared/types/research.d'
import { Output, generateText } from 'ai'
import {
  getChatRules,
  OWN_WORDS_RULE,
  RESEARCH_LANGUAGE_RULE,
} from '~~/server/utils/research/custom/prompts'

function formatChatBlock(chatContext: string | undefined): string[] {
  return chatContext ? ['<chat>', chatContext, '</chat>', ''] : []
}

interface GenerateResearchClarificationsInput {
  instance: LanguageModel
  topic: string
  /** The end of the chat before the topic, empty when there is none. */
  chatContext?: string
}

export async function generateResearchClarifications(
  input: GenerateResearchClarificationsInput,
): Promise<ResearchClarificationResponse> {
  const schema = z.object({
    questions: z.array(z.object({
      id: z.string(),
      question: z.string(),
      kind: z.enum(['choice', 'text']),
      options: z.array(z.string()).optional(),
      placeholder: z.string().optional(),
    })).min(2).max(4),
    note: z.string().optional(),
  })

  const prompt = [
    'A user wants a deep research report on the topic below.',
    'Generate 2 to 4 short clarifying questions that would meaningfully',
    'narrow the scope (audience, timeframe, geography, depth, or angle).',
    'Mix question kinds: use "choice" with 3 to 5 concise options when a',
    'small set of answers fits, and "text" for open-ended specifics.',
    'Give each question a stable, unique id.',
    'Write in the language of the user\'s own words, also when the user asks',
    `for a report in another one. ${OWN_WORDS_RULE}`,
    ...getChatRules(input.chatContext ?? ''),
    '',
    ...formatChatBlock(input.chatContext),
    `Topic: ${input.topic}`,
  ].join('\n')

  const { output } = await generateText({
    model: input.instance,
    output: Output.object({
      schema,
      name: 'ResearchClarifications',
    }),
    prompt,
    providerOptions: {
      openai: {
        strictJsonSchema: false,
      },
    },
  })

  return output
}

const CHAT_BRIEF_RULE = 'The researcher never sees the chat, so name in the '
  + 'brief what the request points to. Take nothing else from the chat about '
  + 'the user or other people.'

interface RewriteResearchBriefInput {
  instance: LanguageModel
  topic: string
  answers: ResearchAnswer[]
  chatContext?: string
}

export async function rewriteResearchBrief(
  input: RewriteResearchBriefInput,
): Promise<string> {
  const { text } = await generateText({
    model: input.instance,
    prompt: buildRewritePrompt(
      input.topic,
      input.answers,
      input.chatContext ?? '',
    ),
  })

  return text.trim()
}

function buildRewritePrompt(
  topic: string,
  answers: ResearchAnswer[],
  chatContext: string,
): string {
  const lines = [
    'Rewrite the research request below into a single, maximally specific',
    'research brief written in first person, as if the user were asking a',
    'researcher directly. Expand on the topic and the clarifying answers',
    'below, but never invent facts, preferences, or constraints the user',
    'did not state. Where a dimension of the topic is genuinely unstated,',
    'explicitly mark it as open-ended rather than guessing.',
    'Use tables or headings in the brief itself where they would help',
    'organize distinct sub-questions. Explicitly request that the final',
    'report include inline citations for every factual claim.',
    'Write the brief in the language of the report and ask for the report',
    `in that language. ${RESEARCH_LANGUAGE_RULE}`,
    ...getChatRules(chatContext),
    ...(chatContext ? [CHAT_BRIEF_RULE] : []),
    'Return only the rewritten brief, with no preamble or explanation.',
    '',
    ...formatChatBlock(chatContext),
    `Topic: ${topic}`,
  ]

  if (answers.length > 0) {
    lines.push('', 'Clarifying answers:')

    for (const answer of answers) {
      lines.push(`- ${answer.question} -> ${answer.answer}`)
    }
  }

  return lines.join('\n')
}
