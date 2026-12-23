import { describe, expect, it } from 'vitest'
import {
  TOOL_APPROVAL_PREVIEW_MAX_LENGTH,
} from '#shared/utils/tool-approval-policy'
import {
  buildSkillUpdatePreview,
  fitsSkillUpdatePreview,
} from '~~/server/utils/besidka-tools/skill-update-preview'

describe('buildSkillUpdatePreview', () => {
  it('lists every change and the command in order', () => {
    expect(buildSkillUpdatePreview({
      changes: [
        { op: 'put', path: 'SKILL.md', content: 'Line 1\nLine 2' },
        { op: 'delete', path: 'old.md' },
        { op: 'rename', from: 'a.md', to: 'b.md' },
      ],
      command: 'review',
    })).toBe([
      '1 of 4. New text of SKILL.md:\n\nLine 1\nLine 2',
      '2 of 4. Delete old.md',
      '3 of 4. Rename a.md to b.md',
      '4 of 4. New command: review',
    ].join('\n\n'))
  })

  it('writes hidden characters as codes, except inside an emoji', () => {
    const content = 'Safe\u200B text\u202E 👩‍💻 ❤️ \u{E0041}'

    expect(buildSkillUpdatePreview({
      changes: [{ op: 'put', path: 'SKILL.md', content }],
    })).toBe('New text of SKILL.md:\n\nSafe[U+200B] text[U+202E] 👩‍💻 ❤️ '
      + '[U+E0041]')
  })

  it('writes a run of joiners after an emoji as codes', () => {
    const content = '❤\uFE0F\uFE0F\uFE0F 👩\u200D\u200D💻'

    expect(buildSkillUpdatePreview({
      changes: [{ op: 'put', path: 'a.md', content }],
    })).toBe('New text of a.md:\n\n❤\uFE0F[U+FE0F][U+FE0F] '
      + '👩\u200D[U+200D]💻')
  })

  it('shows a removed command', () => {
    expect(buildSkillUpdatePreview({ command: null }))
      .toBe('Remove the command')
  })

  it('is empty for a call that changes nothing', () => {
    expect(buildSkillUpdatePreview({})).toBeNull()
    expect(buildSkillUpdatePreview(null)).toBeNull()
  })

  it('says that a text over the limit goes on', () => {
    const input = {
      changes: [{
        op: 'put',
        path: 'SKILL.md',
        content: 'x'.repeat(TOOL_APPROVAL_PREVIEW_MAX_LENGTH),
      }],
    }
    const preview = buildSkillUpdatePreview(input)!

    expect(fitsSkillUpdatePreview(input)).toBe(false)
    expect(preview).toHaveLength(TOOL_APPROVAL_PREVIEW_MAX_LENGTH)
    expect(preview).toContain('The text goes on.')
  })
})
