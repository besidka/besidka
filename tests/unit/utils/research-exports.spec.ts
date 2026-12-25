import { describe, expect, it } from 'vitest'
import type { ChatContextItem } from '#shared/types/chat-context.d'
import { isDataArtifactPart } from '#shared/utils/artifacts'
import { isDataDocumentPart } from '#shared/utils/documents'
import { listResearchExports } from '../../../app/utils/research-exports'

function createItem(
  id: string,
  meta: ChatContextItem['meta'],
  messageId = 'report-1',
): ChatContextItem {
  return {
    id,
    sectionId: 'artifacts',
    kind: 'artifact',
    title: 'Plan',
    messageId,
    meta,
  }
}

describe('listResearchExports', () => {
  it('keeps the newest copy of the report for each target', () => {
    const copies = listResearchExports([
      createItem('1', { documentId: 'pdf-1', documentFormat: 'pdf' }),
      createItem('2', { documentId: 'pdf-2', documentFormat: 'pdf' }),
      createItem('3', {
        artifactId: 'artifact-1',
        artifactKind: 'markdown',
        version: 2,
      }),
      createItem(
        '4',
        { documentId: 'docx-1', documentFormat: 'docx' },
        'report-2',
      ),
      createItem('5', { url: 'https://example.com' }),
    ], 'report-1')

    expect(Object.keys(copies).sort()).toEqual(['artifact', 'pdf'])
    expect(copies.pdf!.data).toMatchObject({ documentId: 'pdf-2' })
    expect(copies.artifact!.data).toMatchObject({
      artifactId: 'artifact-1',
      version: 2,
    })
    expect(isDataArtifactPart(copies.artifact)).toBe(true)
    expect(isDataDocumentPart(copies.pdf)).toBe(true)
  })
})
