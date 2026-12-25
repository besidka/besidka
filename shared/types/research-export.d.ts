import type { ArtifactKind } from '#shared/utils/artifacts'

export type ResearchExportTarget = 'pdf' | 'docx' | 'artifact'

/** The copy of a report that an export made, or found from an earlier one. */
export type ResearchExportResponse
  = | {
    target: 'pdf' | 'docx'
    documentId: string
    title: string
  }
  | {
    target: 'artifact'
    artifactId: string
    kind: ArtifactKind
    title: string
    version: number
  }
