import { mockNuxtImport, mountSuspended } from '@nuxt/test-utils/runtime'
import { enableAutoUnmount } from '@vue/test-utils'
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import { shallowRef } from 'vue'
import OfficeOutputFilePreview from '../../../../app/components/Chat/OfficeOutputFilePreview.vue'

enableAutoUnmount(afterEach)

const mocks = vi.hoisted(() => ({
  useLazyFetch: vi.fn(),
}))

mockNuxtImport('useLazyFetch', () => {
  return mocks.useLazyFetch
})

const file = {
  partIndex: 0,
  anchorId: 'office-output-m1-0',
  filename: 'budget.xlsx',
  format: 'xlsx' as const,
  links: {
    storageKey: 'k-budget',
    openUrl: '/files/k-budget',
    downloadUrl: '/files/k-budget?download=1',
  },
}

function answer(
  data: { text: string, isTruncated: boolean } | null,
  status = 'success',
) {
  mocks.useLazyFetch.mockReturnValue({
    data: shallowRef(data),
    status: shallowRef(status),
  })
}

beforeEach(() => {
  mocks.useLazyFetch.mockReset()
})

describe('Chat/OfficeOutputFilePreview', () => {
  it('reads the text of this file only, in the browser', async () => {
    answer({ text: 'A1: 1', isTruncated: false })

    await mountSuspended(OfficeOutputFilePreview, { props: { file } })

    expect(mocks.useLazyFetch.mock.calls[0]?.slice(0, 2)).toEqual([
      '/api/v1/files/output-text',
      expect.objectContaining({
        query: { storageKey: 'k-budget' },
        server: false,
      }),
    ])
  })

  it('shows the text as plain text', async () => {
    answer({ text: '<b>A1</b>: 1', isTruncated: true })

    const wrapper = await mountSuspended(OfficeOutputFilePreview, {
      props: { file },
    })
    const text = wrapper.get('[data-testid="office-output-preview-text"]')

    expect(text.text()).toBe('<b>A1</b>: 1')
    expect(text.find('b').exists()).toBe(false)
    expect(wrapper.find('[data-testid="office-output-preview-truncated"]')
      .exists()).toBe(true)
  })

  it('says no preview is available when the text cannot be read',
    async () => {
      answer(null, 'error')

      const wrapper = await mountSuspended(OfficeOutputFilePreview, {
        props: { file },
      })

      expect(wrapper.find('[data-testid="office-output-preview-unavailable"]')
        .exists()).toBe(true)
    })
})
