import { describe, expect, it } from 'vitest'
import {
  DRIVE_FILE_PART_TYPE,
  GOOGLE_DRIVE_COPY_LABEL,
  GOOGLE_DRIVE_OFFICE_EXPORTS,
  GOOGLE_DRIVE_TEXT_EXPORTS,
  GOOGLE_DRIVE_FAILURE_REASONS,
  GOOGLE_PICKER_FRAME_SOURCES,
  buildDriveCopyName,
  buildDriveFileLink,
  canPickDriveFileAgain,
  describeDriveFailure,
  driveFilePartFromFile,
  formatDriveGoogleDetail,
  getDriveConversionTarget,
  getDriveRefreshFailureReason,
  readDriveGoogleReason,
  isDriveFilePart,
  isDriveFileReference,
  isDriveFileId,
  isDriveResourceKey,
  isGooglePickerPagePath,
  sanitizeDriveFileName,
  stripOfficeExtension,
  toDriveFilePart,
  withDriveFileParts,
} from '#shared/utils/google-drive'
import { GOOGLE_WORKBOOK_MAP_CHOICE } from '#shared/utils/google-sheets'
import { OFFICE_MEDIA_TYPES } from '#shared/utils/office-files'

const FILE_ID = '1AbCdEfGhIjKlMnOpQrStUvWxYz-_0123456789'

describe('Drive file ids and links', () => {
  it('accepts Drive id characters and nothing else', () => {
    expect(isDriveFileId(FILE_ID)).toBe(true)
    expect(isDriveFileId('short')).toBe(false)
    expect(isDriveFileId(`${FILE_ID}/../x`)).toBe(false)
    expect(isDriveFileId(`${FILE_ID}?alt=media`)).toBe(false)
    expect(isDriveFileId(42)).toBe(false)
    expect(isDriveResourceKey('0-abc_DEF')).toBe(true)
    expect(isDriveResourceKey('a b')).toBe(false)
    expect(isDriveResourceKey('')).toBe(false)
  })

  it('builds the link on the fixed Drive host', () => {
    expect(buildDriveFileLink(FILE_ID)).toBe(
      `https://drive.google.com/open?id=${FILE_ID}`,
    )
  })
})

describe('the data-drive-file part', () => {
  it('carries the id, name, type and a link, never content', () => {
    const part = toDriveFilePart({
      driveFileId: FILE_ID,
      name: 'Budget',
      mimeType: 'text/csv',
    })

    expect(part).toEqual({
      type: DRIVE_FILE_PART_TYPE,
      data: {
        driveFileId: FILE_ID,
        name: 'Budget',
        mimeType: 'text/csv',
        link: `https://drive.google.com/open?id=${FILE_ID}`,
      },
    })
    expect(isDriveFilePart(part)).toBe(true)
  })

  it('tells a trusted part from the name-only share form', () => {
    const shareForm = {
      type: DRIVE_FILE_PART_TYPE,
      data: { driveFileId: '', name: 'Budget', mimeType: '', link: '' },
    }

    expect(isDriveFilePart(shareForm)).toBe(false)
    expect(isDriveFileReference(shareForm)).toBe(true)
    expect(isDriveFileReference({ type: 'text', text: 'x' })).toBe(false)
    expect(isDriveFileReference(null)).toBe(false)
  })

  it('derives the part from a stored Google copy only', () => {
    expect(driveFilePartFromFile({
      name: 'Budget (first tab).csv',
      type: 'text/csv',
      externalSource: 'google',
      externalId: FILE_ID,
    })?.data).toMatchObject({ driveFileId: FILE_ID, mimeType: 'text/csv' })
    expect(driveFilePartFromFile({
      name: 'a.txt',
      type: 'text/plain',
      externalSource: null,
      externalId: null,
    })).toBeNull()
    expect(driveFilePartFromFile({
      name: 'a.txt',
      type: 'text/plain',
      externalSource: 'google',
      externalId: 'not an id',
    })).toBeNull()
  })

  it('puts the reference right after the file part it belongs to', () => {
    const fileParts = [{ type: 'file', url: '/files/a' }, {
      type: 'file',
      url: '/files/b',
    }]
    const parts = withDriveFileParts([
      { name: 'a', type: 'text/plain' },
      {
        name: 'b',
        type: 'text/plain',
        externalSource: 'google',
        externalId: FILE_ID,
      },
    ], fileParts)

    expect(parts.map(part => part.type)).toEqual([
      'file',
      'file',
      DRIVE_FILE_PART_TYPE,
    ])
  })
})

