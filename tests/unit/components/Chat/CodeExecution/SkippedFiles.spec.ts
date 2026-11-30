import { mountSuspended } from '@nuxt/test-utils/runtime'
import { enableAutoUnmount } from '@vue/test-utils'
import { afterEach, describe, expect, it } from 'vitest'
import type { UIMessage } from 'ai'
import SkippedFiles from '../../../../../app/components/Chat/CodeExecution/SkippedFiles.vue'

enableAutoUnmount(afterEach)

function messageOf(parts: unknown[]): UIMessage {
  return { id: 'm1', role: 'assistant', parts } as unknown as UIMessage
}

function filesPart(skipped: { filename: string, reason: string }[]) {
  return {
    type: 'data-code-execution-files',
    data: { savedCount: 1, skipped },
  }
}

describe('Chat/CodeExecution/SkippedFiles', () => {
  it('renders nothing when every file was saved', async () => {
    const wrapper = await mountSuspended(SkippedFiles, {
      props: { message: messageOf([filesPart([])]) },
    })

    expect(wrapper.find('[data-testid="code-execution-skipped"]').exists())
      .toBe(false)
  })

  it('lists each skipped file with its reason behind a short summary',
    async () => {
      const wrapper = await mountSuspended(SkippedFiles, {
        props: {
          message: messageOf([
            { type: 'text', text: 'Here are the files.' },
            filesPart([
              { filename: 'big.csv', reason: 'too-large' },
              { filename: 'run.sh', reason: 'type-not-allowed' },
            ]),
          ]),
        },
      })
      const note = wrapper.get('[data-testid="code-execution-skipped"]')

      expect(note.element.tagName).toBe('DETAILS')
      expect(note.attributes('open')).toBeUndefined()
      expect(wrapper.get('[data-testid="code-execution-skipped-summary"]')
        .text()).toBe('2 files from Run code were not saved')

      const items = wrapper.findAll('[data-testid="code-execution-skipped-item"]')

      expect(items.map((item) => {
        return item.findAll('span').map(span => span.text())
      })).toEqual([
        ['big.csv', 'file not saved: larger than 20 MB'],
        ['run.sh', 'file not saved: type not allowed'],
      ])
    })

  it('names a single skipped file in the singular', async () => {
    const wrapper = await mountSuspended(SkippedFiles, {
      props: {
        message: messageOf([
          filesPart([{ filename: 'a.gif', reason: 'type-not-allowed' }]),
        ]),
      },
    })

    expect(wrapper.get('[data-testid="code-execution-skipped-summary"]')
      .text()).toBe('One file from Run code was not saved')
  })
})
