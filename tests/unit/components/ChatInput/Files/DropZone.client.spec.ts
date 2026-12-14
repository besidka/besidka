import { mountSuspended } from '@nuxt/test-utils/runtime'
import { describe, expect, it } from 'vitest'
import { defineComponent, h, nextTick } from 'vue'
import DropZone from '../../../../../app/components/ChatInput/Files/DropZone.client.vue'

function dragFilesOverWindow() {
  const event = new Event('dragenter', { bubbles: true }) as DragEvent

  Object.defineProperty(event, 'dataTransfer', {
    value: { types: ['Files'] },
  })
  document.dispatchEvent(event)
}

describe('ChatInput/Files/DropZone', () => {
  it('keeps the chat text and teleports to body by default', async () => {
    const wrapper = await mountSuspended(DropZone, {
      attachTo: document.body,
    })

    const teleport = wrapper.find('teleport-stub')
    const overlay = wrapper.get('[data-testid="drop-zone-overlay"]')

    expect(teleport.attributes('to')).toBe('body')
    expect(teleport.attributes('disabled')).toBe('false')
    expect(overlay.text()).toContain('Drop files to upload')
    expect(overlay.text()).toContain('Files will be attached to your message')

    wrapper.unmount()
  })

  it('renders inside its parent with its own text when not teleported',
    async () => {
      const Host = defineComponent({
        render() {
          return h('dialog', { 'data-testid': 'host' }, [
            h(DropZone, {
              teleport: false,
              title: 'Drop the photo to upload',
              description: 'PNG, JPEG, WebP up to 5 MB',
            }),
          ])
        },
      })
      const wrapper = await mountSuspended(Host, { attachTo: document.body })
      const host = wrapper.get('[data-testid="host"]')
      const overlay = host.get('[data-testid="drop-zone-overlay"]')

      expect(overlay.text()).toContain('Drop the photo to upload')
      expect(overlay.text()).toContain('PNG, JPEG, WebP up to 5 MB')
      expect(overlay.classes()).toContain('hidden')

      dragFilesOverWindow()
      await nextTick()
      const activeOverlay = host.get('[data-testid="drop-zone-overlay"]')

      expect(activeOverlay.classes()).not.toContain('hidden')
      expect(activeOverlay.classes()).toContain('pointer-events-auto')

      wrapper.unmount()
    })

  it('tells its parent while files are over it', async () => {
    const wrapper = await mountSuspended(DropZone, {
      props: { teleport: false },
      attachTo: document.body,
    })

    dragFilesOverWindow()
    await nextTick()

    const overlay = wrapper.get('[data-testid="drop-zone-overlay"]')
    const event = new Event('dragenter', {
      bubbles: true,
      cancelable: true,
    }) as DragEvent

    Object.defineProperty(event, 'dataTransfer', {
      value: {
        types: ['Files'],
        items: [{ kind: 'file', type: 'image/png' }],
        files: [],
        dropEffect: 'none',
      },
    })
    overlay.element.dispatchEvent(event)
    await nextTick()

    expect(wrapper.emitted('active')?.at(-1)).toEqual([true])

    wrapper.unmount()
  })
  it('ignores a drag while another dialog is open', async () => {
    const dialog = document.createElement('dialog')

    dialog.setAttribute('open', '')
    document.body.appendChild(dialog)

    const wrapper = await mountSuspended(DropZone, {
      props: { teleport: false },
      attachTo: document.body,
    })

    dragFilesOverWindow()
    await nextTick()

    expect(
      wrapper.get('[data-testid="drop-zone-overlay"]').classes(),
    ).toContain('hidden')

    dialog.remove()
    dragFilesOverWindow()
    await nextTick()

    expect(
      wrapper.get('[data-testid="drop-zone-overlay"]').classes(),
    ).not.toContain('hidden')

    wrapper.unmount()
  })

  it('still reacts inside the open dialog that holds it', async () => {
    const Host = defineComponent({
      render() {
        return h('dialog', { 'open': true, 'data-testid': 'host' }, [
          h(DropZone, { teleport: false }),
        ])
      },
    })
    const wrapper = await mountSuspended(Host, { attachTo: document.body })

    dragFilesOverWindow()
    await nextTick()

    expect(
      wrapper.get('[data-testid="drop-zone-overlay"]').classes(),
    ).not.toContain('hidden')

    wrapper.unmount()
  })
})