describe('copy names and export choices', () => {
  it('names the first-tab CSV copy of a spreadsheet after its first tab, '
    + 'with no note of its own', () => {
    const choice = GOOGLE_DRIVE_TEXT_EXPORTS[
      'application/vnd.google-apps.spreadsheet'
    ]!

    expect(buildDriveCopyName('Budget', choice)).toBe(
      'Budget (first tab).csv',
    )
    expect(choice.note).toBeUndefined()
  })

  it('names the workbook map of a spreadsheet', () => {
    expect(buildDriveCopyName('Budget', GOOGLE_WORKBOOK_MAP_CHOICE))
      .toBe('Budget (workbook map).md')
  })

  it('exports Docs to Markdown with a plain text fallback', () => {
    expect(GOOGLE_DRIVE_TEXT_EXPORTS['application/vnd.google-apps.document'])
      .toMatchObject({
        mimeType: 'text/markdown',
        extension: 'md',
        fallback: { mimeType: 'text/plain', extension: 'txt' },
      })
    expect(GOOGLE_DRIVE_TEXT_EXPORTS['application/vnd.google-apps.presentation']
      ?.mimeType).toBe('text/plain')
  })

  it('exports Sheets, Docs and Slides as .xlsx, .docx and .pptx', () => {
    expect(GOOGLE_DRIVE_OFFICE_EXPORTS['application/vnd.google-apps.spreadsheet'])
      .toEqual({
        mimeType: OFFICE_MEDIA_TYPES.xlsx,
        extension: 'xlsx',
        officeFormat: 'xlsx',
      })
    expect(GOOGLE_DRIVE_OFFICE_EXPORTS['application/vnd.google-apps.document'])
      .toEqual({
        mimeType: OFFICE_MEDIA_TYPES.docx,
        extension: 'docx',
        officeFormat: 'docx',
      })
    expect(GOOGLE_DRIVE_OFFICE_EXPORTS[
      'application/vnd.google-apps.presentation'
    ]).toEqual({
      mimeType: OFFICE_MEDIA_TYPES.pptx,
      extension: 'pptx',
      officeFormat: 'pptx',
    })
    expect(Object.keys(GOOGLE_DRIVE_OFFICE_EXPORTS).sort())
      .toEqual(Object.keys(GOOGLE_DRIVE_TEXT_EXPORTS).sort())
  })

  it('names an Office copy after its Drive name and extension', () => {
    expect(buildDriveCopyName(
      'Budget',
      GOOGLE_DRIVE_OFFICE_EXPORTS['application/vnd.google-apps.spreadsheet']!,
    )).toBe('Budget.xlsx')
  })

  it('keeps a copy name within 255 characters', () => {
    const name = buildDriveCopyName('x'.repeat(400), {
      extension: 'md',
    })

    expect(name).toHaveLength(255)
    expect(name.endsWith('.md')).toBe(true)
  })

  it('has a plain reason for every failure code', () => {
    for (const reason of Object.values(GOOGLE_DRIVE_FAILURE_REASONS)) {
      expect(reason.length).toBeGreaterThan(10)
    }
  })

  it('states the real limits in the size reasons', () => {
    expect(GOOGLE_DRIVE_FAILURE_REASONS.too_large).toContain('20 MB')
    expect(GOOGLE_DRIVE_FAILURE_REASONS.export_too_large).toContain('10 MB')
  })

  it('does not promise a retention period in the copy label', () => {
    expect(GOOGLE_DRIVE_COPY_LABEL).not.toMatch(/\d/)
  })
})

