import { mountSuspended } from '@nuxt/test-utils/runtime'
import { describe, expect, it } from 'vitest'
import { getResearchPresetSegments } from '~/utils/deep-research'
import DeepResearchSection from '../../../../../app/components/ChatInput/ToolsMenu/DeepResearchSection.vue'

function mountSection(props: Record<string, unknown> = {}) {
  return mountSuspended(DeepResearchSection, {
    props: {
      isEnabled: false,
      blockedReason: '',
      isKeyMissing: false,
      preset: 'standard',
      presets: getResearchPresetSegments(true),
      ...props,
    },
  })
}

describe('ChatInput/ToolsMenu/DeepResearchSection', () => {
  it('turns the mode on and says when the price is shown', async () => {
    const wrapper = await mountSection()

    expect(wrapper.text()).toContain('You see the price before it starts')
    expect(wrapper.find('[data-testid="tools-research-add-key"]').exists())
      .toBe(false)

    await wrapper.get('[data-testid="tools-research-toggle"]').setValue(true)

    expect(wrapper.emitted('toggle')).toEqual([[true]])
  })

  it('offers the number of sources while the mode is on', async () => {
    const wrapper = await mountSection({ isEnabled: true })

    expect(wrapper.text()).toContain('60 sources')
    expect(wrapper.text()).toContain('200 sources')

    await wrapper.get('[data-testid="research-preset-max"]').trigger('change')

    expect(wrapper.emitted('select-preset')).toEqual([['max']])
  })

  it('cannot be turned on without a search key and links to it', async () => {
    const wrapper = await mountSection({
      isEnabled: true,
      blockedReason: 'Needs an Exa or Brave Search key',
      isKeyMissing: true,
    })
    const toggle = wrapper.get<HTMLInputElement>(
      '[data-testid="tools-research-toggle"]',
    )

    expect(toggle.element.disabled).toBe(true)
    expect(toggle.element.checked).toBe(false)
    expect(
      wrapper.get('[data-testid="tools-research-add-key"]')
        .attributes('href'),
    ).toBe('/profile/keys?tab=search')
  })
})
