import { mountSuspended } from '@nuxt/test-utils/runtime'
import { enableAutoUnmount } from '@vue/test-utils'
import { h, nextTick } from 'vue'
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import ScrollTabs from '../../../../app/components/ui/ScrollTabs.vue'

enableAutoUnmount(afterEach)

const LINKS = '<a class="tab">One</a><a class="tab tab-active">Two</a>'
const RADIOS = `
  <input type="radio" name="tabs" class="tab" aria-label="One">
  <input type="radio" name="tabs" class="tab" aria-label="Two" checked>
`

function mountTabs(
  slot: string,
  props: { as?: 'nav', size?: 'sm' | 'fluid' } = {},
) {
  return mountSuspended(ScrollTabs, {
    props: { active: 'two', ...props },
    attrs: { 'aria-label': 'Sections', 'class': 'mb-12' },
    slots: { default: () => h('div', { innerHTML: slot }) },
  })
}

describe('ui/ScrollTabs', () => {
  beforeEach(() => {
    vi.spyOn(HTMLElement.prototype, 'getBoundingClientRect')
      .mockImplementation(function (this: HTMLElement) {
        return this.matches('.tab-active, .tab:checked')
          ? new DOMRect(500, 0, 100, 48)
          : new DOMRect(0, 0, 300, 56)
      })
  })

  afterEach(() => {
    vi.restoreAllMocks()
    vi.unstubAllGlobals()
  })

  it('puts the name on the frame and the fade on the row inside', async () => {
    const wrapper = await mountTabs(LINKS, { as: 'nav' })
    const row = wrapper.get('[data-testid="scroll-tabs-row"]')

    expect(wrapper.element.tagName).toBe('NAV')
    expect(wrapper.attributes('aria-label')).toBe('Sections')
    expect(wrapper.classes()).toEqual(expect.arrayContaining([
      'tabs-box', 'tabs-sm', 'overflow-hidden', 'mb-12',
    ]))
    expect(wrapper.classes()).not.toContain('scroll-row')
    expect(row.classes()).toEqual(expect.arrayContaining([
      'scroll-row', 'tabs-sm', 'bg-transparent',
    ]))
  })

  it('gives every tab a 48 px touch area', async () => {
    const wrapper = await mountTabs(LINKS)

    expect(wrapper.get('[data-testid="scroll-tabs-row"]').classes())
      .toEqual(expect.arrayContaining([
        '*:shrink-0',
        'pointer-coarse:*:min-h-12',
        'pointer-coarse:*:min-w-12',
      ]))
  })

  it.each([
    ['link', LINKS],
    ['radio input', RADIOS],
  ])('scrolls the row to the open %s', async (_kind, slot) => {
    const wrapper = await mountTabs(slot)
    const row = wrapper.get('[data-testid="scroll-tabs-row"]').element

    expect(row.scrollLeft).toBe(400)
  })

  it('scrolls again only when the open tab changes', async () => {
    const wrapper = await mountTabs(LINKS)
    const row = wrapper.get('[data-testid="scroll-tabs-row"]').element

    row.scrollLeft = 0
    await wrapper.setProps({ size: 'fluid' })
    expect(row.scrollLeft).toBe(0)

    await wrapper.setProps({ active: 'one' })
    await nextTick()
    expect(row.scrollLeft).toBe(400)
  })

  it('scrolls to the open tab when a tab is added later', async () => {
    const callbacks: Array<() => void> = []
    const observe = vi.fn()

    vi.stubGlobal('MutationObserver', class {
      constructor(callback: () => void) {
        callbacks.push(callback)
      }

      observe = observe
      disconnect = vi.fn()
      takeRecords = vi.fn(() => [])
    })

    const wrapper = await mountTabs(LINKS)
    const row = wrapper.get('[data-testid="scroll-tabs-row"]').element

    expect(observe).toHaveBeenCalledWith(row, { childList: true })

    row.scrollLeft = 0
    callbacks.forEach(callback => callback())

    expect(row.scrollLeft).toBe(400)
  })
})
