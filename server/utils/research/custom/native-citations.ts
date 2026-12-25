import { z } from 'zod'
import type {
  NativeNoteBlock,
  NativeResearchRecorder,
  NativeResearchRecorderInput,
} from '~~/server/utils/research/custom/native-book'
import {
  createNativeResearchBook,
} from '~~/server/utils/research/custom/native-book'
import { toResearchSourceKey } from '~~/server/utils/research/custom/urls'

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

const FULL_DATE = /^(?:\d{4}-\d{2}-\d{2}|[A-Z][a-z]+ \d{1,2}, \d{4})/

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
 * Notes from an answer of Claude. Its provider sends the citations next to
 * each block of text. A block that broke off has none yet, so it is left out.
 */
export function createCitationRecorder(
  input: NativeResearchRecorderInput,
): NativeResearchRecorder {
  const book = createNativeResearchBook(input)
  const queries = new Map<string, string>()
  const openTexts = new Map<string, string>()
  const stretches: NativeNoteBlock[][] = [[]]

  function addPages(output: unknown): void {
    const parsed = resultsSchema.safeParse(output)

    for (const page of parsed.success ? parsed.data : []) {
      const publishedDate = toPublishedDate(page.pageAge)

      book.addPage({
        url: page.url,
        title: page.title ?? '',
        ...(publishedDate ? { publishedDate } : {}),
      })
    }
  }

  return {
    onPart: async (part) => {
      if (part.type === 'tool-call') {
        const query = querySchema.safeParse(part.input)

        stretches.push([])
        queries.set(part.toolCallId, query.success ? query.data.query : '')
      } else if (part.type === 'tool-result') {
        addPages(part.output)
        book.recordSearch(queries.get(part.toolCallId) ?? '')
        await book.saveProgress()
      } else if (part.type === 'text-start') {
        openTexts.set(part.id, '')
      } else if (part.type === 'text-delta') {
        openTexts.set(part.id, (openTexts.get(part.id) ?? '') + part.text)
      } else if (part.type === 'text-end') {
        stretches.at(-1)!.push({
          text: openTexts.get(part.id) ?? '',
          sourceKeys: readCitedKeys(part.providerMetadata),
        })
      }
    },
    hasSearched: book.hasSearched,
    getNotes: () => book.toNotes(stretches),
  }
}
