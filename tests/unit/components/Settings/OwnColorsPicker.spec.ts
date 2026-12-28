import { mountSuspended } from '@nuxt/test-utils/runtime'
import { enableAutoUnmount } from '@vue/test-utils'
import { afterEach, describe, expect, it } from 'vitest'
import type { ColorThemeChoice } from '#shared/utils/color-themes'
import OwnColorsPicker from '~/components/Settings/OwnColorsPicker.vue'

enableAutoUnmount(afterEach)

const FOREST: ColorThemeChoice = { accent: 'emerald', neutral: 'zinc' }

async function mountPicker(
  selected: ColorThemeChoice = FOREST,
  isReady = true,
) {
  return await mountSuspended(OwnColorsPicker, {
    props: { name: 'own', descriptionId: 'own-description', selected, isReady },
  })
}

function getValues(
  wrapper: Awaited<ReturnType<typeof mountPicker>>,
  selector: string,
): string[] {
  return wrapper.findAll(selector)
    .map(input => (input.element as HTMLInputElement).value)
}

describe('the picker of own colors', () => {
  it('links both groups to the text above them', async () => {
    const wrapper = await mountPicker()

    expect(wrapper.findAll('[role="radiogroup"]').map((group) => {
      return group.attributes('aria-describedby')
    })).toEqual(['own-description', 'own-description'])
  })

  it('offers 15 colors and 9 grays by name, without red and rose', async () => {
    const wrapper = await mountPicker()
    const accents = getValues(wrapper, 'input[name="own-accent"]')

    expect(accents).toHaveLength(15)
    expect(accents).not.toContain('red')
    expect(accents).not.toContain('rose')
    expect(accents).not.toContain('slate')
    expect(getValues(wrapper, 'input[name="own-neutral"]')).toHaveLength(9)
    expect(wrapper.get('label:has([value="fuchsia"])').text())
      .toBe('Fuchsia')
  })

  it('marks the pair that is on', async () => {
    const wrapper = await mountPicker()

    expect(getValues(wrapper, 'input:checked')).toEqual(['emerald', 'zinc'])

    await wrapper.setProps({ selected: { accent: 'slate', neutral: 'slate' } })

    expect(getValues(wrapper, 'input:checked')).toEqual(['slate'])
    expect(wrapper.findAll('[data-testid$="-selected"]')
      .map(mark => mark.attributes('data-testid')))
      .toEqual(['own-neutral-slate-selected'])
  })

  it('changes one color of the pair and keeps the other', async () => {
    const wrapper = await mountPicker()

    await wrapper.get('[data-testid="own-accent-violet"]').setValue()
    await wrapper.get('[data-testid="own-neutral-olive"]').setValue()

    expect(wrapper.emitted('pick')).toEqual([
      [{ accent: 'violet', neutral: 'zinc' }],
      [{ accent: 'emerald', neutral: 'olive' }],
    ])
  })

  it('shows each color in the page mode and next to the current other one',
    async () => {
      const wrapper = await mountPicker()
      const dot = wrapper.get('label:has([value="orange"]) [data-accent]')

      expect(dot.attributes()).toMatchObject({
        'data-accent': 'orange', 'data-neutral': 'zinc',
      })
      expect(dot.attributes('data-theme')).toBeTruthy()
    })

  it('offers nothing until the browser is ready', async () => {
    const wrapper = await mountPicker(FOREST, false)

    expect(wrapper.findAll('input')).toHaveLength(0)
    expect(wrapper.findAll('.skeleton')).toHaveLength(24)
  })
})