describe('sanitizeDriveFileName', () => {
  it('turns control characters and separators into single spaces', () => {
    expect(sanitizeDriveFileName('a/b\\c\u0000\n\td‮e.txt'))
      .toBe('a b c d e.txt')
  })

  it('falls back when nothing printable is left', () => {
    expect(sanitizeDriveFileName('\u0000/\\\n')).toBe('Google Drive file')
  })

  it('keeps a short extension when it cuts a long name', () => {
    const name = sanitizeDriveFileName(`${'x'.repeat(400)}.pdf`)

    expect(name).toHaveLength(255)
    expect(name.endsWith('.pdf')).toBe(true)
  })

  it('cleans the base of an export name too', () => {
    expect(buildDriveCopyName('Plan/2026\u0000', { extension: 'md' }))
      .toBe('Plan 2026.md')
  })
})

describe('Picker page and frame sources', () => {
  it('allows only the Picker path, on chat pages only', () => {
    expect(GOOGLE_PICKER_FRAME_SOURCES).toEqual([
      'https://docs.google.com/picker',
      'https://docs.google.com/picker/',
    ])
    expect(isGooglePickerPagePath('/chats/abc')).toBe(true)
    expect(isGooglePickerPagePath('/chats/new?x=1')).toBe(true)
    expect(isGooglePickerPagePath('/shared/abc')).toBe(false)
    expect(isGooglePickerPagePath('/admin/legal')).toBe(false)
    expect(isGooglePickerPagePath('/artifacts/token')).toBe(false)
    expect(isGooglePickerPagePath('/profile/keys')).toBe(false)
  })
})

describe('what Google said about a failed file', () => {
  it('accepts only a short machine string as a reason', () => {
    expect(readDriveGoogleReason('notFound')).toBe('notFound')
    expect(readDriveGoogleReason('appNotAuthorizedToFile'))
      .toBe('appNotAuthorizedToFile')
    expect(readDriveGoogleReason('Quarterly plan')).toBeNull()
    expect(readDriveGoogleReason('a/b')).toBeNull()
    expect(readDriveGoogleReason(`1${'a'.repeat(80)}`)).toBeNull()
    expect(readDriveGoogleReason('1abc')).toBeNull()
    expect(readDriveGoogleReason(null)).toBeNull()
    expect(readDriveGoogleReason(404)).toBeNull()
  })

  it('gives a different sentence to each reason that asks for a '
    + 'different action', () => {
    const sentences = [
      describeDriveFailure('not_found', { reason: 'notFound' }),
      describeDriveFailure('no_access', { reason: 'appNotAuthorizedToFile' }),
      describeDriveFailure('no_access', {
        reason: 'insufficientFilePermissions',
      }),
      describeDriveFailure('no_access', { reason: 'forbidden' }),
    ]

    expect(new Set(sentences).size).toBe(4)
    expect(sentences[3]).toBe(GOOGLE_DRIVE_FAILURE_REASONS.no_access)
  })

  it('does not read a reason named like an object property as a sentence',
    () => {
      for (const reason of [
        'constructor',
        'toString',
        '__proto__',
        'hasOwnProperty',
        'valueOf',
      ]) {
        expect(describeDriveFailure('no_access', { reason }))
          .toBe(GOOGLE_DRIVE_FAILURE_REASONS.no_access)
        expect(describeDriveFailure('not_found', { reason }))
          .toBe(GOOGLE_DRIVE_FAILURE_REASONS.not_found)
      }
    })

  it('keeps the sentence of the code for other codes and no reason', () => {
    expect(describeDriveFailure('too_large', { reason: 'notFound' }))
      .toBe(GOOGLE_DRIVE_FAILURE_REASONS.too_large)
    expect(describeDriveFailure('not_found'))
      .toBe(GOOGLE_DRIVE_FAILURE_REASONS.not_found)
  })

  it('writes the technical code the chip shows', () => {
    expect(formatDriveGoogleDetail({
      stage: 'export',
      status: 404,
      reason: 'notFound',
    })).toBe('Google: notFound, export')
    expect(formatDriveGoogleDetail({
      stage: 'metadata',
      status: 502,
      reason: null,
    })).toBe('Google: HTTP 502, metadata')
    expect(formatDriveGoogleDetail(undefined)).toBeNull()
  })

  it('offers the Picker again only where it can help', () => {
    for (const code of ['not_found', 'no_access', 'rate_limited', 'failed']) {
      expect(canPickDriveFileAgain(code as never)).toBe(true)
    }

    for (const code of [
      'too_large',
      'empty',
      'folder',
      'unsupported_type',
      'storage_full',
      'reauthorize',
      'not_downloadable',
      'export_too_large',
    ]) {
      expect(canPickDriveFileAgain(code as never)).toBe(false)
    }

    expect(canPickDriveFileAgain(undefined)).toBe(true)
  })
})

