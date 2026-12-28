import type { ArtifactKind } from '#shared/utils/artifacts'
import type { DocumentFormat } from '#shared/utils/documents'
import type { SpaceShareKind } from '#shared/utils/space-sharing'
import { DOCUMENT_FORMAT_LIBRARY_LABELS } from '#shared/utils/documents'
import {
  ARTIFACT_KIND_ICONS,
  ARTIFACT_KIND_LABELS,
} from '~/utils/artifact-parts'
import { DOCUMENT_FORMAT_ICONS } from '~/utils/document-ui'

type SpaceItemFormat = ArtifactKind | DocumentFormat | null

/** The same icon as in the library of the author. */
export function getSpaceItemIcon(
  kind: SpaceShareKind,
  format: SpaceItemFormat,
): string {
  if (kind === 'chat') {
    return 'lucide:message-circle'
  }

  return kind === 'artifact'
    ? ARTIFACT_KIND_ICONS[format as ArtifactKind] ?? 'lucide:app-window'
    : DOCUMENT_FORMAT_ICONS[format as DocumentFormat] ?? 'lucide:file'
}

export function getSpaceItemLabel(
  kind: SpaceShareKind,
  format: SpaceItemFormat,
): string {
  if (kind === 'chat') {
    return 'Chat'
  }

  return kind === 'artifact'
    ? ARTIFACT_KIND_LABELS[format as ArtifactKind] ?? 'Artifact'
    : DOCUMENT_FORMAT_LIBRARY_LABELS[format as DocumentFormat] ?? 'Document'
}
