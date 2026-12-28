import type { UIMessage } from 'ai'
import type { ResearchMetadata } from '#shared/types/research.d'
import { joinSplitAnswerText } from '#shared/utils/split-answer-text'

const TITLE_HEADING = /^#[ \t]+([^\n]+?)[ \t]*#*(?:\n|$)/
const FALLBACK_TITLE = 'Research report'

export interface ResearchReportSource {
  title: string
  url: string
}

export interface ResearchReportContent {
  title: string
  /** The report starts with its title as a heading. */
  hasTitleHeading: boolean
  text: string
  sources: ResearchReportSource[]
  metadata: ResearchMetadata
}

/** Every control character except tab and line break. */
// eslint-disable-next-line no-control-regex
const CONTROL_CHARACTERS = /[\u0000-\u0008\u000B-\u001F\u007F]/g

export function withoutControlCharacters(text: string): string {
  return text.replace(CONTROL_CHARACTERS, '')
}

/** Plain text of a heading, without the Markdown signs of emphasis. */
function toPlainTitle(markdown: string): string {
  return withoutControlCharacters(markdown)
    .replace(/\[([^\]]*)\]\([^)]*\)/g, '$1')
    .replace(/\\(?=[^\w\s])/g, '')
    .replace(/[*_`~]/g, '')
    .replace(/\s+/g, ' ')
    .trim()
}

/**
 * Reads a finished report from the parts of its chat message, for both
 * engines. Returns null for a message that is not a research report. A report
 * that does not start with a title gets the title of its chat.
 */
export function readResearchReport(
  parts: UIMessage['parts'],
  chatTitle?: string | null,
): ResearchReportContent | null {
  const metadataPart = parts.find(part => part.type === 'data-research')
  const text = joinSplitAnswerText(parts)
    .flatMap(part => part.type === 'text' ? [part.text] : [])
    .join('\n\n')
    .trim()

  if (!metadataPart || !text) {
    return null
  }

  const heading = TITLE_HEADING.exec(text)
  const title = heading ? toPlainTitle(heading[1]!) : ''
  const otherTitle = withoutControlCharacters(chatTitle ?? '').trim()

  return {
    title: title || otherTitle || FALLBACK_TITLE,
    hasTitleHeading: Boolean(title),
    text,
    sources: parts.flatMap((part) => {
      return part.type === 'source-url'
        ? [{ title: part.title?.trim() || part.url, url: part.url }]
        : []
    }),
    metadata: (metadataPart as unknown as { data: ResearchMetadata }).data,
  }
}

/** Cuts a title at a word, for the places that limit its length. */
export function shortenTitle(title: string, maxLength: number): string {
  if (title.length <= maxLength) {
    return title
  }

  const cut = title.slice(0, maxLength - 1)
  const lastSpace = cut.lastIndexOf(' ')
  const end = lastSpace > maxLength / 2 ? lastSpace : cut.length

  return `${cut.slice(0, end).trimEnd()}…`
}

/** The line under the title that says who wrote the report. */
export function describeReportOrigin(
  report: ResearchReportContent,
  createdAt: Date,
): string {
  const { modelId } = report.metadata
  const model = getModel(modelId).model?.name ?? modelId
  const date = createdAt.toISOString().slice(0, 10)

  return `Written by AI (${model}) in Besidka on ${date}. `
    + 'Check the sources before you rely on it.'
}