describe('Google Drive reconnect wording', () => {
  it('names no page the user may not have', () => {
    expect(GOOGLE_DRIVE_FAILURE_REASONS.reauthorize).toBe(
      'Google no longer accepts the connection. Reconnect Google Drive in '
      + 'your Besidka settings.',
    )
    expect(GOOGLE_DRIVE_FAILURE_REASONS.reauthorize)
      .not.toMatch(/Connectors page|API Keys page/)
  })
})

describe('Drive refresh failure reasons', () => {
  it('has a reason for the refresh-only codes', () => {
    expect(getDriveRefreshFailureReason('unknown_version'))
      .toContain('cannot tell whether your copy is current')
    expect(getDriveRefreshFailureReason('deleted')).toContain('in the trash')
    expect(getDriveRefreshFailureReason('not_a_copy'))
      .toContain('not a copy')
  })

  it('falls back to the import reasons for every other code', () => {
    expect(getDriveRefreshFailureReason('too_large'))
      .toBe(GOOGLE_DRIVE_FAILURE_REASONS.too_large)
    expect(getDriveRefreshFailureReason('no_access'))
      .toBe(GOOGLE_DRIVE_FAILURE_REASONS.no_access)
  })
})

describe('getDriveConversionTarget', () => {
  it.each([
    ['xlsx', 'application/vnd.google-apps.spreadsheet'],
    ['docx', 'application/vnd.google-apps.document'],
    ['pptx', 'application/vnd.google-apps.presentation'],
  ] as const)('maps %s to its Google type', (format, mimeType) => {
    expect(getDriveConversionTarget(OFFICE_MEDIA_TYPES[format])).toEqual({
      mimeType,
      officeFormat: format,
    })
  })

  it.each([
    'application/pdf',
    'text/markdown',
    'application/msword',
    'image/png',
  ])('has no Google type for %s', (mediaType) => {
    expect(getDriveConversionTarget(mediaType)).toBeNull()
  })
})

describe('stripOfficeExtension', () => {
  it('drops the matching extension in any case', () => {
    expect(stripOfficeExtension('Plan.xlsx', 'xlsx')).toBe('Plan')
    expect(stripOfficeExtension('Plan v2.DOCX', 'docx')).toBe('Plan v2')
  })

  it('keeps a name with another or no extension', () => {
    expect(stripOfficeExtension('Plan.docx', 'xlsx')).toBe('Plan.docx')
    expect(stripOfficeExtension('Plan', 'xlsx')).toBe('Plan')
  })

  it('keeps a name that is only the extension', () => {
    expect(stripOfficeExtension('.xlsx', 'xlsx')).toBe('.xlsx')
  })
})
