import { mountSuspended } from '@nuxt/test-utils/runtime'
import { describe, expect, it } from 'vitest'
import { h } from 'vue'
import InfoButton from '../../../../../app/components/ChatInput/ToolsMenu/InfoButton.vue'
import ToggleRow from '../../../../../app/components/ChatInput/ToolsMenu/ToggleRow.vue'

async function mountButton(isOpen: boolean) {
  return mountSuspended(InfoButton, {
    props: { label: 'About memory', isOpen, noteId: 'note' },
  })
}

describe('ChatInput/ToolsMenu/InfoButton', () => {
  it('names itself and points at the note it opens', async () => {
    const wrapper = await mountButton(true)

    expect(wrapper.attributes()).toMatchObject({
      'type': 'button',
      'aria-label': 'About memory',
      'aria-expanded': 'true',
      'aria-controls': 'note',
    })
  })

  it('asks to toggle the note without activating the row', async () => {
    const wrapper = await mountButton(false)
    const event = new MouseEvent('click', { bubbles: true, cancelable: true })

    wrapper.element.dispatchEvent(event)

    expect(wrapper.emitted('toggle')).toHaveLength(1)
    expect(event.defaultPrevented).toBe(true)
  })

  it('takes the height of its tap area from the row', async () => {
    const button = await mountButton(false)
    const row = await mountSuspended(ToggleRow, {
      props: { label: 'Use memory', modelValue: false },
    })

    expect(button.classes()).toEqual(expect.arrayContaining([
      'before:absolute',
      'before:inset-y-0',
      'before:w-12',
    ]))
    expect(button.classes()).not.toContain('relative')
    expect(row.classes()).toContain('relative')
  })

  it('leaves a press on the row text to the switch', async () => {
    const wrapper = await mountSuspended(ToggleRow, {
      props: { label: 'Use memory', modelValue: false },
      slots: {
        'label-extra': () => h(InfoButton, {
          label: 'About memory',
          isOpen: false,
          noteId: 'note',
        }),
      },
    })
    const switchId = wrapper.get('input').attributes('id')

    expect(switchId).toBeTruthy()
    expect(wrapper.attributes('for')).toBe(switchId)
  })
})
