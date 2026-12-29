import { mockNuxtImport, mountSuspended } from '@nuxt/test-utils/runtime'
import { enableAutoUnmount } from '@vue/test-utils'
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import { shallowRef } from 'vue'
import Messages from '../../../../app/components/ui/Messages.vue'
import { useMessages } from '../../../../app/composables/messages'

enableAutoUnmount(afterEach)

const mocks = vi.hoisted(() => ({
  useTopModalDialog: vi.fn(),
  refresh: vi.fn(),
}))

mockNuxtImport('useTopModalDialog', () => mocks.useTopModalDialog)

describe('ui/Messages', () => {
  let topDialog: ReturnType<typeof shallowRef<HTMLDialogElement | null>>

  beforeEach(() => {
    topDialog = shallowRef<HTMLDialogElement | null>(null)
    mocks.refresh.mockReset()
    mocks.useTopModalDialog.mockReturnValue({
      topDialog,
      refresh: mocks.refresh,
    })
    useState<number>('notice-banner:height').value = 0
    useMessages().value = [{
      id: 1,
      title: 'Plan.docx is ready',
      type: 'info',
    }]
  })

  afterEach(() => {
    document.querySelectorAll('dialog.test-dialog').forEach((dialog) => {
      dialog.remove()
    })
  })

  function mountMessages() {
    return mountSuspended(Messages, {
      global: { stubs: { Teleport: true } },
    })
  }

  it('renders in place while no modal dialog is open', async () => {
    const wrapper = await mountMessages()
    const teleport = wrapper.get('teleport-stub')

    expect(teleport.attributes('disabled')).toBe('true')
    expect(teleport.attributes('to')).toBe('body')
    expect(wrapper.findAll('[role="alert"]')).toHaveLength(1)
  })

  it('teleports into the open modal dialog so it stays clickable above it', async () => {
    const dialog = document.createElement('dialog')

    dialog.className = 'test-dialog'
    document.body.appendChild(dialog)

    const wrapper = await mountMessages()

    topDialog.value = dialog
    await wrapper.vm.$nextTick()

    const teleport = wrapper.get('teleport-stub')

    expect(teleport.attributes('disabled')).toBe('false')
    expect(teleport.attributes('to')).toContain('test-dialog')
  })

  it('revalidates the dialog target whenever a message is added', async () => {
    const dialog = document.createElement('dialog')

    dialog.className = 'test-dialog'
    document.body.appendChild(dialog)
    topDialog.value = dialog
    mocks.refresh.mockImplementation(() => {
      if (!dialog.isConnected) {
        topDialog.value = null
      }
    })

    const wrapper = await mountMessages()

    dialog.remove()
    useMessages().value = [
      ...useMessages().value,
      { id: 2, title: 'Another', type: 'info' },
    ]
    await wrapper.vm.$nextTick()

    expect(mocks.refresh).toHaveBeenCalled()
    expect(wrapper.get('teleport-stub').attributes('disabled')).toBe('true')
    expect(wrapper.get('teleport-stub').attributes('to')).toBe('body')
  })

  it('moves back to the page when the dialog closes', async () => {
    const dialog = document.createElement('dialog')

    dialog.className = 'test-dialog'
    document.body.appendChild(dialog)
    topDialog.value = dialog

    const wrapper = await mountMessages()

    topDialog.value = null
    await wrapper.vm.$nextTick()

    expect(wrapper.get('teleport-stub').attributes('disabled')).toBe('true')
  })

  it('starts below the legal notice banner so it never covers it', async () => {
    useState<number>('notice-banner:height').value = 56

    const wrapper = await mountMessages()
    const container = wrapper.get('.js-messages')

    expect(container.attributes('style')).toContain('--messages-top: 64px')
    expect(container.classes()).toContain('top-(--messages-top)')
  })

  it('sits at the top when no banner shows', async () => {
    useState<number>('notice-banner:height').value = 0

    const wrapper = await mountMessages()

    expect(wrapper.get('.js-messages').attributes('style'))
      .toContain('--messages-top: 0px')
  })

  it('ignores the banner height inside a modal dialog', async () => {
    const dialog = document.createElement('dialog')

    dialog.className = 'test-dialog'
    document.body.appendChild(dialog)
    topDialog.value = dialog
    useState<number>('notice-banner:height').value = 56

    const wrapper = await mountMessages()

    expect(wrapper.get('.js-messages').attributes('style'))
      .toContain('--messages-top: 0px')
  })
})
