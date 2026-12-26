// @vitest-environment nuxt
import { mountSuspended } from '@nuxt/test-utils/runtime'
import { flushPromises } from '@vue/test-utils'
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import { useOpenDialog } from '../../../app/composables/open-dialog'

function createHost(isRendered: Ref<boolean>, isOpen: Ref<boolean>) {
  const onOpen = vi.fn()
  const onClose = vi.fn()
  const host = defineComponent({
    setup() {
      const modal = useTemplateRef<HTMLDialogElement>('modal')

      useOpenDialog(isOpen, modal, { onOpen, onClose })

      return () => isRendered.value
        ? h('dialog', { ref: 'modal' })
        : h('span')
    },
  })

  return { host, onOpen, onClose }
}

describe('useOpenDialog', () => {
  beforeEach(() => {
    vi.spyOn(HTMLDialogElement.prototype, 'showModal')
      .mockImplementation(function (this: HTMLDialogElement) {
        this.open = true
      })
    vi.spyOn(HTMLDialogElement.prototype, 'close')
      .mockImplementation(function (this: HTMLDialogElement) {
        this.open = false
      })
  })

  afterEach(() => {
    vi.restoreAllMocks()
  })

  it('opens when the element arrives after the press', async () => {
    const isRendered = shallowRef<boolean>(false)
    const { host, onOpen } = createHost(isRendered, shallowRef<boolean>(true))
    const wrapper = await mountSuspended(host)

    expect(onOpen).not.toHaveBeenCalled()

    isRendered.value = true
    await flushPromises()

    expect(onOpen).toHaveBeenCalledOnce()
    expect(wrapper.find('dialog').element.open).toBe(true)
  })

  it('opens at once when it is mounted open', async () => {
    const { host, onOpen } = createHost(
      shallowRef<boolean>(true),
      shallowRef<boolean>(true),
    )

    await mountSuspended(host)

    expect(onOpen).toHaveBeenCalledOnce()
    expect(HTMLDialogElement.prototype.showModal).toHaveBeenCalledOnce()
  })

  it('follows the model and runs the hooks once per change', async () => {
    const isOpen = shallowRef<boolean>(false)
    const { host, onOpen, onClose } = createHost(
      shallowRef<boolean>(true),
      isOpen,
    )

    await mountSuspended(host)

    expect(onOpen).not.toHaveBeenCalled()
    expect(onClose).not.toHaveBeenCalled()

    isOpen.value = true
    await flushPromises()
    isOpen.value = false
    await flushPromises()

    expect(onOpen).toHaveBeenCalledOnce()
    expect(onClose).toHaveBeenCalledOnce()
    expect(HTMLDialogElement.prototype.close).toHaveBeenCalledOnce()
  })

  it('stays closed when the press is undone before the element arrives',
    async () => {
      const isRendered = shallowRef<boolean>(false)
      const isOpen = shallowRef<boolean>(true)
      const { host, onOpen, onClose } = createHost(isRendered, isOpen)

      await mountSuspended(host)
      isOpen.value = false
      await flushPromises()
      isRendered.value = true
      await flushPromises()

      expect(onOpen).not.toHaveBeenCalled()
      expect(onClose).not.toHaveBeenCalled()
    })
})
