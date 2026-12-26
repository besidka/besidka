import { mountSuspended } from '@nuxt/test-utils/runtime'
import { describe, expect, it } from 'vitest'
import type { UIMessage } from 'ai'
import KnowledgeNotice from '../../../../app/components/Chat/KnowledgeNotice.vue'

function mountNotice(parts: unknown[]) {
  return mountSuspended(KnowledgeNotice, {
    props: {
      message: { id: 'msg-1', role: 'assistant', parts } as UIMessage,
    },
  })
}

describe('Chat/KnowledgeNotice', () => {
  it.each([
    { parts: [{ type: 'text', text: 'Answer' }] },
    { parts: [{ type: 'data-knowledge-notice' }] },
    { parts: [{ type: 'data-knowledge-notice', data: { notice: 'new' } }] },
  ])('renders nothing without a known notice: $parts', async ({ parts }) => {
    const wrapper = await mountNotice(parts)

    expect(wrapper.find('[data-testid="knowledge-notice"]').exists())
      .toBe(false)
  })

  it.each([
    { notice: 'full-does-not-fit', text: 'The project files don\'t fit' },
    { notice: 'included-does-not-fit', text: 'you always include didn\'t fit' },
    { notice: 'media-omitted', text: 'didn\'t get some images or scans' },
    { notice: 'unavailable', text: 'couldn\'t be loaded' },
  ])('says what the message left out: $notice', async ({ notice, text }) => {
    const wrapper = await mountNotice([
      { type: 'data-knowledge-notice', data: { modelName: 'Haiku', notice } },
    ])
    const line = wrapper.get('[data-testid="knowledge-notice"]')

    expect(line.text()).toContain(text)
    expect(line.text()).toContain('Haiku')
  })
})
