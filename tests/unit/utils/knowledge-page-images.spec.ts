import { describe, expect, it } from 'vitest'
import { KNOWLEDGE_READING } from '../../../shared/utils/project-knowledge-reading'
import { fitKnowledgePageSize } from '../../../app/utils/knowledge-page-images'

const EDGE = KNOWLEDGE_READING.maxImageEdge

describe('fitKnowledgePageSize', () => {
  it('makes the longest side of a large picture fit', () => {
    expect(fitKnowledgePageSize({ width: EDGE * 2, height: EDGE }))
      .toEqual({ width: EDGE, height: EDGE / 2, scale: 0.5 })
    expect(fitKnowledgePageSize({ width: EDGE, height: EDGE * 4 }))
      .toEqual({ width: EDGE / 4, height: EDGE, scale: 0.25 })
  })

  it('never makes a small picture bigger', () => {
    expect(fitKnowledgePageSize({ width: 100, height: 50 }))
      .toEqual({ width: 100, height: 50, scale: 1 })
  })

  it('renders a PDF page at full size, because it has no pixels', () => {
    const { height } = fitKnowledgePageSize(
      { width: 595, height: 842 },
      { canEnlarge: true },
    )

    expect(height).toBe(EDGE)
  })

  it('keeps at least one pixel on a very thin picture', () => {
    expect(fitKnowledgePageSize({ width: 1, height: EDGE * 10 }).width)
      .toBe(1)
  })
})
