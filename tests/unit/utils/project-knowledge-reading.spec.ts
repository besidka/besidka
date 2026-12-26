import { describe, expect, it } from 'vitest'
import {
  KNOWLEDGE_READING,
  KNOWLEDGE_UNREAD_PAGE_NOTE,
  assembleKnowledgeReadingText,
  canReadKnowledgeItemWithModel,
  estimateKnowledgeReadingCost,
  fitKnowledgeReading,
  getKnowledgeReadingKind,
  knowledgeReadingRequestSchema,
} from '../../../shared/utils/project-knowledge-reading'
import { knowledgeTextByteLength } from '../../../shared/utils/project-knowledge-schemas'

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
    it('gives a range at the prices of the model', () => {
      const cost = estimateKnowledgeReadingCost({
        pages: 10,
        inputPrice: 1,
        outputPrice: 5,
      })

      expect(cost?.low).toBeCloseTo(0.072)
      expect(cost?.high).toBeCloseTo(0.202)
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

  describe('fitKnowledgeReading', () => {
    function toBytes(pages: ReadonlyMap<number, string>, totalPages: number) {
      return knowledgeTextByteLength(assembleKnowledgeReadingText({
        kind: 'page',
        totalPages,
        pages,
      }))
    }

    const pages = new Map([1, 2, 3].map(page => [page, 'ж'.repeat(1000)]))

    it('keeps every page that has room', () => {
      const fit = fitKnowledgeReading({
        kind: 'page',
        totalPages: 10,
        pages,
        maxBytes: 100_000,
      })

      expect(fit.pages).toEqual(pages)
      expect(fit.nextPages).toBe(KNOWLEDGE_READING.pagesPerRequest)
    })

    it('asks for fewer pages when the room gets small', () => {
      const { nextPages } = fitKnowledgeReading({
        kind: 'page',
        totalPages: 10,
        pages,
        maxBytes: toBytes(pages, 10) + 4500,
      })

      expect(nextPages).toBe(2)
    })

    it('leaves out the last pages and stays under the limit', () => {
      const maxBytes = toBytes(pages, 10) - 1
      const fit = fitKnowledgeReading({
        kind: 'page',
        totalPages: 10,
        pages,
        maxBytes,
      })

      expect([...fit.pages.keys()]).toEqual([1, 2])
      expect(fit.nextPages).toBe(0)
      expect(toBytes(fit.pages, 10)).toBeLessThanOrEqual(maxBytes)
    })

    it('reads on after blank pages', () => {
      expect(fitKnowledgeReading({
        kind: 'page',
        totalPages: 10,
        pages: new Map([[1, '']]),
        maxBytes: 5000,
      }).nextPages).toBe(KNOWLEDGE_READING.pagesPerRequest)
    })

    it('has no room in a full project', () => {
      expect(fitKnowledgeReading({
        kind: 'image',
        totalPages: 1,
        pages: new Map(),
        maxBytes: 10,
      }).nextPages).toBe(0)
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
