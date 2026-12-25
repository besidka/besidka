import type { ResearchAnswer } from '#shared/types/research.d'

/**
 * What the run works from: the user's own words and answers. No request to a
 * model rewrites them, so the start costs nothing.
 */
export function buildResearchBrief(
  topic: string,
  answers: readonly ResearchAnswer[] | null,
): string {
  if (!answers?.length) {
    return topic.trim()
  }

  return [
    topic.trim(),
    '',
    'Answers to clarifying questions:',
    ...answers.map((answer) => {
      return `- ${answer.question.trim()} ${answer.answer.trim()}`
    }),
  ].join('\n')
}
