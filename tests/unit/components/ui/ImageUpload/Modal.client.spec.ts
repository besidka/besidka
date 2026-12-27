import { mountSuspended } from '@nuxt/test-utils/runtime'
import { enableAutoUnmount, flushPromises } from '@vue/test-utils'
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import ImageUploadModal from '../../../../../app/components/ui/ImageUpload/Modal.client.vue'

const mocks = vi.hoisted(() => ({
  prepare: vi.fn(),
}))

vi.mock('~/utils/profile-photo-image', () => ({
  loadProfilePhotoBitmap: async () => ({
    width: 900,
    height: 600,
    close: () => {},
  }),
  prepareProfilePhoto: mocks.prepare,
}))

enableAutoUnmount(afterEach)

function find(testId: string) {
  return document.querySelector<HTMLElement>(`[data-testid="logo-${testId}"]`)
}

async function mountModal(props: Record<string, unknown> = {}) {
  const upload = vi.fn(async () => {})
  const wrapper = await mountSuspended(ImageUploadModal, {
    attachTo: document.body,
    props: {
      'open': true,
      'testId': 'logo',
      'noun': 'logo',
      'heading': 'Organization logo',
      'cropHeading': 'Crop the logo',
      'shape': 'square' as const,
      upload,
      'onUpdate:open': async (open: boolean) => {
        await wrapper.setProps({ open })
      },
      ...props,
    },
    global: { stubs: { ProfilePhotoCropper: true, UiButton: false } },
  })

  await flushPromises()

  return { wrapper, upload }
}

async function pick(file: File) {
  const input = find('input') as HTMLInputElement

  Object.defineProperty(input, 'files', { value: [file], configurable: true })
  input.dispatchEvent(new Event('change', { bubbles: true }))
  await flushPromises()
}

const picture = new File(['x'], 'logo.png', { type: 'image/png' })

describe('image upload dialog', () => {
  beforeEach(() => {
    HTMLDialogElement.prototype.showModal ??= function () {
      this.open = true
    }
    HTMLDialogElement.prototype.close ??= function () {
      this.open = false
    }
    vi.spyOn(URL, 'createObjectURL').mockReturnValue('blob:test')
    vi.spyOn(URL, 'revokeObjectURL').mockImplementation(() => {})
    mocks.prepare.mockReset()
    mocks.prepare.mockResolvedValue({ file: picture, width: 512, height: 512 })
  })

  afterEach(() => {
    vi.restoreAllMocks()
  })

  it('opens when it mounts already open, with its own words', async () => {
    await mountModal()

    expect(document.querySelector('dialog')?.open).toBe(true)
    expect(document.querySelector('dialog')?.textContent)
      .toContain('Organization logo')
  })

  it('refuses a file that is not a picture', async () => {
    const { upload } = await mountModal()

    await pick(new File(['x'], 'logo.svg', { type: 'image/svg+xml' }))

    expect(find('error')?.textContent).toBeTruthy()
    expect(upload).not.toHaveBeenCalled()
  })

  it('crops, uploads and closes', async () => {
    const { wrapper, upload } = await mountModal({ maxSide: 512 })

    await pick(picture)
    find('crop-save')?.click()
    await flushPromises()

    expect(mocks.prepare.mock.calls[0]?.[0]).toMatchObject({ maxSide: 512 })
    expect(upload).toHaveBeenCalledWith(expect.objectContaining({
      file: picture,
      isCropped: true,
    }))
    expect(wrapper.props('open')).toBe(false)
  })

  it('stays open and shows why the upload failed', async () => {
    const { wrapper } = await mountModal({
      upload: vi.fn(async () => {
        throw Object.assign(new Error('[PUT] "/api": 413'), {
          data: { message: 'The logo is too big' },
        })
      }),
    })

    await pick(picture)
    find('crop-save')?.click()
    await flushPromises()

    expect(find('error')?.textContent).toContain('The logo is too big')
    expect(wrapper.props('open')).toBe(true)
  })
})
