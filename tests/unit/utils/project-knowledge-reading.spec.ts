import { describe, expect, it } from 'vitest'
import {
  KNOWLEDGE_READING,
  KNOWLEDGE_UNREAD_PAGE_NOTE,
  assembleKnowledgeReadingText,
  canReadKnowledgeItemWithModel,
  estimateKnowledgeReadingCost,
  getKnowledgeReadingKind,
  knowledgeReadingRequestSchema,
} from '../../../shared/utils/project-knowledge-reading'

const scan = {
  kind: 'file',
  fileId: 'file-1',
  mediaType: 'application/pdf',
  extractStatus: 'no-text',
  extractor: 'client-unpdf',
} as const

const JPEG = '/9j/4AAQSkZJRg=='

describe('project knowledge reading', () => {
  describe('canReadKnowledgeItemWithModel', () => {
    it.each([
      ['a scanned PDF', {}, true],
      ['an image', { mediaType: 'image/png', extractor: 'text' }, true],
      ['a file a model read before', {
        extractStatus: 'ready',
        extractor: 'transcribed',
      }, true],
      ['a flagged file a model read before', {
        extractStatus: 'flagged',
        extractor: 'transcribed',
      }, true],
      ['a PDF with its own text', { extractStatus: 'ready' }, false],
      ['a PDF that could not be opened', { extractStatus: 'failed' }, false],
      ['a file without an original', { fileId: null }, false],
      ['a file of another type', { mediaType: 'text/plain' }, false],
      ['a note', { kind: 'note' }, false],
    ] as const)('answers for %s', (_label, overrides, expected) => {
      expect(canReadKnowledgeItemWithModel({ ...scan, ...overrides }))
        .toBe(expected)
    })
  })

  it('tells an image from a page', () => {
    expect(getKnowledgeReadingKind({ mediaType: 'image/webp' })).toBe('image')
    expect(getKnowledgeReadingKind({ mediaType: 'application/pdf' }))
      .toBe('page')
    expect(getKnowledgeReadingKind({ mediaType: null })).toBe('page')
  })

  describe('estimateKnowledgeReadingCost', () => {
    it('prices the pages at the prices of the model', () => {
      const cost = estimateKnowledgeReadingCost({
        pages: 10,
        inputPrice: 1,
        outputPrice: 5,
      })

      expect(cost).toBeCloseTo((
        KNOWLEDGE_READING.estimatedInputTokensPerPage * 10
        + KNOWLEDGE_READING.estimatedOutputTokensPerPage * 10 * 5
      ) / 1_000_000)
    })

    it('never guesses a price it does not know', () => {
      expect(estimateKnowledgeReadingCost({
        pages: 10,
        inputPrice: 1,
        outputPrice: null,
      })).toBeNull()
    })
  })

  describe('assembleKnowledgeReadingText', () => {
    it('puts a heading on each page, in page order', () => {
      expect(assembleKnowledgeReadingText({
        kind: 'page',
        totalPages: 2,
        pages: new Map([[2, 'Second'], [1, ' First ']]),
      })).toBe('## Page 1\n\nFirst\n\n## Page 2\n\nSecond')
    })

    it('leaves blank pages out and names pages that were not read', () => {
      expect(assembleKnowledgeReadingText({
        kind: 'page',
        totalPages: 3,
        pages: new Map([[1, 'First'], [2, '']]),
      })).toBe(
        `## Page 1\n\nFirst\n\n## Page 3\n\n${KNOWLEDGE_UNREAD_PAGE_NOTE}`,
      )
    })

    it('is empty when no page has text', () => {
      expect(assembleKnowledgeReadingText({
        kind: 'page',
        totalPages: 2,
        pages: new Map([[1, '']]),
      })).toBe('')
    })

    it('keeps the text of an image as it is', () => {
      expect(assembleKnowledgeReadingText({
        kind: 'image',
        totalPages: 1,
        pages: new Map([[1, 'A cat.\n']]),
      })).toBe('A cat.')
    })
  })

  describe('knowledgeReadingRequestSchema', () => {
    function parse(pages: unknown) {
      return knowledgeReadingRequestSchema
        .safeParse({ modelId: 'model', pages }).success
    }

    it('takes one to four JPEG pages', () => {
      expect(parse([{ page: 1, image: JPEG }])).toBe(true)
      expect(parse([])).toBe(false)
      expect(parse([1, 2, 3, 4, 5].map(page => ({ page, image: JPEG }))))
        .toBe(false)
    })

    it.each([
      ['a URL', 'https://example.com/a.jpg'],
      ['a data URL', `data:image/jpeg;base64,${JPEG}`],
      ['a PNG', 'iVBORw0KGgo='],
      ['a picture over the size cap', `/9j/${
        'A'.repeat(KNOWLEDGE_READING.maxImageBase64Chars)}`],
    ])('refuses %s', (_label, image) => {
      expect(parse([{ page: 1, image }])).toBe(false)
    })

    it('refuses the same page twice', () => {
      expect(parse([{ page: 1, image: JPEG }, { page: 1, image: JPEG }]))
        .toBe(false)
    })
  })
})
