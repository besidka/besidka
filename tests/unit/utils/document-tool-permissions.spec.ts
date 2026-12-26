import { describe, expect, it } from 'vitest'
import {
  buildBlockedDocumentToolsLine,
  getDocumentAlwaysAllowWarning,
  getDocumentPermissionDescription,
} from '#shared/utils/document-tool-permissions'

describe('buildBlockedDocumentToolsLine', () => {
  it('is empty while nothing is Blocked', () => {
    expect(buildBlockedDocumentToolsLine([])).toBe('')
  })

  it.each([
    'native__write_documents',
    'native__write_artifacts',
  ] as const)('forbids another way to make the file for %s', (name) => {
    const line = buildBlockedDocumentToolsLine([name])

    expect(line).toContain('set to Blocked in Chat tool permissions')
    expect(line).toContain('Run code or a skill script')
  })

  it('names the file types, so a PDF counts as a document', () => {
    expect(buildBlockedDocumentToolsLine(['native__write_documents']))
      .toContain('PDF, Word, PowerPoint and Excel files')
  })

  it('says nothing about Run code when only reading is Blocked', () => {
    const line = buildBlockedDocumentToolsLine(['native__read_documents'])

    expect(line).toContain('reading documents')
    expect(line).not.toContain('Run code')
  })
})

describe('getDocumentPermissionDescription', () => {
  it.each(['blocked', 'ask'] as const)(
    'says that Run code has its own setting in mode %s',
    (mode) => {
      expect(getDocumentPermissionDescription('native__write_documents', {
        mode,
        isDefault: false,
      })).toContain('follows the Run code setting')
    },
  )
})

describe('getDocumentAlwaysAllowWarning', () => {
  it('names only the settings it is about', () => {
    expect(getDocumentAlwaysAllowWarning(['native__write_documents']))
      .toContain('change documents without asking')
    expect(getDocumentAlwaysAllowWarning([
      'native__read_documents',
      'native__write_documents',
      'native__write_artifacts',
    ])).toContain('change documents and artifacts without asking')
    expect(getDocumentAlwaysAllowWarning(['native__read_documents'])).toBe('')
  })
})
