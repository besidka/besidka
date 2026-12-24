import { mockNuxtImport, mountSuspended } from '@nuxt/test-utils/runtime'
import { describe, expect, it, vi } from 'vitest'
import type {
  GatewayCapabilityFilter,
  GatewayCapabilityFilterOption,
  ModelCategory,
} from '~/types/models-picker'
import FilterDropdown
  from '../../../../../app/components/ChatInput/ModelsTrigger/FilterDropdown.vue'

const mocks = vi.hoisted(() => ({
  onClickOutside: vi.fn(),
}))

mockNuxtImport('onClickOutside', () => mocks.onClickOutside)

const capabilityOptions: GatewayCapabilityFilterOption[] = [
  { value: 'reasoning', label: 'Reasoning', icon: 'lucide:brain' },
  { value: 'web-search', label: 'Web search', icon: 'lucide:globe' },
  { value: 'tool-calling', label: 'Tool calling', icon: 'lucide:wrench' },
]

async function mountFilterDropdown(
  selected: ModelCategory | null = null,
  visionOnly = false,
  capabilities: GatewayCapabilityFilter[] = [],
  options: { capabilityOptions?: GatewayCapabilityFilterOption[] } = {},
) {
  const wrapper = await mountSuspended(FilterDropdown, {
    props: {
      'modelValue': selected,
      'onUpdate:modelValue': (value: ModelCategory | null) => {
        wrapper.setProps({ modelValue: value })
      },
      'visionOnly': visionOnly,
      'onUpdate:visionOnly': (value: boolean) => {
        wrapper.setProps({ visionOnly: value })
      },
      'capabilities': capabilities,
      'onUpdate:capabilities': (value: GatewayCapabilityFilter[]) => {
        wrapper.setProps({ capabilities: value })
      },
      'capabilityOptions': options.capabilityOptions ?? [],
    },
  })

  return wrapper
}

function getClickOutsideHandler() {
  const handler = mocks.onClickOutside.mock.calls.at(-1)?.[1]

  expect(handler).toBeTypeOf('function')

  return handler as () => void
}

