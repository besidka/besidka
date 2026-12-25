import type { ToolSet } from 'ai'
import { anthropic } from '@ai-sdk/anthropic'
import { google } from '@ai-sdk/google'
import { openai } from '@ai-sdk/openai'
import { xai } from '@ai-sdk/xai'
import { createError } from 'evlog'
import type { KnowledgeTokenFamily } from '#shared/types/project-knowledge.d'
import type { ResearchPricePerMillion } from '#shared/types/research-custom.d'
import type { SupportedProviderId } from '#shared/types/providers.d'
import type { ResearchModel } from '~~/server/utils/research/custom/model'
import type {
  NativeResearchRecorder,
  NativeResearchRecorderInput,
} from '~~/server/utils/research/custom/native-book'
import type {
  NativeSearchPrice,
} from '~~/server/utils/research/custom/native-price'
import {
  createCitationRecorder,
} from '~~/server/utils/research/custom/native-citations'
import {
  createGroundingRecorder,
} from '~~/server/utils/research/custom/native-grounding'
import {
  createLinkRecorder,
} from '~~/server/utils/research/custom/native-links'

export const NATIVE_RESEARCH_SEARCH_TOOL = 'web_search'

/**
 * Anthropic pauses an answer after about ten rounds of searches, so one
 * request never asks for more than this.
 */
export const NATIVE_RESEARCH_MAX_SEARCHES = 8

export type HostedSearchProviderId = Extract<
  SupportedProviderId,
  'anthropic' | 'google' | 'openai' | 'qwen' | 'xai'
>

/** What one provider needs to search inside an answer. */
interface HostedSearchAdapter {
  createTool: (maxSearches: number) => ToolSet[string]
  /** The limit of searches for a provider that takes it outside the tool. */
  getOptions?: (maxSearches: number) => ResearchModel['providerOptions']
  createRecorder: (input: NativeResearchRecorderInput) => NativeResearchRecorder
  /** The model has to write links itself, or the answer has no sources. */
  citesWithLinks: boolean
}

export interface ResearchNativeRequest {
  tools: ToolSet
  providerOptions: ResearchModel['providerOptions']
}

/** The web search that the provider of the model runs inside one request. */
export interface ResearchNativeSearch {
  provider: 'native'
  providerId: HostedSearchProviderId
  /** Replaces the model of the run when its search needs another API. */
  model: ResearchModel | null
  createRequest: (maxSearches: number) => ResearchNativeRequest
  createRecorder: HostedSearchAdapter['createRecorder']
  citesWithLinks: boolean
  price: NativeSearchPrice
  pricePerMillion: ResearchPricePerMillion | null
  tokenFamily: KnowledgeTokenFamily
}

/**
 * Google and Alibaba take no limit of searches, so for them only the
 * instructions name it. OpenAI also counts the pages that the model opens,
 * and xAI counts rounds, which can hold several searches.
 */
const HOSTED_SEARCH_ADAPTERS: Record<
  HostedSearchProviderId,
  HostedSearchAdapter
> = {
  anthropic: {
    createTool: (maxSearches) => {
      return anthropic.tools.webSearch_20250305({ maxUses: maxSearches })
    },
    createRecorder: createCitationRecorder,
    citesWithLinks: false,
  },
  google: {
    createTool: () => google.tools.googleSearch({}),
    createRecorder: createGroundingRecorder,
    citesWithLinks: false,
  },
  openai: {
    createTool: () => openai.tools.webSearch({}),
    getOptions: maxSearches => ({ openai: { maxToolCalls: maxSearches } }),
    createRecorder: (input) => {
      return createLinkRecorder({ ...input, isPageReadPaid: false })
    },
    citesWithLinks: true,
  },
  xai: {
    createTool: () => xai.tools.webSearch({}),
    getOptions: maxSearches => ({ xai: { maxTurns: maxSearches } }),
    createRecorder: (input) => {
      return createLinkRecorder({ ...input, isPageReadPaid: true })
    },
    citesWithLinks: true,
  },
  qwen: {
    createTool: () => openai.tools.webSearch({}),
    createRecorder: (input) => {
      return createLinkRecorder({ ...input, isPageReadPaid: false })
    },
    citesWithLinks: true,
  },
}

export function createNativeResearchSearch(
  input: Pick<
    ResearchNativeSearch,
    'price' | 'pricePerMillion' | 'tokenFamily'
  > & {
    providerId: SupportedProviderId | null
    model?: ResearchModel | null
  },
): ResearchNativeSearch {
  const { model = null, providerId, ...rest } = input

  if (!isHostedSearchProvider(providerId)) {
    throw createError({
      message: 'This model cannot search the web itself.',
      status: 400,
      why: 'Its provider has no search that a research can use.',
      fix: 'Pick another model, or add an Exa or Brave Search key.',
    })
  }

  const adapter = HOSTED_SEARCH_ADAPTERS[providerId]

  return {
    ...rest,
    provider: 'native',
    providerId,
    model,
    createRequest: (maxSearches) => {
      return {
        tools: {
          [NATIVE_RESEARCH_SEARCH_TOOL]: adapter.createTool(maxSearches),
        },
        providerOptions: adapter.getOptions?.(maxSearches) ?? {},
      }
    },
    createRecorder: adapter.createRecorder,
    citesWithLinks: adapter.citesWithLinks,
  }
}

function isHostedSearchProvider(
  providerId: SupportedProviderId | null,
): providerId is HostedSearchProviderId {
  return providerId !== null && providerId in HOSTED_SEARCH_ADAPTERS
}
