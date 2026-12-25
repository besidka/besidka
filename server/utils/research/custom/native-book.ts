import type { TextStreamPart, ToolSet } from 'ai'
import type {
  ResearchEvidenceSource,
} from '~~/server/utils/research/custom/types.d'
import type {
  NativeSearchPrice,
} from '~~/server/utils/research/custom/native-price'
import type { ResearchTracker } from '~~/server/utils/research/custom/tracker'
import {
  getNativeSearchCostUsd,
} from '~~/server/utils/research/custom/native-price'
import { toResearchSourceKey } from '~~/server/utils/research/custom/urls'

/** A mark that the model wrote itself points at nothing. */
const WRITTEN_MARK = /[ \t]{0,9}\[\s*S\d+(?:\s*[-–,;]\s*S?\d+)*\s*\]/gi

/** A piece of the answer and the pages that prove it. */
export interface NativeNoteBlock {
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

export interface NativeResearchRecorderInput {
  tracker: ResearchTracker
  price: NativeSearchPrice
  sourceLimit: number
}

export interface NativeResearchBook {
  /** Returns the key of the page, `null` when it is not a web address. */
  addPage: (page: Omit<ResearchEvidenceSource, 'id'>) => string | null
  hasPage: (key: string) => boolean
  recordSearch: (query: string) => void
  saveProgress: () => Promise<void>
  hasSearched: () => boolean
  /**
   * Joins the answer. A stretch is the text between two searches. One without
   * a source only announces the next search, so it is left out.
   */
  toNotes: (
    stretches: readonly NativeNoteBlock[][],
  ) => NativeResearchNotes | null
}

/**
 * The pages, the searches and the marks of one answer that searched the web
 * itself. Only a page that is in this book can be a source, and only a block
 * that names its pages gets a mark, whatever the model wrote. The pages that
 * the text cites come first in the list, so the limit never drops them.
 */
export function createNativeResearchBook(
  input: NativeResearchRecorderInput,
): NativeResearchBook {
  const { price, sourceLimit, tracker } = input
  const pages = new Map<string, Omit<ResearchEvidenceSource, 'id'>>()
  let searches = 0

  function getSourceIds(blocks: readonly NativeNoteBlock[]) {
    const cited = blocks.flatMap(block => block.sourceKeys)
    const keys = [...new Set([
      ...cited.filter(key => pages.has(key)),
      ...pages.keys(),
    ])].slice(0, sourceLimit)

    return new Map(keys.map((key, index) => [key, `S${index + 1}`]))
  }

  return {
    addPage: (page) => {
      const key = toResearchSourceKey(page.url)

      if (!key) {
        return null
      }

      const known = pages.get(key)

      pages.set(key, {
        ...page,
        ...known,
        title: known?.title || page.title,
      })

      return key
    },
    hasPage: key => pages.has(key),
    recordSearch: (query) => {
      const before = getNativeSearchCostUsd(price, searches)
      const after = getNativeSearchCostUsd(price, searches + 1)

      searches += 1
      tracker.recordSearch(
        query,
        before === null || after === null ? null : after - before,
      )
    },
    saveProgress: async () => {
      tracker.setSources(Math.min(pages.size, sourceLimit))
      await tracker.save()
    },
    hasSearched: () => searches > 0,
    toNotes: (stretches) => {
      const last = stretches.at(-1) ?? []
      const earlier = stretches.slice(0, -1).filter((stretch) => {
        return stretch.some(block => block.sourceKeys.length > 0)
      })
      const blocks = [
        ...earlier.flatMap((stretch) => {
          return [...stretch, { text: '\n\n', sourceKeys: [] }]
        }),
        ...last,
      ]
      const ids = getSourceIds(blocks)
      let hasMark = false

      const notes = blocks.map((block) => {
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

      return hasMark
        ? {
          notes,
          sources: [...ids].map(([key, id]) => ({ id, ...pages.get(key)! })),
        }
        : null
    },
  }
}
