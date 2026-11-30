import { describe, expect, it } from 'vitest'
import type { UIMessage } from 'ai'
import {
  getOfficeOutputAppName,
  getOfficeOutputFiles,
  isOfficeOutputAnchorHref,
  isOfficeOutputFilePart,
  resolveSandboxFileLinks,
} from '../../../app/utils/office-output-files'
import { DOCUMENT_MEDIA_TYPES } from '#shared/utils/documents'

function filePart(filename: string, mediaType: string, key: string) {
  return {
    type: 'file',
    url: `/files/${key}?generated=1`,
    filename,
    mediaType,
  }
}

function messageOf(
  parts: unknown[],
  role: UIMessage['role'] = 'assistant',
): UIMessage {
  return { id: 'm1', role, parts } as unknown as UIMessage
}

const workbook = filePart(
  'Бюджет 2027.xlsx',
  DOCUMENT_MEDIA_TYPES.xlsx,
  'k-budget',
)
const letter = filePart('letter.docx', DOCUMENT_MEDIA_TYPES.docx, 'k-letter')
const chart = filePart('chart.png', 'image/png', 'k-chart')

describe('office output files', () => {
  it('picks the Office and PDF files of a reply only', () => {
    const message = messageOf([
      { type: 'text', text: 'Done' },
      workbook,
      chart,
      letter,
    ])

    expect(getOfficeOutputFiles(message)).toEqual([
      expect.objectContaining({
        partIndex: 1,
        anchorId: 'office-output-m1-1',
        filename: 'Бюджет 2027.xlsx',
        format: 'xlsx',
      }),
      expect.objectContaining({ partIndex: 3, format: 'docx' }),
    ])
    expect(isOfficeOutputFilePart(message, chart)).toBe(false)
    expect(isOfficeOutputFilePart(message, workbook)).toBe(true)
  })

  it('leaves user attachments and hidden files alone', () => {
    expect(isOfficeOutputFilePart(messageOf([workbook], 'user'), workbook))
      .toBe(false)
    expect(isOfficeOutputFilePart(messageOf([]), {
      type: 'file',
      url: '/files/x',
      mediaType: 'application/x-besidka-hidden-file',
    })).toBe(false)
  })

  it('names the Google app of each format', () => {
    expect(getOfficeOutputAppName('xlsx')).toBe('Google Sheets')
    expect(getOfficeOutputAppName('docx')).toBe('Google Docs')
    expect(getOfficeOutputAppName('pptx')).toBe('Google Slides')
    expect(getOfficeOutputAppName('pdf')).toBe('Google Drive')
  })

  it('recognizes the card anchors only', () => {
    expect(isOfficeOutputAnchorHref('#office-output-m1-1')).toBe(true)
    expect(isOfficeOutputAnchorHref('#section')).toBe(false)
  })
})

describe('resolveSandboxFileLinks', () => {
  const files = getOfficeOutputFiles(messageOf([workbook, letter]))

  it('points a sandbox link at the card of the same file', () => {
    const text = 'Here: [Завантажити виправлений .xlsx]'
      + '(sandbox:/mnt/data/%D0%91%D1%8E%D0%B4%D0%B6%D0%B5%D1%82%202027.xlsx)'

    expect(resolveSandboxFileLinks(text, files))
      .toBe('Here: [Завантажити виправлений .xlsx](#office-output-m1-0)')
  })

  it('matches a file name in another case', () => {
    expect(resolveSandboxFileLinks(
      '[Letter](sandbox:/mnt/data/LETTER.docx)',
      files,
    )).toBe('[Letter](#office-output-m1-1)')
  })

  it('turns a link to an unknown file into its plain label', () => {
    expect(resolveSandboxFileLinks(
      'Get [the zip](sandbox:/mnt/data/all.zip) now',
      files,
    )).toBe('Get the zip now')
  })

  it('leaves text without sandbox links unchanged', () => {
    const text = '[docs](https://example.com) and plain text'

    expect(resolveSandboxFileLinks(text, files)).toBe(text)
  })
})
