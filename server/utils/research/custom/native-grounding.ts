import { z } from 'zod'
import type {
  NativeNoteBlock,
  NativeResearchRecorder,
  NativeResearchRecorderInput,
} from '~~/server/utils/research/custom/native-book'
import {
  createNativeResearchBook,
} from '~~/server/utils/research/custom/native-book'

const metadataSchema = z.object({
  google: z.object({
    groundingMetadata: z.object({
      webSearchQueries: z.array(z.string()).nullish(),
      groundingChunks: z.array(z.object({
        web: z.object({
          uri: z.string(),
          title: z.string().nullish(),
        }).nullish(),
      })).nullish(),
      groundingSupports: z.array(z.object({
        segment: z.object({
          endIndex: z.number().nullish(),
          text: z.string().nullish(),
        }).nullish(),
        groundingChunkIndices: z.array(z.number()).nullish(),
      })).nullish(),
    }),
  }),
})

type Grounding = z.infer<
  typeof metadataSchema
>['google']['groundingMetadata']

/** Gemini sometimes prints its own marks, which point at nothing here. */
const PRINTED_CITATION = /[ \t]{0,9}\[cite:[^\]\n]{0,99}\]/gi

/**
 * Where the text that a page proves ends. Google counts in bytes of UTF-8,
 * so its own copy of the text is the safer guide.
 */
function findSegmentEnd(
  text: string,
  segment: { endIndex?: number | null, text?: string | null },
  from: number,
): number | null {
  const wanted = segment.text?.trim()

  if (wanted) {
    const near = text.indexOf(wanted, from)
    const start = near === -1 ? text.indexOf(wanted) : near

    if (start !== -1) {
      return start + wanted.length
    }
  }

  if (!segment.endIndex) {
    return null
  }

  const bytes = new TextEncoder().encode(text).slice(0, segment.endIndex)

  return new TextDecoder().decode(bytes).length
}

function toBlocks(
  text: string,
  grounding: Grounding,
  keys: ReadonlyArray<string | null>,
): NativeNoteBlock[] {
  const keysByEnd = new Map<number, string[]>()
  let from = 0

  for (const support of grounding.groundingSupports ?? []) {
    const end = findSegmentEnd(text, support.segment ?? {}, from)
    const sourceKeys = (support.groundingChunkIndices ?? [])
      .flatMap(index => keys[index] ?? [])

    if (end === null || sourceKeys.length === 0) {
      continue
    }

    from = end
    keysByEnd.set(end, [...keysByEnd.get(end) ?? [], ...sourceKeys])
  }

  const ends = [...keysByEnd.keys()].sort((left, right) => left - right)
  const blocks = ends.map((end, index) => {
    return {
      text: text.slice(ends[index - 1] ?? 0, end),
      sourceKeys: keysByEnd.get(end)!,
    }
  })

  return [...blocks, { text: text.slice(ends.at(-1) ?? 0), sourceKeys: [] }]
}

/**
 * Notes from an answer of Gemini. Google says at the end of the answer what
 * it searched for, what it found and which page proves which words. The links
 * stay as Google sent them: its terms do not allow a program to open them.
 */
export function createGroundingRecorder(
  input: NativeResearchRecorderInput,
): NativeResearchRecorder {
  const book = createNativeResearchBook(input)
  const stretches: NativeNoteBlock[][] = []
  let text = ''

  return {
    onPart: async (part) => {
      if (part.type === 'text-delta') {
        text += part.text
      } else if (part.type === 'finish-step') {
        const parsed = metadataSchema.safeParse(part.providerMetadata)

        if (!parsed.success) {
          return
        }

        const grounding = parsed.data.google.groundingMetadata
        const keys = (grounding.groundingChunks ?? []).map(({ web }) => {
          return web
            ? book.addPage({ url: web.uri, title: web.title ?? '' })
            : null
        })
        const queries = new Set(
          (grounding.webSearchQueries ?? [])
            .map(query => query.trim())
            .filter(Boolean),
        )

        queries.forEach(query => book.recordSearch(query))
        stretches.push(toBlocks(text, grounding, keys).map((block) => {
          return { ...block, text: block.text.replace(PRINTED_CITATION, '') }
        }))
        text = ''
        await book.saveProgress()
      }
    },
    hasSearched: book.hasSearched,
    getNotes: () => book.toNotes(stretches),
  }
}
