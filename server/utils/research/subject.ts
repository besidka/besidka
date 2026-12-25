import { z } from 'zod'
import { CHAT_RULE } from '~~/server/utils/research/custom/prompts'

const SUBJECT_CHARACTERS = 300

const subjectSchema = z.object({ subject: z.string().trim().min(1) })

/**
 * After the clarifying questions, this is the only request that sees the chat.
 * The plan and the brief become searches, so they get the sentence and not the
 * messages: a plan that saw both asked about "medical refrigerators" because
 * of an illness in the chat.
 */
export const SUBJECT_INSTRUCTIONS = [
  'A user asks for web research. Write one short sentence that says what the '
  + 'request is about, so that a researcher who never sees the chat '
  + 'understands it. Do not answer the request.',
  CHAT_RULE,
  'Take from the chat only the things that the request points to, by their '
  + 'plain names, such as the product that "it" means. Leave out why the user '
  + 'wants to know it and everything about the user and other people: names, '
  + 'health, family, home, work, money. When the request is clear without the '
  + 'chat, only repeat its own subject.',
  'Write the sentence in the language of the request.',
  'Answer with JSON only, in this shape:',
  '{"subject":"What the request is about"}',
].join('\n')

/**
 * Reads the JSON out of an answer that may carry a code fence or a sentence
 * around it. Structured output is not used, because many models behind a
 * gateway do not support it.
 */
export function parseResearchJson(text: string): unknown {
  const start = text.indexOf('{')
  const end = text.lastIndexOf('}')

  if (start === -1 || end <= start) {
    return null
  }

  try {
    return JSON.parse(text.slice(start, end + 1))
  } catch {
    return null
  }
}

export function parseResearchSubject(text: string): string | null {
  const parsed = subjectSchema.safeParse(parseResearchJson(text))

  if (!parsed.success) {
    return null
  }

  return parsed.data.subject.replace(/\s+/g, ' ')
    .slice(0, SUBJECT_CHARACTERS)
    .toWellFormed()
}
