import type { ResearchClarificationResponse } from '#shared/types/research.d'

export const MOCK_RESEARCH_CLARIFICATIONS: ResearchClarificationResponse = {
  questions: [
    {
      id: 'mock-scope',
      question: 'How deep should the mock report go?',
      kind: 'choice',
      options: ['Quick overview', 'Standard depth', 'Exhaustive'],
    },
    {
      id: 'mock-focus',
      question: 'Any specific angle to emphasize? (optional)',
      kind: 'text',
      placeholder: 'e.g. cost, performance, adoption',
    },
  ],
}
