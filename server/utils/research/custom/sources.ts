import type { ExternalSearchResult } from '~~/server/utils/search/types.d'
import type {
  ResearchEvidenceSource,
} from '~~/server/utils/research/custom/types.d'
import { toResearchSourceKey } from '~~/server/utils/research/custom/urls'

export interface ResearchFoundSource extends ResearchEvidenceSource {
  text: string
}

export interface ResearchSourceBook {
  /**
   * Adds search results and returns them with their ids. A page that is
   * already known keeps its id. New pages over the limit are left out.
   */
  add: (results: readonly ExternalSearchResult[]) => ResearchFoundSource[]
  /** Finds a source by its id or by the address that a search returned. */
  find: (reference: string) => ResearchEvidenceSource | null
  setText: (id: string, text: string) => void
  list: () => ResearchEvidenceSource[]
  /** The extracts themselves, longest pages cut first to fit. */
  toDigest: (maxCharacters: number) => string
}

/**
 * The pages that one segment found. The model names a page only by its id
 * here, so it cannot cite or open an address that no search returned.
 */
export function createResearchSourceBook(limit: number): ResearchSourceBook {
  const sources = new Map<string, ResearchFoundSource>()

  function findByUrl(url: string): ResearchFoundSource | null {
    const key = toResearchSourceKey(url)

    return key ? sources.get(key) ?? null : null
  }

  function findById(id: string): ResearchFoundSource | null {
    const wanted = id.trim().replace(/^\[|\]$/g, '').toUpperCase()

    return [...sources.values()].find((source) => {
      return source.id === wanted
    }) ?? null
  }

  return {
    add: (results) => {
      const added: ResearchFoundSource[] = []

      for (const result of results) {
        const key = toResearchSourceKey(result.url)

        if (!key) {
          continue
        }

        const known = sources.get(key)

        if (known) {
          known.text = result.snippet.length > known.text.length
            ? result.snippet
            : known.text
          added.push({ ...known, text: result.snippet })

          continue
        }

        if (sources.size >= limit) {
          continue
        }

        const source: ResearchFoundSource = {
          id: `S${sources.size + 1}`,
          url: result.url,
          title: result.title,
          text: result.snippet,
          ...(result.publishedDate
            ? { publishedDate: result.publishedDate }
            : {}),
        }

        sources.set(key, source)
        added.push({ ...source })
      }

      return added
    },
    find: (reference) => {
      return findById(reference) ?? findByUrl(reference)
    },
    setText: (id, text) => {
      const source = findById(id)

      if (source) {
        source.text = text
      }
    },
    list: () => {
      return [...sources.values()].map(({ text: _text, ...source }) => {
        return source
      })
    },
    toDigest: (maxCharacters) => {
      const perSource = Math.floor(maxCharacters / Math.max(sources.size, 1))

      return [...sources.values()].map((source) => {
        const date = source.publishedDate
          ? ` (${source.publishedDate.slice(0, 10)})`
          : ''

        return `[${source.id}] ${source.title}${date}\n${
          source.text.slice(0, perSource)
        }`
      }).join('\n\n')
    },
  }
}
