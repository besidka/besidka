import { mountSuspended } from '@nuxt/test-utils/runtime'
import { enableAutoUnmount } from '@vue/test-utils'
import { afterEach, describe, expect, it } from 'vitest'
import { defineComponent, h, shallowRef } from 'vue'
import ChatDocumentBlocks from '../../../../../app/components/Chat/Document/Blocks.vue'
import ChatDocumentSlide from '../../../../../app/components/Chat/Document/Slide.vue'
import {
  provideDocumentImageUrls,
} from '../../../../../app/composables/document-images'

enableAutoUnmount(afterEach)

const images = [
  { fileId: 'img_1', alt: 'Before' },
  { fileId: 'img_2', alt: 'After' },
]

function mountBlocks(urls: Record<string, string>, widthPercent?: number) {
  const Host = defineComponent({
    setup() {
      provideDocumentImageUrls(shallowRef(urls))

      return () => h(ChatDocumentBlocks, {
        blocks: [{ type: 'imageRow', images, widthPercent }],
      })
    },
  })

  return mountSuspended(Host)
}

describe('ChatDocumentImageRow', () => {
  it('shares the row by the proportions of the loaded images', async () => {
    const wrapper = await mountBlocks(
      { img_1: '/files/1.png', img_2: '/files/2.png' },
      60,
    )
    const row = wrapper.get('[data-testid="document-block-image-row"]')
    const pictures = row.findAll('[data-testid="document-image"]')

    expect(row.attributes('style')).toContain('width: 60%')
    expect(row.classes()).toContain('self-start')
    expect(pictures.map(picture => picture.attributes('alt')))
      .toEqual(['Before', 'After'])

    Object.defineProperties(pictures[0]!.element, {
      naturalWidth: { value: 1200 },
      naturalHeight: { value: 800 },
    })
    await pictures[0]!.trigger('load')

    const shares = row.findAll('[data-testid="document-row-image"]')
      .map(item => (item.element as HTMLElement).style.flexGrow)

    expect(shares).toEqual(['1.5', '1'])
  })

  it('keeps the text placeholder of a missing image in its place',
    async () => {
      const wrapper = await mountBlocks({ img_1: '/files/1.png' })
      const items = wrapper.findAll('[data-testid="document-row-image"]')

      expect(items).toHaveLength(2)
      expect(items[1]!.text()).toContain('Image: After')
    })

  it('shows the row of an image slide', async () => {
    const wrapper = await mountSuspended(ChatDocumentSlide, {
      props: {
        slide: { layout: 'image', title: 'Photos', images },
        position: 1,
        total: 1,
      },
    })

    expect(wrapper.get('[data-testid="document-slide-image-row"]')
      .findAll('[data-testid="document-row-image"]')).toHaveLength(2)
  })
})
