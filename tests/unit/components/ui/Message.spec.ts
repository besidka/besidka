import { mountSuspended } from '@nuxt/test-utils/runtime'
import { enableAutoUnmount } from '@vue/test-utils'
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import Message from '../../../../app/components/ui/Message.vue'
import { useMessages } from '../../../../app/composables/messages'
import type { MessageWithId } from '../../../../app/types/message.d'

enableAutoUnmount(afterEach)

const plain: MessageWithId = { id: 1, title: 'Saved', type: 'info' }
const linked: MessageWithId = {
  id: 2,
  title: 'Your research is ready',
  type: 'info',
  link: { to: '/chats/report', text: 'Open chat' },
}

describe('ui/Message', () => {
  beforeEach(() => {
    vi.useFakeTimers()
    useMessages().value = [linked, plain]
  })

  afterEach(() => {
    vi.useRealTimers()
  })

  async function mountMessage(message: MessageWithId) {
    return await mountSuspended(Message, {
      props: { message },
      attachTo: document.body,
    })
  }

  it('shows a button that opens the linked page', async () => {
    const wrapper = await mountMessage(linked)
    const link = wrapper.get('a')

    expect(wrapper.text()).toContain('Your research is ready')
    expect(link.text()).toBe('Open chat')
    expect(link.attributes('href')).toBe('/chats/report')
  })

  it('shows the description next to a link', async () => {
    const wrapper = await mountMessage({
      ...linked,
      description: 'It has 12 sources.',
    })

    expect(wrapper.text()).toContain('It has 12 sources.')
    expect(wrapper.get('a').text()).toBe('Open chat')
  })

  it('keeps a message with a link until it is closed', async () => {
    const wrapper = await mountMessage(linked)

    await vi.advanceTimersByTimeAsync(60_000)
    expect(useMessages().value).toContainEqual(linked)

    await wrapper.get('button').trigger('click')
    await vi.advanceTimersByTimeAsync(0)

    expect(useMessages().value).toEqual([plain])
  })

  it('leaves the focus where it is when the message has a link', async () => {
    const wrapper = await mountMessage(linked)

    expect(document.activeElement).not.toBe(wrapper.get('button').element)
  })

  it('focuses the close button and expires without a link', async () => {
    const wrapper = await mountMessage(plain)

    expect(document.activeElement).toBe(wrapper.get('button').element)

    await vi.advanceTimersByTimeAsync(11_000)

    expect(useMessages().value).toEqual([linked])
  })
})
