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

  it('drops the bang of an image-style link', () => {
    expect(resolveSandboxFileLinks(
      '![Chart](sandbox:/mnt/data/chart.png) and '
      + '![Letter](sandbox:/mnt/data/letter.docx)',
      files,
    )).toBe('Chart and [Letter](#office-output-m1-1)')
  })

  it('leaves sandbox links in fenced and inline code alone', () => {
    const text = [
      'Use `[x](sandbox:/mnt/data/letter.docx)` as is.',
      '',
      '```md',
      '[x](sandbox:/mnt/data/letter.docx)',
      '```',
      '',
      '~~~',
      '![x](sandbox:/mnt/data/letter.docx)',
      '~~~',
      '',
      '[real](sandbox:/mnt/data/letter.docx)',
    ].join('\n')

    expect(resolveSandboxFileLinks(text, files)).toBe(
      text.replace(
        '[real](sandbox:/mnt/data/letter.docx)',
        '[real](#office-output-m1-1)',
      ),
    )
  })

  it('treats an unclosed fence as code to the end', () => {
    const text = '```\n[x](sandbox:/mnt/data/letter.docx)'

    expect(resolveSandboxFileLinks(text, files)).toBe(text)
  })

  it('accepts angle-bracket paths with spaces and parentheses', () => {
    const spaced = getOfficeOutputFiles(messageOf([
      filePart('My Report (1).xlsx', DOCUMENT_MEDIA_TYPES.xlsx, 'k-spaced'),
    ]))

    expect(resolveSandboxFileLinks(
      '[x](<sandbox:/mnt/data/My Report (1).xlsx>)',
      spaced,
    )).toBe('[x](#office-output-m1-0)')
    expect(resolveSandboxFileLinks(
      'Here: <sandbox:/mnt/data/My Report (1).xlsx>',
      spaced,
    )).toBe('Here: [My Report (1).xlsx](#office-output-m1-0)')
    expect(resolveSandboxFileLinks(
      '<sandbox:/mnt/data/other file.xlsx>',
      spaced,
    )).toBe('other file.xlsx')
  })

  it('matches a name in another Unicode form', () => {
    const decomposed = getOfficeOutputFiles(messageOf([
      filePart('Café.xlsx'.normalize('NFD'), DOCUMENT_MEDIA_TYPES.xlsx, 'k'),
    ]))

    expect(resolveSandboxFileLinks(
      `[x](sandbox:/mnt/data/${encodeURIComponent('Café.xlsx')})`,
      decomposed,
    )).toBe('[x](#office-output-m1-0)')
  })

  it('maps duplicate names in order, across parts too', () => {
    const duplicates = getOfficeOutputFiles(messageOf([
      filePart('out.xlsx', DOCUMENT_MEDIA_TYPES.xlsx, 'k1'),
      filePart('out.xlsx', DOCUMENT_MEDIA_TYPES.xlsx, 'k2'),
    ]))
    const text = '[a](sandbox:/mnt/data/out.xlsx) '
      + '[b](sandbox:/mnt/data/out.xlsx)'

    expect(resolveSandboxFileLinks(text, duplicates)).toBe(
      '[a](#office-output-m1-0) [b](#office-output-m1-1)',
    )
    expect(resolveSandboxFileLinks(
      '[c](sandbox:/mnt/data/out.xlsx)',
      duplicates,
      [text],
    )).toBe('[c](#office-output-m1-1)')
  })

  it('reads the files of a reply once per parts array and count', () => {
    const message = messageOf([workbook])

    expect(getOfficeOutputFiles(message)).toBe(getOfficeOutputFiles(message))

    message.parts.push(letter as never)

    expect(getOfficeOutputFiles(message)).toHaveLength(2)
  })

  it('leaves text without sandbox links unchanged', () => {
    const text = '[docs](https://example.com) and plain text'

    expect(resolveSandboxFileLinks(text, files)).toBe(text)
  })

  it('treats bare Anthropic and OpenAI output paths as sandbox links', () => {
    expect(resolveSandboxFileLinks(
      '[Letter](/files/output/letter.docx), [PDF](/files/output/a.pdf) '
      + 'and [Sheet](</mnt/data/Budget 2027.xlsx>)',
      files,
    )).toBe('[Letter](#office-output-m1-1), PDF and Sheet')
  })

  it('leaves real Besidka file links alone', () => {
    const text = '[Chart](/files/0b7a.png?generated=1)'

    expect(resolveSandboxFileLinks(text, files)).toBe(text)
  })
})
