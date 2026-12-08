import { mountSuspended } from '@nuxt/test-utils/runtime'
import { enableAutoUnmount } from '@vue/test-utils'
import { afterEach, describe, expect, it } from 'vitest'
import { defineComponent, h, shallowRef } from 'vue'
import ChatDocumentImage from '../../../../../app/components/Chat/Document/Image.vue'
import {
  provideDocumentImageUrls,
} from '../../../../../app/composables/document-images'

enableAutoUnmount(afterEach)

function mountImage(urls: Record<string, string> | null) {
  const Host = defineComponent({
    setup() {
      if (urls) {
        provideDocumentImageUrls(shallowRef(urls))
      }

      return () => h(ChatDocumentImage, {
        fileId: 'img_1',
        alt: 'Coffee machine',
        testId: 'block-image',
      })
    },
  })

  return mountSuspended(Host)
}

describe('ChatDocumentImage', () => {
  it('shows the image when the preview has its URL', async () => {
    const wrapper = await mountImage({ img_1: '/files/picture.png' })
    const image = wrapper.get('[data-testid="document-image"]')

    expect(image.attributes('src')).toBe('/files/picture.png')
    expect(image.attributes('alt')).toBe('Coffee machine')
  })

  it('keeps the text placeholder without a URL', async () => {
    const wrapper = await mountImage(null)

    expect(wrapper.find('[data-testid="document-image"]').exists())
      .toBe(false)
    expect(wrapper.get('[data-testid="block-image"]').text())
      .toContain('Image: Coffee machine')
  })

  it('falls back to the placeholder when the image fails to load',
    async () => {
      const wrapper = await mountImage({ img_1: '/files/gone.png' })

      await wrapper.get('[data-testid="document-image"]').trigger('error')

      expect(wrapper.find('[data-testid="document-image"]').exists())
        .toBe(false)
      expect(wrapper.text()).toContain('Image: Coffee machine')
    })
})
