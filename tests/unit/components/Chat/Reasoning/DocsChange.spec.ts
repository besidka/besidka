import { mountSuspended } from '@nuxt/test-utils/runtime'
import { describe, expect, it } from 'vitest'
import DocsChange from '../../../../../app/components/Chat/Reasoning/DocsChange.vue'
import {
  GOOGLE_DOCS_REPLACE_LOSSES,
  readDocsEditApprovalView,
  readDocsReplaceApprovalView,
} from '#shared/utils/google-docs-edit'

function testId(name: string): string {
  return `[data-testid="reasoning-approval-step-docs-change-${name}"]`
}

describe('Chat/Reasoning/DocsChange', () => {
  it('shows each suggested change with its old and new text', async () => {
    const view = readDocsEditApprovalView({
      fileId: 'f_1',
      changes: [
        { type: 'replace', find: 'old words', replaceWith: 'new words' },
        { type: 'insert_after', anchor: 'Intro', text: 'Added paragraph' },
        { type: 'delete', find: 'Remove me' },
      ],
    }, null)

    expect(view).not.toBeNull()

    const wrapper = await mountSuspended(DocsChange, { props: { view: view! } })
    const items = wrapper.findAll(testId('item'))

    expect(items).toHaveLength(3)
    expect(items[0]!.text()).toContain('1. Replace')
    expect(items[0]!.get(testId('before')).text()).toBe('old words')
    expect(items[0]!.get(testId('after')).text()).toBe('new words')
    expect(items[1]!.text()).toContain('Add a paragraph after')
    expect(items[2]!.find(testId('after')).exists()).toBe(false)
    expect(wrapper.get(testId('note')).text()).toContain('suggestions')
    expect(wrapper.find(testId('shared')).exists()).toBe(false)
  })

  it('says that other people see suggestions in a shared Doc', async () => {
    const view = readDocsEditApprovalView({
      fileId: 'f_1',
      changes: [{ type: 'replace', find: 'old', replaceWith: 'new' }],
    }, null, true)

    const wrapper = await mountSuspended(DocsChange, { props: { view: view! } })
    const shared = wrapper.get(testId('shared')).text()

    expect(shared).toContain('Other people will see these suggestions')
    expect(shared).toContain('Google may email the owner')
    expect(wrapper.find(testId('note')).exists()).toBe(false)
  })

  it('shows the full new content and every loss of a replace', async () => {
    const view = readDocsReplaceApprovalView({
      fileId: 'f_1',
      content: '# Title\nBody',
    }, null)

    const wrapper = await mountSuspended(DocsChange, { props: { view: view! } })

    expect(wrapper.get(testId('content')).text()).toBe('# Title\nBody')
    expect(wrapper.text()).toContain('2 lines')
    expect(wrapper.findAll(`${testId('losses')} li`))
      .toHaveLength(GOOGLE_DOCS_REPLACE_LOSSES.length)
  })
})
