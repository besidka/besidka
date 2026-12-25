import { z } from 'zod'
import type {
  NativeNoteBlock,
  NativeResearchRecorder,
  NativeResearchRecorderInput,
} from '~~/server/utils/research/custom/native-book'
import {
  createNativeResearchBook,
} from '~~/server/utils/research/custom/native-book'
import {
  getResearchSourceHost,
  toResearchSourceKey,
} from '~~/server/utils/research/custom/urls'

/**
 * A Markdown link, also `[[1]](address)`, or a bare address. An address may
 * hold one pair of brackets, like many on Wikipedia.
 */
const LINK_OR_ADDRESS
  = /!?\[((?:\[[^[\]\n]{0,300}\]|[^[\]\n]){0,300})\]\(\s{0,9}<?((?:https?:\/\/|www\.)[^\s()<>]{1,2048}(?:\([^\s()<>]{0,300}\)[^\s()<>]{0,300})?)>?(?:\s{1,9}"[^"\n]{0,300}")?\s{0,9}\)|<?(https?:\/\/[^\s<>()[\]]{1,2048}(?:\([^\s<>()[\]]{0,300}\)[^\s<>()[\]]{0,300})?)>?/gi

/** `[1]`, `3` or nothing: the label is only a number. */
const NUMBER_LABEL = /^\s*\[?\^?\d*\]?\s*$/

/** Brackets around marks alone, which the model wrote around its links. */
const BRACKETED_MARKS
  = /[ \t]{0,9}\(\s{0,9}((?:\[S\d+\][\s,;]{0,9})+)\)/g

/** What is left of the brackets when no page in them was found. */
const EMPTY_BRACKETS = /[ \t]{1,9}\([\s,;]{0,9}\)/g

/** OpenAI adds this to every address that it cites. */
const OPENAI_TRACKING = /([?&])utm_source=(?:openai|chatgpt\.com)(?:&|$)/

const outputSchema = z.object({
  action: z.object({
    type: z.string(),
    query: z.string().nullish(),
    queries: z.array(z.string()).nullish(),
    url: z.string().nullish(),
  }).nullish().catch(null),
  sources: z.array(z.unknown()).nullish().catch(null),
})

const sourceSchema = z.object({
  url: z.string(),
  title: z.string().nullish(),
})

export interface LinkRecorderInput extends NativeResearchRecorderInput {
  /** xAI bills a page that the model opens like a search. */
  isPageReadPaid: boolean
}

function cleanUrl(url: string): string {
  return url.replace(OPENAI_TRACKING, '$1').replace(/[?&]$/, '')
}

/** A label that repeats the address says nothing in the text. */
function isPlainLabel(label: string, url: string): boolean {
  const host = getResearchSourceHost(url)
  const name = label.trim().replace(/^www\./i, '').toLowerCase()

  return NUMBER_LABEL.test(label)
    || /^https?:\/\//i.test(name)
    || host === name
    || host.endsWith(`.${name}`)
}

/**
 * Notes from an answer that cites with links in its text, as the models of
 * OpenAI, xAI and Qwen do. A link becomes a mark only when its page is one
 * that the provider reported for this answer. Every other address is removed,
 * because the model may have made it up. The pages can arrive after the text,
 * so the links are read at the end.
 */
export function createLinkRecorder(
  input: LinkRecorderInput,
): NativeResearchRecorder {
  const { isPageReadPaid, price, tracker } = input
  const book = createNativeResearchBook(input)
  const stretches: string[] = ['']

  function addSource(source: unknown): void {
    const parsed = sourceSchema.safeParse(source)

    if (!parsed.success) {
      return
    }

    const title = parsed.data.title ?? ''

    book.addPage({
      url: cleanUrl(parsed.data.url),
      title: NUMBER_LABEL.test(title) || title === parsed.data.url ? '' : title,
    })
  }

  function recordToolResult(output: unknown): void {
    const parsed = outputSchema.safeParse(output)
    const { action, sources } = parsed.success
      ? parsed.data
      : { action: null, sources: null }

    sources?.forEach(addSource)

    if (action && action.type !== 'search') {
      if (isPageReadPaid || action.type === 'openPage') {
        tracker.recordPageRead(
          getResearchSourceHost(action.url ?? ''),
          isPageReadPaid ? price.usd : 0,
        )
      }

      return
    }

    book.recordSearch(
      action?.query || action?.queries?.filter(Boolean).join(', ') || '',
    )
  }

  function toBlocks(text: string): NativeNoteBlock[] {
    const blocks: NativeNoteBlock[] = []
    let end = 0

    for (const match of text.matchAll(LINK_OR_ADDRESS)) {
      const [whole, label = '', linked, bare] = match
      const address = linked ?? bare!.replace(/[.,;:!?'"*_~]+$/, '')
      const url = cleanUrl(address)
      const key = toResearchSourceKey(url)
      const isKnown = key !== null && book.hasPage(key)
      const visibleLabel = whole.startsWith('!') || isPlainLabel(label, url)
        ? ''
        : label

      if (isKnown && visibleLabel) {
        book.addPage({ url, title: visibleLabel })
      }

      blocks.push({
        text: text.slice(end, match.index) + visibleLabel,
        sourceKeys: isKnown ? [key] : [],
      })
      end = match.index + (linked
        ? whole.length
        : whole.indexOf(address)
          + address.length)
    }

    return [...blocks, { text: text.slice(end), sourceKeys: [] }]
  }

  return {
    onPart: async (part) => {
      if (part.type === 'tool-call') {
        stretches.push('')
      } else if (part.type === 'tool-result') {
        recordToolResult(part.output)
        await book.saveProgress()
      } else if (part.type === 'source' && part.sourceType === 'url') {
        addSource(part)
      } else if (part.type === 'text-delta') {
        stretches[stretches.length - 1] += part.text
      }
    },
    hasSearched: book.hasSearched,
    getNotes: () => {
      const result = book.toNotes(stretches.map(toBlocks))

      return result && {
        ...result,
        notes: result.notes.replace(BRACKETED_MARKS, (_match, marks) => {
          return ` ${String(marks).replace(/[\s,;]+/g, ' ').trim()}`
        }).replace(EMPTY_BRACKETS, ''),
      }
    },
  }
}
