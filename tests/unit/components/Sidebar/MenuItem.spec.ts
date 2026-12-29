import { mountSuspended } from '@nuxt/test-utils/runtime'
import { describe, expect, it, vi } from 'vitest'
import SidebarMenuItem from '../../../../app/components/Sidebar/MenuItem.vue'

describe('Sidebar/MenuItem', () => {
  it('is a link with a target and a button without one', async () => {
    const link = await mountSuspended(SidebarMenuItem, {
      props: { to: '/profile/keys', label: 'API keys', icon: 'lucide:key' },
    })

    expect(link.find('button').exists()).toBe(false)
    expect(link.get('a').text()).toBe('API keys')

    const button = await mountSuspended(SidebarMenuItem, {
      props: { label: 'Cookies', icon: 'lucide:cookie' },
    })

    expect(button.get('button').attributes('type')).toBe('button')
  })

  it('keeps a 48 px row and says when it is off', async () => {
    const onClick = vi.fn()
    const wrapper = await mountSuspended(SidebarMenuItem, {
      props: { label: 'Push', icon: 'lucide:bell', disabled: true, onClick },
    })
    const button = wrapper.get('button')

    expect(button.classes()).toContain('min-h-12')
    expect(button.attributes('aria-disabled')).toBe('true')

    await button.trigger('click')

    expect(onClick).not.toHaveBeenCalled()

    await wrapper.setProps({ disabled: false })
    await button.trigger('click')

    expect(onClick).toHaveBeenCalledOnce()
  })
})
