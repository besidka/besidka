import type { UIMessage } from 'ai'
import type { ResearchMetadata } from '#shared/types/research.d'

const HEADING = /^#{1,6}[ \t]+(.+?)[ \t]*#*$/m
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

/** Plain text of a heading, without the Markdown signs of emphasis. */
function toPlainTitle(markdown: string): string {
  return markdown
    .replace(/\[([^\]]*)\]\([^)]*\)/g, '$1')
    .replace(/\\(?=[^\w\s])/g, '')
    .replace(/[*_`~]/g, '')
    .replace(/\s+/g, ' ')
    .trim()
}

/**
 * Reads a finished report from the parts of its chat message, for both
 * engines. Returns null for a message that is not a research report.
 */
export function readResearchReport(
  parts: UIMessage['parts'],
): ResearchReportContent | null {
  const metadataPart = parts.find(part => part.type === 'data-research')
  const text = parts
    .flatMap(part => part.type === 'text' ? [part.text] : [])
    .join('\n\n')
    .trim()

  if (!metadataPart || !text) {
    return null
  }

  const heading = HEADING.exec(text)
  const title = heading ? toPlainTitle(heading[1]!) : ''

  return {
    title: title || FALLBACK_TITLE,
    hasTitleHeading: Boolean(title) && heading!.index === 0,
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
