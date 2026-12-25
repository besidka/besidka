import { z } from 'zod'
import { gatewayIds } from '#shared/utils/gateways'
import { reasoningLevels } from '#shared/utils/reasoning'
import {
  RESEARCH_MAX_COST_CAP_USD,
  RESEARCH_MIN_COST_CAP_USD,
  RESEARCH_PRESETS,
  RESEARCH_SEARCH_PROVIDERS,
} from '#shared/utils/research-custom'

export const researchAnswersSchema = z.array(z.object({
  id: z.string().max(200),
  question: z.string().max(500),
  answer: z.string().max(2000),
})).max(12)

export const customResearchChoiceSchema = z.object({
  gateway: z.enum(gatewayIds).optional(),
  preset: z.enum(RESEARCH_PRESETS),
  searchProvider: z.enum(RESEARCH_SEARCH_PROVIDERS).nullable(),
  reasoning: z.enum(reasoningLevels).optional(),
})

export const customResearchStartSchema = customResearchChoiceSchema.extend({
  costCapUsd: z.number()
    .min(RESEARCH_MIN_COST_CAP_USD)
    .max(RESEARCH_MAX_COST_CAP_USD)
    .nullable(),
})