describe('ChatInput/ModelsTrigger/FilterDropdown', () => {
  it('gets a maximum height on a screen it does not fit', async () => {
    const wrapper = await mountFilterDropdown()
    const dropdown = wrapper.element as HTMLDetailsElement

    Object.defineProperty(wrapper.get('.menu').element, 'offsetHeight', {
      value: 100_000,
    })
    dropdown.open = true
    await wrapper.trigger('toggle')

    expect(dropdown.style.getPropertyValue('--dropdown-free-height'))
      .toMatch(/^-?[\d.]+px$/)
  })

  it('renders an option for every model category', async () => {
    const wrapper = await mountFilterDropdown()
    const menu = wrapper.get('[data-testid="models-picker-filter-menu"]')

    expect(menu.text()).toContain('Chat')
    expect(menu.text()).toContain('Deep research')
    expect(menu.text()).toContain('Image generation')
    expect(wrapper.find('[data-testid="models-picker-filter-chat"]').exists())
      .toBe(true)
    expect(
      wrapper.find('[data-testid="models-picker-filter-research"]').exists(),
    ).toBe(true)
    expect(
      wrapper.find(
        '[data-testid="models-picker-filter-image-generation"]',
      ).exists(),
    ).toBe(true)
  })

  it('marks only the selected category', async () => {
    const wrapper = await mountFilterDropdown('research')
    const research = wrapper.get(
      '[data-testid="models-picker-filter-research"]',
    )
    const chat = wrapper.get('[data-testid="models-picker-filter-chat"]')

    expect(research.attributes('aria-selected')).toBe('true')
    expect(chat.attributes('aria-selected')).toBe('false')
    expect(research.get('button').attributes('aria-pressed')).toBe('true')
    expect(chat.get('button').attributes('aria-pressed')).toBe('false')
  })

  it('selects a category on click and clears it on a second click', async () => {
    const wrapper = await mountFilterDropdown()
    const chat = wrapper.get('[data-testid="models-picker-filter-chat"]')

    await chat.trigger('click')

    expect(wrapper.emitted('update:modelValue')?.at(-1)).toEqual(['chat'])

    await wrapper.setProps({ modelValue: 'chat' })
    await wrapper.get('[data-testid="models-picker-filter-chat"]')
      .trigger('click')

    expect(wrapper.emitted('update:modelValue')?.at(-1)).toEqual([null])
  })

  it('replaces the active category when another one is selected', async () => {
    const wrapper = await mountFilterDropdown('chat')

    await wrapper.get('[data-testid="models-picker-filter-image-generation"]')
      .trigger('click')

    expect(wrapper.emitted('update:modelValue')?.at(-1))
      .toEqual(['image-generation'])
  })

  it('closes the dropdown when a category is selected', async () => {
    const wrapper = await mountFilterDropdown()
    const dropdown = wrapper.get('details')

    dropdown.element.open = true

    await wrapper.get('[data-testid="models-picker-filter-chat"]')
      .trigger('click')

    expect(dropdown.element.open).toBe(false)
  })

  it('leaves the trigger unbadged while no filter is applied', async () => {
    const wrapper = await mountFilterDropdown()
    const trigger = wrapper.get(
      '[data-testid="models-picker-filter-trigger"]',
    )

    expect(trigger.attributes('aria-label')).toBe('Filter models by category')
    expect(trigger.classes()).not.toContain('text-accent')
    expect(trigger.find('.badge').exists()).toBe(false)
  })

  it('badges the trigger while a category is applied', async () => {
    const wrapper = await mountFilterDropdown('chat')
    const trigger = wrapper.get(
      '[data-testid="models-picker-filter-trigger"]',
    )

    expect(trigger.classes()).toContain('text-accent')
    expect(trigger.find('.badge').exists()).toBe(true)
  })

  it('closes the open dropdown on escape', async () => {
    const wrapper = await mountFilterDropdown()
    const dropdown = wrapper.get('details')

    dropdown.element.open = true

    await dropdown.trigger('keydown', { key: 'Escape' })

    expect(dropdown.element.open).toBe(false)
  })

  it('disables the clear action until a category is selected', async () => {
    const wrapper = await mountFilterDropdown()
    const clear = wrapper.get('[data-testid="models-picker-filter-clear"]')

    expect(clear.classes()).toContain('menu-disabled')
    expect(clear.get('button').attributes('disabled')).toBeDefined()
    expect(clear.classes()).toContain('border-t')
    expect(clear.classes()).toContain('mt-1')
    expect(clear.classes()).toContain('pt-1')
  })

  it('clears the selected category and closes the dropdown', async () => {
    const wrapper = await mountFilterDropdown('chat')
    const dropdown = wrapper.get('details')
    const clear = wrapper.get('[data-testid="models-picker-filter-clear"]')

    dropdown.element.open = true

    expect(clear.classes()).not.toContain('menu-disabled')
    expect(clear.get('button').attributes('disabled')).toBeUndefined()

    await clear.get('button').trigger('click')

    expect(wrapper.emitted('update:modelValue')?.at(-1)).toEqual([null])
    expect(dropdown.element.open).toBe(false)
  })

  it('toggles vision-only on and off, closing the dropdown each time', async () => {
    const wrapper = await mountFilterDropdown()
    const dropdown = wrapper.get('details')
    const vision = wrapper.get('[data-testid="models-picker-filter-vision"]')

    dropdown.element.open = true
    await vision.get('button').trigger('click')

    expect(wrapper.emitted('update:visionOnly')?.at(-1)).toEqual([true])
    expect(dropdown.element.open).toBe(false)

    dropdown.element.open = true
    await vision.get('button').trigger('click')

    expect(wrapper.emitted('update:visionOnly')?.at(-1)).toEqual([false])
    expect(dropdown.element.open).toBe(false)
  })

  it('badges the trigger while only vision-only is applied', async () => {
    const wrapper = await mountFilterDropdown(null, true)
    const trigger = wrapper.get(
      '[data-testid="models-picker-filter-trigger"]',
    )

    expect(trigger.classes()).toContain('text-accent')
    expect(trigger.find('.badge').exists()).toBe(true)
  })

  it('enables the clear action while only vision-only is applied', async () => {
    const wrapper = await mountFilterDropdown(null, true)
    const clear = wrapper.get('[data-testid="models-picker-filter-clear"]')

    expect(clear.classes()).not.toContain('menu-disabled')
    expect(clear.get('button').attributes('disabled')).toBeUndefined()

    await clear.get('button').trigger('click')

    expect(wrapper.emitted('update:visionOnly')?.at(-1)).toEqual([false])
  })

  it('closes the open dropdown on an outside click', async () => {
    const wrapper = await mountFilterDropdown()
    const dropdown = wrapper.get('details')

    dropdown.element.open = true
    getClickOutsideHandler()()

    expect(dropdown.element.open).toBe(false)
  })

  it('leaves an already closed dropdown alone on an outside click', async () => {
    const wrapper = await mountFilterDropdown()
    const dropdown = wrapper.get('details')

    getClickOutsideHandler()()

    expect(dropdown.element.open).toBe(false)
  })

  describe('gateway capability filters', () => {
    it('renders no capability rows when no options are given', async () => {
      const wrapper = await mountFilterDropdown()

      expect(
        wrapper.find('[data-testid="models-picker-filter-reasoning"]')
          .exists(),
      ).toBe(false)
    })

    it('renders one row per capability option', async () => {
      const wrapper = await mountFilterDropdown(null, false, [], {
        capabilityOptions,
      })
      const menu = wrapper.get('[data-testid="models-picker-filter-menu"]')

      expect(menu.text()).toContain('Reasoning')
      expect(menu.text()).toContain('Web search')
      expect(menu.text()).toContain('Tool calling')
      expect(
        wrapper.find('[data-testid="models-picker-filter-reasoning"]')
          .exists(),
      ).toBe(true)
      expect(
        wrapper.find('[data-testid="models-picker-filter-web-search"]')
          .exists(),
      ).toBe(true)
      expect(
        wrapper.find('[data-testid="models-picker-filter-tool-calling"]')
          .exists(),
      ).toBe(true)
    })

    it('adds a capability filter on click and closes the dropdown', async () => {
      const wrapper = await mountFilterDropdown(null, false, [], {
        capabilityOptions,
      })
      const dropdown = wrapper.get('details')

      dropdown.element.open = true
      await wrapper.get('[data-testid="models-picker-filter-reasoning"]')
        .trigger('click')

      expect(wrapper.emitted('update:capabilities')?.at(-1))
        .toEqual([['reasoning']])
      expect(dropdown.element.open).toBe(false)
    })

    it('removes an active capability filter on a second click', async () => {
      const wrapper = await mountFilterDropdown(null, false, ['reasoning'], {
        capabilityOptions,
      })
      const reasoning = wrapper.get(
        '[data-testid="models-picker-filter-reasoning"]',
      )

      expect(reasoning.get('button').attributes('aria-pressed')).toBe('true')

      await reasoning.trigger('click')

      expect(wrapper.emitted('update:capabilities')?.at(-1)).toEqual([[]])
    })

    it('badges the trigger and enables Clear for a capability-only filter', async () => {
      const wrapper = await mountFilterDropdown(null, false, ['reasoning'], {
        capabilityOptions,
      })
      const trigger = wrapper.get(
        '[data-testid="models-picker-filter-trigger"]',
      )
      const clear = wrapper.get('[data-testid="models-picker-filter-clear"]')

      expect(trigger.classes()).toContain('text-accent')
      expect(trigger.find('.badge').exists()).toBe(true)
      expect(clear.classes()).not.toContain('menu-disabled')
      expect(clear.get('button').attributes('disabled')).toBeUndefined()
    })

    it('clears capability filters along with category and vision', async () => {
      const wrapper = await mountFilterDropdown(
        'chat',
        true,
        ['reasoning', 'tool-calling'],
        { capabilityOptions },
      )

      await wrapper.get('[data-testid="models-picker-filter-clear"]')
        .get('button')
        .trigger('click')

      expect(wrapper.emitted('update:modelValue')?.at(-1)).toEqual([null])
      expect(wrapper.emitted('update:visionOnly')?.at(-1)).toEqual([false])
      expect(wrapper.emitted('update:capabilities')?.at(-1)).toEqual([[]])
    })
  })
})
