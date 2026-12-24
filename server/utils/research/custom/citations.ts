import type { ResearchSource } from '~~/server/utils/research/types.d'
import type { ResearchNotes } from '~~/server/utils/research/custom/types.d'
import {
  getResearchSourceHost,
  toResearchSourceKey,
} from '~~/server/utils/research/custom/urls'

/** The terms of the search providers allow short extracts only. */
export const RESEARCH_MAX_QUOTE_WORDS = 25

const CODE = /(```[\s\S]*?(?:```|$)|`[^`\n]*`)/
const NOTE_CITATION = /\[\s*(S\d+(?:\s*[,;]\s*S\d+)*)\s*\](?!\()/gi
const REPORT_CITATION = /[ \t]*((?:\[\s*\d+(?:\s*[,;]\s*\d+)*\s*\])+)(?!\()/g
const MARKDOWN_LINK = /!?\[([^\]\n]*)\]\(\s*<?([^)\s>]+)>?[^)\n]*\)/g
const BARE_URL = /<?\bhttps?:\/\/[^\s<>()\]]+>?/g
const QUOTES = [/“([^”]+)”/g, /«([^»]+)»/g, /"([^"\n]+)"/g]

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

function mapOutsideCode(
  text: string,
  change: (prose: string) => string,
): string {
  return text.split(CODE).map((part, index) => {
    return index % 2 === 0 ? change(part) : part
  }).join('')
}

/**
 * Joins the notes of all segments into one numbering. Each segment counts its
 * sources from `S1`, and two segments often find the same page. A mark that
 * points at nothing disappears, and so does a source that no note cites.
 */
export function mergeResearchNotes(
  segments: readonly ResearchNotes[],
): MergedResearchNotes {
  const sources = new Map<string, NumberedResearchSource>()
  const parts = segments.map((segment) => {
    const notes = segment.notes.replace(NOTE_CITATION, (_match, list) => {
      const numbers = (list as string).split(/[,;]/).flatMap((id) => {
        const source = segment.sources.find((candidate) => {
          return candidate.id === id.trim().toUpperCase()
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

    const url = source.url.replace(/\(/g, '%28').replace(/\)/g, '%29')

    return `[${cited.indexOf(source) + 1}](${url})`
  }

  function toMark(url: string): string {
    const source = byKey.get(toResearchSourceKey(url))

    return source ? `[${source.number}]` : ''
  }

  const reportText = mapOutsideCode(text, (prose) => {
    const marked = prose
      .replace(MARKDOWN_LINK, (match, label: string, url: string) => {
        const mark = toMark(url)
        const isMark = /^\s*\[?\d*\]?\s*$/.test(label)

        return match.startsWith('!') || isMark ? mark : `${label}${mark}`
      })
      .replace(BARE_URL, toMark)

    return limitQuotes(marked)
      .replace(REPORT_CITATION, (_match, marks: string) => {
        const links = [...new Set(marks.match(/\d+/g))].flatMap((number) => {
          const source = sources.find((candidate) => {
            return candidate.number === Number(number)
          })

          return source ? [toLink(source)] : []
        })

        return links.length > 0 ? ` ${links.join(' ')}` : ''
      })
  }).trim()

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
