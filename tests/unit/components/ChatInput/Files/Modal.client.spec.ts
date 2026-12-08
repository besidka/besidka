import { defineComponent, h, inject, watch } from 'vue'
import { mountSuspended } from '@nuxt/test-utils/runtime'
import { enableAutoUnmount, flushPromises } from '@vue/test-utils'
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import Modal from '../../../../../app/components/ChatInput/Files/Modal.client.vue'
import { useSidePanel } from '../../../../../app/composables/side-panel'
import {
  FILE_MANAGER_DIALOG_KEY,
} from '../../../../../app/utils/file-manager-dialog'
import type {
  FileManagerDialogControls,
} from '../../../../../app/utils/file-manager-dialog'

enableAutoUnmount(afterEach)

const scrollMocks = vi.hoisted(() => ({
  getScrollTop: vi.fn(() => 240),
  setScrollTop: vi.fn(),
  fetchFiles: vi.fn(async () => true),
  reset: vi.fn(),
  controls: null as FileManagerDialogControls | null,
}))

const SelectStub = defineComponent({
  name: 'ChatInputFilesModalSelect',
  props: {
    attachedIds: { type: Set, required: true },
    initialSource: { type: String, default: undefined },
    isImageInputSupported: { type: Boolean, default: true },
    resolveDelivery: { type: Function, default: undefined },
  },
  emits: ['attach', 'detach', 'replace', 'deleted', 'changed', 'preview'],
  setup(_props, { expose }) {
    scrollMocks.controls = inject(FILE_MANAGER_DIALOG_KEY, null)

    expose({
      reset: scrollMocks.reset,
      fetchFiles: scrollMocks.fetchFiles,
      getScrollTop: scrollMocks.getScrollTop,
      setScrollTop: scrollMocks.setScrollTop,
    })

    return () => h('div', { 'data-testid': 'select-stub' })
  },
})

const UploadStub = defineComponent({
  name: 'ChatInputFilesModalUpload',
  props: {
    canAttachMediaType: { type: Function, default: undefined },
  },
  emits: ['upload'],
  setup() {
    return () => h('div', { 'data-testid': 'upload-stub' })
  },
})

const StorageUsageStub = defineComponent({
  name: 'ChatInputFilesModalStorageUsage',
  setup(_props, { expose }) {
    expose({ fetch: vi.fn() })

    return () => h('div')
  },
})

type ModalExposed = {
  open: (tab: 'select' | 'upload', source?: string) => void
  close: () => void
}

async function mountModal(props: Record<string, unknown> = {}) {
  return mountSuspended(Modal, {
    props: {
      attachedIds: new Set<string>(),
      ...props,
    },
    global: {
      stubs: {
        teleport: true,
        ChatInputFilesModalSelect: SelectStub,
        ChatInputFilesModalUpload: UploadStub,
        ChatInputFilesModalStorageUsage: StorageUsageStub,
      },
    },
  })
}

