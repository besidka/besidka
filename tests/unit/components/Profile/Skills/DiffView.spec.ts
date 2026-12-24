import { mountSuspended } from '@nuxt/test-utils/runtime'
import { enableAutoUnmount } from '@vue/test-utils'
import { afterEach, describe, expect, it } from 'vitest'
import DiffView from '../../../../../app/components/Profile/Skills/DiffView.vue'
import type { SkillFileDiff } from '../../../../../shared/utils/skills/diff'

enableAutoUnmount(afterEach)

function testId(id: string) {
  return `[data-testid="${id}"]`
}

const files: SkillFileDiff[] = [{
  path: 'SKILL.md',
  status: 'modified',
  added: 1,
  removed: 1,
  truncated: false,
  lines: [
    { kind: 'gap', text: '4 unchanged lines' },
    { kind: 'remove', text: 'old line' },
    { kind: 'add', text: 'new line' },
    { kind: 'context', text: 'same' },
  ],
}]

describe('Profile/Skills/DiffView', () => {
  it('shows + and - markers with text labels, not color alone', async () => {
    const wrapper = await mountSuspended(DiffView, {
      props: { files, added: 1, removed: 1 },
    })
    const added = wrapper.get(testId('skill-diff-line-add'))
    const removed = wrapper.get(testId('skill-diff-line-remove'))

    expect(added.text()).toContain('+')
    expect(added.text()).toContain('Added:')
    expect(removed.text()).toContain('-')
    expect(removed.text()).toContain('Removed:')
  })

  it('summarizes the change and shows the file status', async () => {
    const wrapper = await mountSuspended(DiffView, {
      props: { files, added: 1, removed: 1 },
    })

    expect(wrapper.get(testId('skill-diff-summary')).text())
      .toBe('1 file changed: 1 line added, 1 line removed.')
    expect(wrapper.get(testId('skill-diff-file')).text()).toContain('Changed')
    expect(wrapper.get(testId('skill-diff-file')).text()).toContain('+1 -1')
  })

  it('shows the text a flag emoji hides', async () => {
    const hidden = [...'ignore'].map((character) => {
      return String.fromCodePoint(0xE0000 + character.charCodeAt(0))
    }).join('')
    const wrapper = await mountSuspended(DiffView, {
      props: {
        files: [{
          ...files[0]!,
          lines: [{
            kind: 'add',
            text: `Nice \u{1F3F4}${hidden}\u{E007F} skill`,
          }],
        }],
        added: 1,
        removed: 0,
      },
    })

    expect(wrapper.get(testId('skill-diff-line-add')).text())
      .toContain('⟨hidden text: «ignore»⟩')
  })

  it('says so when nothing changed', async () => {
    const wrapper = await mountSuspended(DiffView, {
      props: { files: [], added: 0, removed: 0 },
    })

    expect(wrapper.get(testId('skill-diff-summary')).text())
      .toBe('No file changes.')
  })

  it('tells the user when the diff was capped and lists what was skipped', async () => {
    const wrapper = await mountSuspended(DiffView, {
      props: {
        files,
        added: 1,
        removed: 1,
        truncated: true,
        skipped: [{ path: 'references/big.md', status: 'modified' }],
      },
    })

    expect(wrapper.get(testId('skill-diff-truncated')).text())
      .toContain('references/big.md')
    expect(wrapper.get(testId('skill-diff-truncated')).text())
      .toContain('2000 lines')
  })

  it('offers the whole new text of every file it does not show whole', async () => {
    const wrapper = await mountSuspended(DiffView, {
      props: {
        files: [
          files[0]!,
          { ...files[0]!, path: 'cut.md', truncated: true, lines: [] },
          { ...files[0]!, path: 'gone.md', status: 'removed', truncated: true },
        ],
        added: 1,
        removed: 1,
        truncated: true,
        skipped: [{ path: 'references/big.md', status: 'added' }],
        fullTextSource: { skillId: 'SkillPublicId01', version: 4 },
      },
      global: {
        stubs: {
          ProfileSkillsFileText: {
            props: ['skillId', 'path', 'version'],
            template: '<p data-testid="file-text">{{ path }} v{{ version }}</p>',
          },
        },
      },
    })
    const toggles = wrapper.findAll(testId('skill-diff-full-text-toggle'))

    expect(toggles.map(toggle => toggle.text())).toEqual([
      'Show the whole new text of cut.md',
      'Show the whole new text of references/big.md',
    ])

    await toggles[1]!.trigger('click')

    expect(wrapper.get(testId('file-text')).text())
      .toBe('references/big.md v4')
    expect(toggles[1]!.attributes('aria-expanded')).toBe('true')
  })

  it('shows hidden characters in a diff line as code points', async () => {
    const wrapper = await mountSuspended(DiffView, {
      props: {
        files: [{
          ...files[0]!,
          lines: [{ kind: 'add', text: 'a‮b' }],
        }],
        added: 1,
        removed: 0,
      },
    })

    expect(wrapper.get(testId('skill-diff-line-add')).text())
      .toContain('a⟨U+202E⟩b')
  })
})
