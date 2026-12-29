import { h } from 'vue'
import { mountSuspended } from '@nuxt/test-utils/runtime'
import { enableAutoUnmount } from '@vue/test-utils'
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import SidebarSubmenu from '../../../../app/components/Sidebar/Submenu.client.vue'

enableAutoUnmount(afterEach)

async function mountOpenMenu() {
  const wrapper = await mountSuspended(SidebarSubmenu, {
    attachTo: document.body,
    slots: {
      trigger: () => h('summary', { tabindex: 0 }, 'Menu'),
      default: () => h('a', { id: 'page', href: '#page' }, 'Page'),
      footer: () => [
        h('button', { id: 'switch', class: 'js-sidebar-menu-keep-open' }),
        h('button', { 'id': 'off', 'aria-disabled': 'true' }),
        h('button', { id: 'action' }),
      ],
    },
  })
  const details = wrapper.get('details')
  const element = details.element as HTMLDetailsElement

  expect(wrapper.find('#page').exists()).toBe(false)

  element.open = true
  await details.trigger('toggle')

  return { wrapper, element }
}

describe('Sidebar/Submenu', () => {
  beforeEach(() => {
    vi.spyOn(window, 'matchMedia').mockImplementation((query: string) => {
      return {
        matches: false,
        media: query,
        addEventListener: vi.fn(),
        removeEventListener: vi.fn(),
      } as unknown as MediaQueryList
    })
  })

  afterEach(() => {
    vi.restoreAllMocks()
  })

  it.each(['#page', '#action'])('closes after a click on %s', async (id) => {
    const { wrapper, element } = await mountOpenMenu()

    await wrapper.get(id).trigger('click')

    expect(element.open).toBe(false)
  })

  it.each(['#switch', '#off'])('stays open after a click on %s', async (id) => {
    const { wrapper, element } = await mountOpenMenu()

    await wrapper.get(id).trigger('click')

    expect(element.open).toBe(true)
  })

  it('closes on Esc while the pointer keeps it open', async () => {
    const { element } = await mountOpenMenu()

    window.dispatchEvent(new KeyboardEvent('keydown', { key: 'Escape' }))

    expect(element.open).toBe(false)
  })

  it('gives focus back to the button for a keyboard user', async () => {
    const { wrapper } = await mountOpenMenu()
    const action = wrapper.get('#action')

    ;(action.element as HTMLElement).focus()
    await action.trigger('click')

    expect(document.activeElement).toBe(wrapper.get('summary').element)
  })
})