describe('ChatInput/Files/Modal.client', () => {
  beforeEach(() => {
    vi.spyOn(HTMLDialogElement.prototype, 'showModal')
      .mockImplementation(() => {})
    vi.spyOn(HTMLDialogElement.prototype, 'close')
      .mockImplementation(() => {})
  })

  afterEach(() => {
    vi.restoreAllMocks()
  })

  it('keeps the bottom sheet on mobile and grows the box from sm and lg', async () => {
    const wrapper = await mountModal()
    const dialog = wrapper.get('[data-testid="files-modal"]')
    const box = wrapper.get('[data-testid="files-modal-box"]')

    expect(dialog.classes()).toEqual(expect.arrayContaining([
      'modal',
      'modal-bottom',
      'sm:modal-middle',
    ]))
    expect(box.classes()).toEqual(expect.arrayContaining([
      'modal-box',
      'flex',
      'flex-col',
      'max-w-2xl',
      'max-h-[80vh]',
      'sm:max-w-3xl',
      'lg:max-w-5xl',
      'sm:h-[85vh]',
      'sm:max-h-[85vh]',
    ]))
  })

  it('opens the Select tab on the requested source', async () => {
    const wrapper = await mountModal()
    const exposed = wrapper.vm as unknown as ModalExposed

    exposed.open('select', 'project')
    await wrapper.vm.$nextTick()

    const select = wrapper.findComponent(SelectStub)

    expect(select.exists()).toBe(true)
    expect(select.props('initialSource')).toBe('project')
    expect(select.classes()).toEqual(expect.arrayContaining([
      'flex-1',
      'min-h-0',
    ]))
    expect(HTMLDialogElement.prototype.showModal).toHaveBeenCalledOnce()
  })

  it('hands the delivery resolver to the Select tab', async () => {
    const resolveDelivery = vi.fn(() => ({ delivery: 'native' }))
    const wrapper = await mountModal({ resolveDelivery })
    const exposed = wrapper.vm as unknown as ModalExposed

    exposed.open('select')
    await wrapper.vm.$nextTick()

    expect(wrapper.findComponent(SelectStub).props('resolveDelivery'))
      .toBe(resolveDelivery)
  })

  it('keeps the external source of an attached Google Drive copy', async () => {
    const wrapper = await mountModal()
    const exposed = wrapper.vm as unknown as ModalExposed

    exposed.open('select')
    await wrapper.vm.$nextTick()
    wrapper.findComponent(SelectStub).vm.$emit('attach', [{
      id: 'file-2',
      storageKey: 'file-2.md',
      name: 'Plan.md',
      size: 10,
      type: 'text/markdown',
      source: 'upload',
      externalSource: 'google',
      externalId: '1DriveDriveDriveDriveDrive01',
    }])

    expect(wrapper.emitted('attach')![0]![0]).toMatchObject([{
      id: 'file-2',
      externalSource: 'google',
      externalId: '1DriveDriveDriveDriveDrive01',
    }])
  })

  describe('suspending for a source tab', () => {
    beforeEach(() => {
      scrollMocks.controls = null
      scrollMocks.reset.mockClear()
    })

    it('gives the open tab controls to close, suspend and resume', async () => {
      const wrapper = await mountModal()
      const exposed = wrapper.vm as unknown as ModalExposed

      exposed.open('select')
      await wrapper.vm.$nextTick()

      expect(Object.keys(scrollMocks.controls ?? {}).sort())
        .toEqual(['close', 'resume', 'suspend'])
    })

    it('keeps the tab and its state while the dialog is closed', async () => {
      const wrapper = await mountModal()
      const exposed = wrapper.vm as unknown as ModalExposed

      exposed.open('select')
      await wrapper.vm.$nextTick()
      scrollMocks.controls!.suspend()
      wrapper.get('[data-testid="files-modal"]').element
        .dispatchEvent(new Event('close'))
      await flushPromises()

      expect(wrapper.findComponent(SelectStub).exists()).toBe(true)
      expect(scrollMocks.reset).not.toHaveBeenCalled()
    })

    it('shows the dialog again on resume and resets on a later close', async () => {
      const wrapper = await mountModal()
      const exposed = wrapper.vm as unknown as ModalExposed
      const dialog = wrapper.get('[data-testid="files-modal"]').element

      exposed.open('select')
      await wrapper.vm.$nextTick()
      vi.mocked(HTMLDialogElement.prototype.showModal).mockClear()
      scrollMocks.controls!.suspend()
      dialog.dispatchEvent(new Event('close'))
      scrollMocks.controls!.resume()

      expect(HTMLDialogElement.prototype.showModal).toHaveBeenCalledOnce()

      dialog.dispatchEvent(new Event('close'))
      await flushPromises()

      expect(wrapper.findComponent(SelectStub).exists()).toBe(false)
    })

    it('shows the dialog once after two suspends in a row', async () => {
      const wrapper = await mountModal()
      const exposed = wrapper.vm as unknown as ModalExposed
      const dialog = wrapper.get('[data-testid="files-modal"]').element

      exposed.open('select')
      await wrapper.vm.$nextTick()
      vi.mocked(HTMLDialogElement.prototype.showModal).mockClear()
      scrollMocks.controls!.suspend()
      scrollMocks.controls!.suspend()
      dialog.dispatchEvent(new Event('close'))
      await flushPromises()

      expect(wrapper.findComponent(SelectStub).exists()).toBe(true)

      scrollMocks.controls!.resume()
      scrollMocks.controls!.resume()

      expect(HTMLDialogElement.prototype.showModal).toHaveBeenCalledOnce()
    })

    it('ends the suspension when the modal is opened again', async () => {
      const wrapper = await mountModal()
      const exposed = wrapper.vm as unknown as ModalExposed
      const dialog = wrapper.get('[data-testid="files-modal"]').element

      exposed.open('select')
      await wrapper.vm.$nextTick()
      scrollMocks.controls!.suspend()
      vi.mocked(HTMLDialogElement.prototype.showModal).mockClear()
      exposed.open('select', 'upload')
      await wrapper.vm.$nextTick()

      expect(HTMLDialogElement.prototype.showModal).toHaveBeenCalledOnce()

      scrollMocks.controls!.resume()

      expect(HTMLDialogElement.prototype.showModal).toHaveBeenCalledOnce()

      dialog.dispatchEvent(new Event('close'))
      await flushPromises()

      expect(wrapper.findComponent(SelectStub).exists()).toBe(false)
    })

    it('forwards a replaced attachment to the composer', async () => {
      const wrapper = await mountModal()
      const exposed = wrapper.vm as unknown as ModalExposed
      const file = { id: 'new', storageKey: 'new.md', name: 'A.md' }

      exposed.open('select')
      await wrapper.vm.$nextTick()
      wrapper.findComponent(SelectStub).vm.$emit('replace', 'old', file)

      expect(wrapper.emitted('replace')?.[0]).toEqual(['old', file])
    })

    it('does nothing on resume when it was not suspended', async () => {
      const wrapper = await mountModal()
      const exposed = wrapper.vm as unknown as ModalExposed

      exposed.open('select')
      await wrapper.vm.$nextTick()
      vi.mocked(HTMLDialogElement.prototype.showModal).mockClear()
      scrollMocks.controls!.resume()

      expect(HTMLDialogElement.prototype.showModal).not.toHaveBeenCalled()
    })
  })

  it('keeps the text status of an attached Office file', async () => {
    const wrapper = await mountModal()
    const exposed = wrapper.vm as unknown as ModalExposed

    exposed.open('select')
    await wrapper.vm.$nextTick()
    wrapper.findComponent(SelectStub).vm.$emit('attach', [{
      id: 'file-1',
      storageKey: 'file-1.xlsx',
      name: 'Budget.xlsx',
      size: 10,
      type: 'application/vnd.openxmlformats-officedocument.spreadsheetml.sheet',
      source: 'assistant',
      textStatus: 'ready',
      textBytes: 300 * 1024,
      textTruncated: true,
      textOmittedMedia: 2,
      textOmittedCharts: 1,
    }])

    expect(wrapper.emitted('attach')![0]![0]).toEqual([{
      id: 'file-1',
      storageKey: 'file-1.xlsx',
      name: 'Budget.xlsx',
      size: 10,
      type: 'application/vnd.openxmlformats-officedocument.spreadsheetml.sheet',
      textStatus: 'ready',
      textBytes: 300 * 1024,
      textTruncated: true,
      textOmittedMedia: 2,
      textOmittedCharts: 1,
    }])
  })

  it('defaults the Select tab to uploaded files', async () => {
    const wrapper = await mountModal()
    const exposed = wrapper.vm as unknown as ModalExposed

    exposed.open('select')
    await wrapper.vm.$nextTick()

    expect(wrapper.findComponent(SelectStub).props('initialSource'))
      .toBe('upload')
  })

  it('lets the Upload tab fill the fixed-height box from sm', async () => {
    const wrapper = await mountModal()
    const exposed = wrapper.vm as unknown as ModalExposed

    exposed.open('upload')
    await wrapper.vm.$nextTick()

    const upload = wrapper.findComponent(UploadStub)

    expect(upload.exists()).toBe(true)
    expect(upload.classes()).toEqual(expect.arrayContaining([
      'sm:flex-1',
      'sm:min-h-0',
    ]))
    expect(wrapper.findComponent(SelectStub).exists()).toBe(false)
  })

  describe('refreshing the list after a close', () => {
    afterEach(() => {
      scrollMocks.fetchFiles.mockReset()
      scrollMocks.fetchFiles.mockResolvedValue(true)
    })

    it('starts a new refresh on reopen even while a stale one is still pending', async () => {
      const resolvers: Array<(didRefresh: boolean) => void> = []

      scrollMocks.fetchFiles.mockReset()
      scrollMocks.fetchFiles.mockImplementation(() => {
        return new Promise<boolean>((resolve) => {
          resolvers.push(resolve)
        })
      })

      const wrapper = await mountModal()
      const exposed = wrapper.vm as unknown as ModalExposed
      const dialog = wrapper.get('[data-testid="files-modal"]')

      exposed.open('select')
      await flushPromises()
      await dialog.trigger('close')
      await flushPromises()

      exposed.open('select')
      await flushPromises()

      expect(scrollMocks.fetchFiles).toHaveBeenCalledTimes(1)

      await dialog.trigger('close')
      await flushPromises()
      exposed.open('select')
      await flushPromises()

      expect(scrollMocks.fetchFiles).toHaveBeenCalledTimes(2)
      expect(scrollMocks.fetchFiles).toHaveBeenLastCalledWith(true)

      resolvers[0]?.(false)
      await flushPromises()
      resolvers[1]?.(true)
      await flushPromises()

      expect(scrollMocks.fetchFiles).toHaveBeenCalledTimes(2)
      expect(wrapper.findComponent(SelectStub).exists()).toBe(true)
    })

    it('does exactly one fetch on a normal reopen', async () => {
      const wrapper = await mountModal()
      const exposed = wrapper.vm as unknown as ModalExposed
      const dialog = wrapper.get('[data-testid="files-modal"]')

      exposed.open('select')
      await flushPromises()
      await dialog.trigger('close')
      await flushPromises()
      scrollMocks.fetchFiles.mockClear()
      exposed.open('select')
      await flushPromises()

      expect(scrollMocks.fetchFiles).toHaveBeenCalledTimes(1)
    })
  })

  describe('document preview', () => {
    const documentFile = {
      id: 'file-1',
      storageKey: 'plan-1.docx',
      name: 'Plan.docx',
      size: 2048,
      type: 'application/vnd.openxmlformats-officedocument'
        + '.wordprocessingml.document',
      source: 'assistant' as const,
      createdAt: '2026-07-15T12:00:00.000Z',
      documentId: 'doc-1',
    }

    beforeEach(() => {
      useSidePanel().close()
    })

    afterEach(() => {
      useSidePanel().close()
    })

    async function openSelectTab() {
      const wrapper = await mountModal()
      const exposed = wrapper.vm as unknown as ModalExposed

      exposed.open('select')
      await wrapper.vm.$nextTick()

      Object.defineProperty(
        wrapper.get('[data-testid="files-modal"]').element,
        'open',
        { value: true, configurable: true },
      )

      return wrapper
    }

    it('closes the dialog and opens the document in the side panel',
      async () => {
        const wrapper = await openSelectTab()

        wrapper.findComponent(SelectStub).vm.$emit('preview', documentFile)
        await wrapper.vm.$nextTick()

        const panel = useSidePanel()

        expect(HTMLDialogElement.prototype.close).toHaveBeenCalledOnce()
        expect(panel.viewKey.value).toBe('document:doc-1')
        expect(panel.title.value).toBe('Plan')
        expect(panel.currentView.value?.props).toEqual({
          documentId: 'doc-1',
          format: 'docx',
          title: 'Plan',
          viewUrl: '/files/plan-1.docx',
          downloadUrl: '/files/plan-1.docx?download=1',
          driveStorageKey: 'plan-1.docx',
        })
      })

    describe('returning from the preview', () => {
      async function previewDocument() {
        const wrapper = await openSelectTab()

        wrapper.findComponent(SelectStub).vm.$emit('preview', documentFile)
        await wrapper.vm.$nextTick()
        await wrapper.get('[data-testid="files-modal"]').trigger('close')

        return wrapper
      }

      beforeEach(() => {
        scrollMocks.setScrollTop.mockClear()
        scrollMocks.getScrollTop.mockClear()
      })

      it('keeps the Select tab and its state while the preview shows',
        async () => {
          const wrapper = await previewDocument()

          expect(wrapper.findComponent(SelectStub).exists()).toBe(true)
          expect(scrollMocks.getScrollTop).toHaveBeenCalledOnce()
        })

      it('reopens the file manager at the same scroll when the preview closes',
        async () => {
          const wrapper = await previewDocument()

          Object.defineProperty(
            wrapper.get('[data-testid="files-modal"]').element,
            'open',
            { value: false, configurable: true },
          )
          useSidePanel().close()
          await flushPromises()

          expect(HTMLDialogElement.prototype.showModal)
            .toHaveBeenCalledTimes(2)
          expect(scrollMocks.setScrollTop).toHaveBeenCalledWith(240)
          expect(wrapper.findComponent(SelectStub).exists()).toBe(true)
        })

      it('stays closed and drops the kept state when another view takes the panel',
        async () => {
          const wrapper = await previewDocument()

          useSidePanel().open({ viewKey: 'other', title: 'Other' })
          await flushPromises()
          await wrapper.get('[data-testid="files-modal"]').trigger('close')

          expect(HTMLDialogElement.prototype.showModal)
            .toHaveBeenCalledOnce()
          expect(wrapper.findComponent(SelectStub).exists()).toBe(false)
        })

      it('reloads the list when the file manager is opened while the preview still shows',
        async () => {
          const wrapper = await previewDocument()
          const exposed = wrapper.vm as unknown as ModalExposed

          Object.defineProperty(
            wrapper.get('[data-testid="files-modal"]').element,
            'open',
            { value: false, configurable: true },
          )
          scrollMocks.fetchFiles.mockClear()
          scrollMocks.reset.mockClear()
          exposed.open('select', 'assistant')
          await flushPromises()

          expect(scrollMocks.reset).toHaveBeenCalled()
          expect(scrollMocks.fetchFiles).toHaveBeenCalledTimes(1)
          expect(HTMLDialogElement.prototype.showModal)
            .toHaveBeenCalledTimes(2)
        })

      it('reloads the list once when reopened with the same source while the preview still shows',
        async () => {
          const wrapper = await previewDocument()
          const exposed = wrapper.vm as unknown as ModalExposed

          Object.defineProperty(
            wrapper.get('[data-testid="files-modal"]').element,
            'open',
            { value: false, configurable: true },
          )
          scrollMocks.fetchFiles.mockClear()
          exposed.open('select')
          await flushPromises()

          expect(scrollMocks.fetchFiles).toHaveBeenCalledOnce()
          expect(scrollMocks.fetchFiles).toHaveBeenCalledWith(true)
          expect(wrapper.findComponent(SelectStub).props('initialSource'))
            .toBe('upload')
        })

      it('drops the kept state and stays closed when the route changes', async () => {
        const wrapper = await previewDocument()
        const router = useRouter()

        await router.push('/profile/keys')
        await flushPromises()
        useSidePanel().close()
        await flushPromises()
        await wrapper.get('[data-testid="files-modal"]').trigger('close')

        expect(HTMLDialogElement.prototype.showModal).toHaveBeenCalledOnce()
        expect(wrapper.findComponent(SelectStub).exists()).toBe(false)
      })

      it('drops the kept state when the user focuses a field outside the panel', async () => {
        const wrapper = await previewDocument()
        const composer = document.createElement('textarea')

        document.body.appendChild(composer)
        composer.dispatchEvent(new FocusEvent('focusin', { bubbles: true }))
        await flushPromises()
        useSidePanel().close()
        await flushPromises()
        composer.remove()
        await wrapper.get('[data-testid="files-modal"]').trigger('close')

        expect(HTMLDialogElement.prototype.showModal).toHaveBeenCalledOnce()
        expect(wrapper.findComponent(SelectStub).exists()).toBe(false)
      })

      it('reopens when the side panel restores focus to its opener as it closes', async () => {
        const composer = document.createElement('textarea')

        document.body.appendChild(composer)

        const stopRestore = watch(
          () => useSidePanel().isOpen.value,
          (isOpen) => {
            if (!isOpen) {
              composer.focus()
            }
          },
          { flush: 'post' },
        )
        const wrapper = await previewDocument()

        Object.defineProperty(
          wrapper.get('[data-testid="files-modal"]').element,
          'open',
          { value: false, configurable: true },
        )
        useSidePanel().close()
        await flushPromises()
        stopRestore()

        expect(document.activeElement).toBe(composer)
        expect(HTMLDialogElement.prototype.showModal)
          .toHaveBeenCalledTimes(2)
        expect(wrapper.findComponent(SelectStub).exists()).toBe(true)

        composer.remove()
      })

      it('keeps the kept state when focus lands in the side panel', async () => {
        const wrapper = await previewDocument()
        const panel = document.createElement('div')
        const field = document.createElement('input')

        panel.className = 'js-side-panel'
        panel.appendChild(field)
        document.body.appendChild(panel)
        field.dispatchEvent(new FocusEvent('focusin', { bubbles: true }))
        await flushPromises()
        panel.remove()
        Object.defineProperty(
          wrapper.get('[data-testid="files-modal"]').element,
          'open',
          { value: false, configurable: true },
        )
        useSidePanel().close()
        await flushPromises()

        expect(HTMLDialogElement.prototype.showModal).toHaveBeenCalledTimes(2)
        expect(wrapper.findComponent(SelectStub).exists()).toBe(true)
      })

      it('resets the kept state when the file manager is opened afresh',
        async () => {
          const wrapper = await previewDocument()
          const exposed = wrapper.vm as unknown as ModalExposed

          useSidePanel().close()
          Object.defineProperty(
            wrapper.get('[data-testid="files-modal"]').element,
            'open',
            { value: false, configurable: true },
          )
          await flushPromises()

          expect(scrollMocks.setScrollTop).toHaveBeenCalledOnce()

          exposed.open('select', 'assistant')
          await wrapper.vm.$nextTick()

          expect(wrapper.findComponent(SelectStub).props('initialSource'))
            .toBe('assistant')
        })
    })

    it('ignores a file without a document id', async () => {
      const wrapper = await openSelectTab()

      wrapper.findComponent(SelectStub).vm.$emit('preview', {
        ...documentFile,
        documentId: null,
      })
      await wrapper.vm.$nextTick()

      expect(useSidePanel().isOpen.value).toBe(false)
      expect(HTMLDialogElement.prototype.close).not.toHaveBeenCalled()
    })
  })
})
