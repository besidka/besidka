import type { TextStreamPart, ToolSet } from 'ai'
import { anthropic } from '@ai-sdk/anthropic'
import { z } from 'zod'
import type { KnowledgeTokenFamily } from '#shared/types/project-knowledge.d'
import type { ResearchPricePerMillion } from '#shared/types/research-custom.d'
import type {
  ResearchEvidenceSource,
} from '~~/server/utils/research/custom/types.d'
import type { WebSearchCostConfig } from '~~/server/utils/ai/web-search-cost'
import type { ResearchTracker } from '~~/server/utils/research/custom/tracker'
import { resolveWebSearchRates } from '~~/server/utils/ai/web-search-cost'
import { toResearchSourceKey } from '~~/server/utils/research/custom/urls'

export const NATIVE_RESEARCH_SEARCH_TOOL = 'web_search'

/**
 * The provider pauses an answer after about ten rounds of searches, so one
 * request never asks for more than this.
 */
export const NATIVE_RESEARCH_MAX_SEARCHES = 8

/** The web search that the provider of the model runs inside one request. */
export interface ResearchNativeSearch {
  provider: 'native'
  createTools: (maxSearches: number) => ToolSet
  /** `null` when the price of a search is unknown. */
  perSearchUsd: number | null
  pricePerMillion: ResearchPricePerMillion | null
  tokenFamily: KnowledgeTokenFamily
}

export function resolveNativeResearchSearchUsd(
  config: WebSearchCostConfig,
): number | null {
  return resolveWebSearchRates(config).anthropicPerSearchUsd ?? null
}

export function createNativeResearchSearch(
  input: Pick<
    ResearchNativeSearch,
    'perSearchUsd' | 'pricePerMillion' | 'tokenFamily'
  >,
): ResearchNativeSearch {
  return {
    ...input,
    provider: 'native',
    createTools: (maxSearches) => {
      return {
        [NATIVE_RESEARCH_SEARCH_TOOL]: anthropic.tools.webSearch_20250305({
          maxUses: maxSearches,
        }),
      }
    },
  }
}

const resultsSchema = z.array(z.object({
  url: z.string(),
  title: z.string().nullish(),
  pageAge: z.string().nullish(),
}))

const querySchema = z.object({ query: z.string() })

const citationsSchema = z.object({
  anthropic: z.object({
    citations: z.array(z.object({ url: z.string() }).loose()),
  }),
})

/** A mark that the model wrote itself points at nothing. */
const WRITTEN_MARK = /[ \t]{0,9}\[\s*S\d+(?:\s*[-–,;]\s*S?\d+)*\s*\]/gi

const FULL_DATE = /^(?:\d{4}-\d{2}-\d{2}|[A-Z][a-z]+ \d{1,2}, \d{4})/

interface NoteBlock {
  text: string
  sourceKeys: string[]
}

export interface NativeResearchNotes {
  notes: string
  sources: ResearchEvidenceSource[]
}

export interface NativeResearchRecorder {
  onPart: (part: TextStreamPart<ToolSet>) => Promise<void>
  hasSearched: () => boolean
  /** `null` until the answer cites at least one page of its own searches. */
  getNotes: () => NativeResearchNotes | null
}

/** The provider also says "3 days ago", which is no date for the report. */
function toPublishedDate(pageAge: string | null | undefined) {
  const date = FULL_DATE.exec(pageAge ?? '')?.[0]
  const time = date ? Date.parse(`${date} UTC`) : Number.NaN

  return Number.isNaN(time)
    ? undefined
    : new Date(time).toISOString().slice(0, 10)
}

function readCitedKeys(providerMetadata: unknown): string[] {
  const parsed = citationsSchema.safeParse(providerMetadata)

  if (!parsed.success) {
    return []
  }

  return parsed.data.anthropic.citations.flatMap(({ url }) => {
    return toResearchSourceKey(url) ?? []
  })
}

/**
 * Turns one answer with the provider's own search into notes. The marks come
 * from the citations that the provider attached to the text, never from what
 * the model wrote, and only a page that a search of this answer returned can
 * be a source. A block that broke off has no citations yet, so it is left
 * out. The pages that the text cites come first in the list, so the limit
 * never drops them.
 */
export function createNativeResearchRecorder(input: {
  tracker: ResearchTracker
  perSearchUsd: number | null
  sourceLimit: number
}): NativeResearchRecorder {
  const { perSearchUsd, sourceLimit, tracker } = input
  const pages = new Map<string, Omit<ResearchEvidenceSource, 'id'>>()
  const queries = new Map<string, string>()
  const openTexts = new Map<string, string>()
  let stretch: NoteBlock[] = []
  let finished: NoteBlock[] = []
  let hasSearched = false

  function addPages(output: unknown): void {
    const parsed = resultsSchema.safeParse(output)

    for (const page of parsed.success ? parsed.data : []) {
      const key = toResearchSourceKey(page.url)

      if (!key || pages.has(key)) {
        continue
      }

      const publishedDate = toPublishedDate(page.pageAge)

      pages.set(key, {
        url: page.url,
        title: page.title ?? '',
        ...(publishedDate ? { publishedDate } : {}),
      })
    }
  }

  /** Text without a citation before a search only announces the search. */
  function closeStretch(): void {
    if (stretch.some(block => block.sourceKeys.length > 0)) {
      finished = [...finished, ...stretch, { text: '\n\n', sourceKeys: [] }]
    }

    stretch = []
  }

  function getSourceIds(): Map<string, string> {
    const cited = [...finished, ...stretch].flatMap(block => block.sourceKeys)
    const keys = [...new Set([
      ...cited.filter(key => pages.has(key)),
      ...pages.keys(),
    ])].slice(0, sourceLimit)

    return new Map(keys.map((key, index) => [key, `S${index + 1}`]))
  }

  return {
    onPart: async (part) => {
      if (part.type === 'tool-call') {
        const query = querySchema.safeParse(part.input)

        closeStretch()
        queries.set(part.toolCallId, query.success ? query.data.query : '')
      } else if (part.type === 'tool-result') {
        hasSearched = true
        addPages(part.output)
        tracker.recordSearch(queries.get(part.toolCallId) ?? '', perSearchUsd)
        tracker.setSources(Math.min(pages.size, sourceLimit))
        await tracker.save()
      } else if (part.type === 'text-start') {
        openTexts.set(part.id, '')
      } else if (part.type === 'text-delta') {
        openTexts.set(part.id, (openTexts.get(part.id) ?? '') + part.text)
      } else if (part.type === 'text-end') {
        stretch.push({
          text: openTexts.get(part.id) ?? '',
          sourceKeys: readCitedKeys(part.providerMetadata),
        })
      }
    },
    hasSearched: () => hasSearched,
    getNotes: () => {
      const ids = getSourceIds()
      let hasMark = false

      const notes = [...finished, ...stretch].map((block) => {
        const text = block.text.replace(WRITTEN_MARK, '')
        const marks = [...new Set(block.sourceKeys)].flatMap((key) => {
          return ids.get(key) ?? []
        })

        if (marks.length === 0) {
          return text
        }

        hasMark = true

        const end = text.trimEnd()

        return `${end} [${marks.join(', ')}]${text.slice(end.length)}`
      }).join('').trim()

      if (!hasMark) {
        return null
      }

      return {
        notes,
        sources: [...ids].map(([key, id]) => ({ id, ...pages.get(key)! })),
      }
    },
  }
}
