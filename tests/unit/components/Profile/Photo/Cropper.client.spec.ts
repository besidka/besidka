import { mockNuxtImport, mountSuspended } from '@nuxt/test-utils/runtime'
import { afterEach, describe, expect, it } from 'vitest'
import { shallowRef } from 'vue'
import Cropper from '../../../../../app/components/Profile/Photo/Cropper.client.vue'

const imageSize = { width: 400, height: 400 }

const isCoarsePointer = shallowRef<boolean>(false)

mockNuxtImport('useElementSize', () => {
  return () => ({ width: shallowRef(400), height: shallowRef(400) })
})

mockNuxtImport('useMediaQuery', () => {
  return () => isCoarsePointer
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
  afterEach(() => {
    isCoarsePointer.value = false
  })

  it('zooming in cuts a smaller part of the photo, keeping the frame size',
    async () => {
      const wrapper = await mountCropper({ x: 0, y: 0, size: 400 })

      await wrapper.get('[data-testid="profile-photo-zoom-in"]')
        .trigger('click')

      const [crop] = wrapper.emitted('update:crop')!.at(-1) as [
        { x: number, y: number, size: number },
      ]

      expect(crop.size).toBeCloseTo(320)
      expect(crop.x + crop.size / 2).toBeCloseTo(200)
      expect(crop.y + crop.size / 2).toBeCloseTo(200)
    })

  it('shows all eight handles with a mouse', async () => {
    const wrapper = await mountCropper({ x: 0, y: 0, size: 400 })

    expect(wrapper.findAll('[data-testid^="profile-photo-crop-handle-"]'))
      .toHaveLength(8)
  })

  it('shows only the corner handles, 48 px, on a touch screen', async () => {
    isCoarsePointer.value = true

    const wrapper = await mountCropper({ x: 0, y: 0, size: 400 })
    const handles = wrapper.findAll(
      '[data-testid^="profile-photo-crop-handle-"]',
    )

    expect(handles.map((handle) => {
      return handle.attributes('data-testid')
    })).toEqual([
      'profile-photo-crop-handle-top-left',
      'profile-photo-crop-handle-top-right',
      'profile-photo-crop-handle-bottom-right',
      'profile-photo-crop-handle-bottom-left',
    ])
    expect(handles[0]!.classes()).toContain('pointer-coarse:size-12')
  })

  it('keeps the zoom buttons far enough apart for their tap areas',
    async () => {
      const wrapper = await mountCropper({ x: 0, y: 0, size: 400 })
      const row = wrapper.get('[data-testid="profile-photo-zoom"]').element
        .parentElement!

      expect(row.classList.contains('gap-4')).toBe(true)
    })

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
