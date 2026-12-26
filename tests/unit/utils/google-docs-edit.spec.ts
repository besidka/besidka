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

  it.each([
    ['an image', 'Text ![](https://example.com/a.png)', 'image'],
    ['a reference image', '![a][b]\n\n[b]: https://example.com/a.png', 'image'],
    ['an HTML image', '<img src="https://example.com/a.png">', 'HTML'],
    ['an HTML comment', 'Text <!-- note -->', 'HTML'],
    ['a script link', '[a](javascript:alert)', 'link'],
    ['a data link', '[a]: data:text/html,x', 'link'],
  ])('refuses %s in the full replace content and on its card',
    (_label, content, message) => {
      const result = validateDocsReplaceContent(content)

      expect(result.ok).toBe(false)
      expect(!result.ok && result.message).toContain(message)
      expect(readDocsApprovalView(
        GOOGLE_DOCS_REPLACE_TOOL_NAME,
        { fileId: 'f', content },
      )).toBeNull()
    })

  it('accepts plain Markdown with web and mail links', () => {
    const content = '# Plan\n\n- 1 < 2\n- [site](https://example.com)\n'
      + '- [mail](mailto:a@example.com)\n\n| a | b |\n| - | - |\n| 1 | 2 |'

    expect(validateDocsReplaceContent(content))
      .toEqual({ ok: true, value: content })
  })

  describe('text the approval card would not show', () => {
    const selectors = Array.from('hidden', (character) => {
      return String.fromCodePoint(0xFE00 + character.charCodeAt(0) % 16)
    }).join('')

    it.each([
      ['Unicode tags', `ok${String.fromCodePoint(0xE0041, 0xE0042)}`],
      ['variation selectors', `Looks good${selectors}`],
      ['one selector after a letter', 'a\uFE0F'],
      ['two selectors after an emoji', '\u2764\uFE0F\uFE0F'],
      ['supplementary selectors', `a${String.fromCodePoint(0xE0100)}`],
      ['a blank braille pattern', 'a\u2800b'],
      ['a soft hyphen', 'so\u00ADft'],
      ['a Hangul filler', 'a\u3164b'],
      ['a musical format character', `a${String.fromCodePoint(0x1D173)}`],
      ['a shorthand format character', `a${String.fromCodePoint(0x1BCA0)}`],
      ['an unassigned ignorable', 'a\u2065b'],
    ])('refuses new text with %s, in every Docs tool', (_label, text) => {
      expect(validateDocsEditChanges([
        { type: 'insert_after', anchor: 'Intro', text },
      ]).ok).toBe(false)
      expect(validateDocsEditChanges([
        { type: 'replace', find: 'Intro', replaceWith: text },
      ]).ok).toBe(false)
      expect(validateDocsReplaceContent(text).ok).toBe(false)
    })

    it('takes a normal emoji', () => {
      const text = 'Done \u2764\uFE0F 1\uFE0F\u20E3 \u{1F600}'

      expect(validateDocsEditChanges([
        { type: 'insert_after', anchor: 'Intro', text },
      ]).ok).toBe(true)
      expect(validateDocsReplaceContent(text).ok).toBe(true)
    })

    it('takes a quoted text that already holds one', () => {
      expect(validateDocsEditChanges([
        { type: 'replace', find: 'so\u00ADft', replaceWith: 'soft' },
      ]).ok).toBe(true)
    })
  })

  it('marks the card of a shared Doc, and only that one', () => {
    const input = { fileId: 'f', changes: [{ type: 'delete', find: 'x' }] }

    expect(readDocsApprovalView('google__docs_suggest_shared', input))
      .toMatchObject({ kind: 'docs-edit', isShared: true })
    expect(readDocsApprovalView(GOOGLE_DOCS_EDIT_TOOL_NAME, input))
      .toMatchObject({ kind: 'docs-edit', isShared: false })
  })

  it('reads a card view only for the in-place Docs tools', () => {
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
