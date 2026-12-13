import { mockNuxtImport, mountSuspended } from '@nuxt/test-utils/runtime'
import { describe, expect, it } from 'vitest'
import { shallowRef } from 'vue'
import Cropper from '../../../../../app/components/Profile/Photo/Cropper.client.vue'

const imageSize = { width: 400, height: 400 }

mockNuxtImport('useElementSize', () => {
  return () => ({ width: shallowRef(400), height: shallowRef(400) })
})

async function mountCropper(crop: { x: number, y: number, size: number }) {
  return mountSuspended(Cropper, {
    props: {
      imageUrl: 'blob:photo',
      imageSize,
      crop,
    },
  })
}

describe('Profile/Photo/Cropper', () => {
  it('offers Full photo only when the crop is smaller than the photo',
    async () => {
      const full = await mountCropper({ x: 0, y: 0, size: 400 })

      expect(full.get('[data-testid="profile-photo-crop-full"]')
        .attributes('disabled')).toBeDefined()

      const cropped = await mountCropper({ x: 50, y: 50, size: 200 })

      expect(cropped.get('[data-testid="profile-photo-crop-full"]')
        .attributes('disabled')).toBeUndefined()
    })

  it('selects the whole photo when Full photo is pressed', async () => {
    const wrapper = await mountCropper({ x: 50, y: 50, size: 200 })

    await wrapper.get('[data-testid="profile-photo-crop-full"]')
      .trigger('click')

    expect(wrapper.emitted('update:crop')?.at(-1))
      .toEqual([{ x: 0, y: 0, size: 400 }])
  })

  it('uses the same range style as the other sliders', async () => {
    const wrapper = await mountCropper({ x: 0, y: 0, size: 400 })

    expect(wrapper.get('[data-testid="profile-photo-zoom"]').classes())
      .toEqual(expect.arrayContaining(['range', 'range-xs', 'range-accent']))
  })
})
