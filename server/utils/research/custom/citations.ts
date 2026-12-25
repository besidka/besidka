import type { ResearchSource } from '~~/server/utils/research/types.d'
import type { ResearchNotes } from '~~/server/utils/research/custom/types.d'
import {
  disableMarkdownLinks,
  dropLeadingRules,
  revealAddresses,
  splitMarkdownCode,
  unwrapMarkdownFence,
} from '~~/server/utils/research/custom/report-markdown'
import {
  getResearchSourceHost,
  toResearchSourceKey,
} from '~~/server/utils/research/custom/urls'

/** The terms of the search providers allow short extracts only. */
export const RESEARCH_MAX_QUOTE_WORDS = 25

const NOTE_CITATION = /\[\s*(S\d+(?:\s*[-–,;]\s*S?\d+)*)\s*\](?!\()/gi
/** An id of the notes means nothing in the report, where numbers count. */
const NOTE_MARK = /[ \t]{0,9}\[\s*S\d+(?:\s*[-–,;]\s*S?\d+)*\s*\](?!\()/g
const PLAIN_MARK = /[ \t]{0,9}\[\s*\d+(?:\s*[-–,;]\s*\d+)*\s*\](?!\()/g
const REPORT_CITATION
  = /[ \t]{0,9}((?:\[\s*\d+(?:\s*[-–,;]\s*\d+)*\s*\])+)(?!\()/g
/** The address may hold one pair of brackets, like many on Wikipedia. */
const MARKDOWN_LINK
  = /!?\[([^[\]\n]*)\]\(([^()\n]*(?:\([^()\n]*\)[^()\n]*)?)\)/g
const BARE_URL
  = /<?(?:https?:\/\/|(?<![\p{L}\p{N}])www\.)[^\s<>()\]]*>?/giu
const QUOTES = [
  /“([^”]+)”/g,
  /«([^»]+)»/g,
  /(?<![\p{L}\p{N}])"([^"\n]+)"(?![\p{L}\p{N}])/gu,
]

/** `[2-900]` is a mistake, not a list of sources. */
const MAX_RANGE = 10

export interface NumberedResearchSource {
  number: number
  url: string
  title: string
  publishedDate?: string
}

export interface MergedResearchNotes {
  parts: Array<{ title: string, notes: string }>
  sources: NumberedResearchSource[]
}

/** Reads `1, 3-5` as 1, 3, 4 and 5. */
function readNumbers(list: string): number[] {
  return list.split(/[,;\][]/).flatMap((item) => {
    const [first, last = first] = [...item.matchAll(/\d+/g)].map(Number)

    if (first === undefined || last === undefined) {
      return []
    }

    if (last < first || last - first >= MAX_RANGE) {
      return [first, last]
    }

    return Array.from({ length: last - first + 1 }, (_value, index) => {
      return first + index
    })
  })
}

/**
 * Joins the notes of all segments into one numbering. Each segment counts its
 * sources from `S1`, and two segments often find the same page. A mark that
 * points at nothing disappears, and so does a source that no note cites. A
 * plain number comes from the footnotes of a page that the model copied, and
 * would point at a wrong source in the report.
 */
export function mergeResearchNotes(
  segments: readonly ResearchNotes[],
): MergedResearchNotes {
  const sources = new Map<string, NumberedResearchSource>()
  const parts = segments.map((segment) => {
    const text = segment.notes.replace(PLAIN_MARK, '')
    const notes = text.replace(NOTE_CITATION, (_match, list: string) => {
      const numbers = readNumbers(list).flatMap((id) => {
        const source = segment.sources.find((candidate) => {
          return candidate.id === `S${id}`
        })
        const key = source ? toResearchSourceKey(source.url) : null

        if (!source || !key) {
          return []
        }

        const { id: _id, ...known } = source
        const numbered = sources.get(key)
          ?? { number: sources.size + 1, ...known }

        sources.set(key, numbered)

        return [numbered.number]
      })

      return [...new Set(numbers)].map(number => `[${number}]`).join('')
    })

    return { title: segment.title, notes }
  })

  return { parts, sources: [...sources.values()] }
}

function limitQuote(match: string, quote: string): string {
  const words = quote.trim().split(/\s+/)

  if (words.length <= RESEARCH_MAX_QUOTE_WORDS) {
    return match
  }

  const kept = words.slice(0, RESEARCH_MAX_QUOTE_WORDS).join(' ')

  return `${match[0]}${kept}…${match.at(-1)}`
}

function limitQuotes(text: string): string {
  return QUOTES.reduce((limited, pattern) => {
    return limited.replace(pattern, limitQuote)
  }, text)
}

/**
 * Turns the text of the model into the report that the user sees: the marks
 * become numbered links in the order of the text, and every address that did
 * not come from a search of this run is removed.
 */
export function finishResearchReport(
  text: string,
  sources: readonly NumberedResearchSource[],
): { text: string, sources: ResearchSource[] } {
  const cited: NumberedResearchSource[] = []
  const byKey = new Map(sources.map((source) => {
    return [toResearchSourceKey(source.url), source]
  }))

  function toLink(source: NumberedResearchSource): string {
    if (!cited.includes(source)) {
      cited.push(source)
    }

    const url = source.url.replace(/[\s()<>\\]/g, (character) => {
      return `%${character.charCodeAt(0).toString(16).padStart(2, '0')}`
    })

    return `[${cited.indexOf(source) + 1}](${url})`
  }

  function toMark(url: string): string {
    const address = /^www\./i.test(url) ? `https://${url}` : url
    const source = byKey.get(toResearchSourceKey(address))

    return source ? `[${source.number}]` : ''
  }

  function replaceAddresses(prose: string): string {
    let checked = prose
    let previous: string

    do {
      previous = checked
      checked = previous.replace(BARE_URL, (match) => {
        const address = match.replace(/^<|>$/g, '')
        const url = address.replace(/[.,;:!?'"*_~]+$/, '')

        return `${toMark(url)}${address.slice(url.length)}`
      })
    } while (checked !== previous)

    return checked
  }

  function linkMarks(prose: string): string {
    return prose.replace(REPORT_CITATION, (_match, marks: string) => {
      const links = [...new Set(readNumbers(marks))].flatMap((number) => {
        const source = sources.find((candidate) => {
          return candidate.number === number
        })

        return source ? [toLink(source)] : []
      })

      return links.length > 0 ? ` ${links.join(' ')}` : ''
    })
  }

  function finishProse(prose: string): string {
    const marked = revealAddresses(prose)
      .replace(NOTE_MARK, '')
      .replace(MARKDOWN_LINK, (match, label: string, target: string) => {
        const mark = toMark(/^\s*<?([^\s>]*)/.exec(target)![1]!)
        const isMark = /^\s*\[?S?\d*\]?\s*$/.test(label)

        return match.startsWith('!') || isMark ? mark : `${label}${mark}`
      })

    return linkMarks(
      disableMarkdownLinks(limitQuotes(replaceAddresses(marked))),
    )
  }

  const reportText = splitMarkdownCode(
    dropLeadingRules(unwrapMarkdownFence(text)),
  ).map((segment) => {
    return segment.isCode ? segment.text : finishProse(segment.text)
  }).join('').trim()

  return {
    text: reportText,
    sources: cited.map((source, index) => {
      return {
        sourceId: String(index + 1),
        url: source.url,
        title: source.title || getResearchSourceHost(source.url),
      }
    }),
  }
}
