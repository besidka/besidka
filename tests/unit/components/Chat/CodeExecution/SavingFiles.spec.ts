import { mountSuspended } from '@nuxt/test-utils/runtime'
import { enableAutoUnmount } from '@vue/test-utils'
import { afterEach, describe, expect, it } from 'vitest'
import type { UIMessage } from 'ai'
import SavingFiles from '../../../../../app/components/Chat/CodeExecution/SavingFiles.vue'

enableAutoUnmount(afterEach)

function messageOf(count: number): UIMessage {
  return {
    id: 'm1',
    role: 'assistant',
    parts: [
      { type: 'text', text: 'Here are the files.' },
      {
        type: 'data-code-execution-saving',
        id: 'code-execution-saving-1',
        data: { count },
      },
    ],
  } as unknown as UIMessage
}

describe('Chat/CodeExecution/SavingFiles', () => {
  it('shows how many files are still being saved', async () => {
    const wrapper = await mountSuspended(SavingFiles, {
      props: { message: messageOf(3) },
    })
    const card = wrapper.get('[data-testid="code-execution-saving"]')

    expect(card.attributes('role')).toBe('status')
    expect(wrapper.get('[data-testid="code-execution-saving-title"]').text())
      .toBe('Saving 3 files from Run code')
    expect(card.text()).toContain('They will appear in this reply in a moment')
    expect(card.classes()).toContain('[.chat-office-output-files+&]:mt-2')
  })

  it('names a single file in the singular', async () => {
    const wrapper = await mountSuspended(SavingFiles, {
      props: { message: messageOf(1) },
    })

    expect(wrapper.get('[data-testid="code-execution-saving-title"]').text())
      .toBe('Saving 1 file from Run code')
    expect(wrapper.text()).toContain('It will appear in this reply')
  })

  it('renders nothing once the files are saved', async () => {
    const wrapper = await mountSuspended(SavingFiles, {
      props: { message: messageOf(0) },
    })

    expect(wrapper.find('[data-testid="code-execution-saving"]').exists())
      .toBe(false)
  })
})
