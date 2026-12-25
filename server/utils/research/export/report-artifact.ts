import { ARTIFACT_TITLE_MAX } from '#shared/utils/artifacts'
import type { ResearchReportContent } from './report-content'
import { describeReportOrigin, shortenTitle } from './report-content'

function escapeLabel(text: string): string {
  return text.replace(/\s+/g, ' ').replace(/[\\[\]<>`*_]/g, '\\$&')
}

function escapeUrl(url: string): string {
  return url.replace(/[\s()<>\\]/g, (character) => {
    return `%${character.charCodeAt(0).toString(16).padStart(2, '0')}`
  })
}

/** The report as a Markdown artifact, with its sources as a list at the end. */
export function researchReportToArtifact(
  report: ResearchReportContent,
  createdAt: Date,
): { title: string, content: string } {
  const sources = report.sources.map((source, index) => {
    return `${index + 1}. [${escapeLabel(source.title)}]`
      + `(${escapeUrl(source.url)})`
  })

  const [titleLine = '', ...body] = report.hasTitleHeading
    ? report.text.split('\n')
    : [`# ${escapeLabel(report.title)}`, report.text]

  return {
    title: shortenTitle(report.title, ARTIFACT_TITLE_MAX),
    content: [
      titleLine,
      `*${describeReportOrigin(report, createdAt)}*`,
      body.join('\n').trim(),
      sources.length > 0 ? `## Sources\n\n${sources.join('\n')}` : '',
    ].filter(Boolean).join('\n\n'),
  }
}
