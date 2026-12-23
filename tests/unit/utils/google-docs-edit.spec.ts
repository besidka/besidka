import { describe, expect, it } from 'vitest'
import {
  GOOGLE_DOCS_EDIT_MAX_CHANGES,
  GOOGLE_DOCS_EDIT_TOOL_NAME,
  GOOGLE_DOCS_REPLACE_MAX_UNITS,
  GOOGLE_DOCS_REPLACE_TOOL_NAME,
  readDocsApprovalView,
  validateDocsEditChanges,
  validateDocsReplaceContent,
} from '#shared/utils/google-docs-edit'
import {
  GOOGLE_TOOL_PROPERTIES,
  isGoogleWriteToolName,
} from '#shared/utils/google-tool-approvals'
import {
  findGoogleCatalogTool,
  isGoogleToolAlwaysAllowable,
} from '#shared/utils/google-tool-catalog'

describe('google-docs-edit', () => {
  it('accepts the three change types and normalizes line breaks', () => {
    const result = validateDocsEditChanges([
      { type: 'replace', find: 'a', replaceWith: 'b\r\nc' },
      { type: 'insert_after', anchor: 'a', text: 'new\n\n' },
      { type: 'delete', find: 'gone' },
    ])

    expect(result).toEqual({
      ok: true,
      value: [
        { type: 'replace', find: 'a', replaceWith: 'b\nc', all: false },
        { type: 'insert_after', anchor: 'a', text: 'new' },
        { type: 'delete', find: 'gone' },
      ],
    })
  })

  it.each([
    [[], 'at least one change'],
    [
      Array.from({ length: GOOGLE_DOCS_EDIT_MAX_CHANGES + 1 }, () => ({
        type: 'delete',
        find: 'x',
      })),
      'at most',
    ],
    [[{ type: 'delete', find: 'two\nlines' }], 'Change 1: '],
    [[{ type: 'replace', find: 'same', replaceWith: 'same' }], 'must change'],
    [[{ type: 'insert_after', anchor: 'a', text: '  ' }], 'cannot be empty'],
    [[{ type: 'delete', find: 'zero​width' }], 'invisible'],
  ])('refuses %j', (changes, message) => {
    const result = validateDocsEditChanges(changes)

    expect(result.ok).toBe(false)
    expect(!result.ok && result.message).toContain(message)
  })

  it('caps the full replace content', () => {
    expect(validateDocsReplaceContent('x'.repeat(GOOGLE_DOCS_REPLACE_MAX_UNITS)))
      .toMatchObject({ ok: true })
    expect(
      validateDocsReplaceContent('x'.repeat(GOOGLE_DOCS_REPLACE_MAX_UNITS + 1)),
    ).toMatchObject({ ok: false })
    expect(validateDocsReplaceContent('\n \n')).toMatchObject({ ok: false })
  })

  it('reads a card view only for the two Docs tools', () => {
    const input = { fileId: 'f', changes: [{ type: 'delete', find: 'x' }] }

    expect(readDocsApprovalView(GOOGLE_DOCS_EDIT_TOOL_NAME, input))
      .toMatchObject({ kind: 'docs-edit' })
    expect(readDocsApprovalView(
      GOOGLE_DOCS_REPLACE_TOOL_NAME,
      { fileId: 'f', content: 'New' },
    )).toMatchObject({ kind: 'docs-replace' })
    expect(readDocsApprovalView('google__drive_save_file', input)).toBeNull()
    expect(readDocsApprovalView(GOOGLE_DOCS_EDIT_TOOL_NAME, { changes: [] }))
      .toBeNull()
  })

  it('takes Always allow for both tools only on the own client', () => {
    for (const name of [
      GOOGLE_DOCS_EDIT_TOOL_NAME,
      GOOGLE_DOCS_REPLACE_TOOL_NAME,
    ]) {
      expect(isGoogleWriteToolName(name)).toBe(true)
      expect(GOOGLE_TOOL_PROPERTIES[name]?.returnsGoogleContent).toBe(false)
      expect(findGoogleCatalogTool(name)).toMatchObject({
        kind: 'write',
        client: 'besidka',
        flag: 'google.docs-edit',
      })
      expect(isGoogleToolAlwaysAllowable(name)).toBe(false)
      expect(isGoogleToolAlwaysAllowable(name, 'besidka')).toBe(false)
      expect(isGoogleToolAlwaysAllowable(name, 'byo')).toBe(true)
    }
  })
})
