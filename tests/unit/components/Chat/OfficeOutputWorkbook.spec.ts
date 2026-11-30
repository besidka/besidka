import { mountSuspended } from '@nuxt/test-utils/runtime'
import { enableAutoUnmount } from '@vue/test-utils'
import { afterEach, describe, expect, it } from 'vitest'
import OfficeOutputWorkbook from '../../../../app/components/Chat/OfficeOutputWorkbook.vue'
import { parseWorkbookMap } from '../../../../app/utils/workbook-map-view'

enableAutoUnmount(afterEach)

function mapOf(sheets: string[]): string {
  return ['# Workbook map', ...sheets].join('\n\n')
}

const salesSheet = [
  '## Sheet: Sales',
  'Used range A1:B3.',
].join('\n') + '\n\n' + [
  '### Formulas',
  '- B2:B3 ↓ =A2*2',
].join('\n') + '\n\n' + [
  '### Number formats',
  '- 0.00: B2:B3',
].join('\n') + '\n\n' + [
  '### Values',
  '#,A,B',
  '1,Item,Total',
  '2,Pen,3',
  '3,Ink,8',
].join('\n')

const costsSheet = [
  '## Sheet: Costs',
  '### Values',
  '#,A',
  '1,Rent',
].join('\n')

async function mountMap(text: string) {
  const workbook = parseWorkbookMap(text)

  if (!workbook) {
    throw new Error('The test map did not parse')
  }

  return mountSuspended(OfficeOutputWorkbook, { props: { workbook } })
}

describe('Chat/OfficeOutputWorkbook', () => {
  it('keeps every header and cell on one line', async () => {
    const wrapper = await mountMap(mapOf([salesSheet]))
    const cells = wrapper.findAll('thead th:not(:first-child), tbody td')

    expect(cells.length).toBeGreaterThan(0)

    for (const cell of cells) {
      expect(cell.classes()).toContain('whitespace-nowrap')
    }
  })

  it('shows a values table with row numbers and column letters', async () => {
    const wrapper = await mountMap(mapOf([salesSheet]))
    const table = wrapper.get('[data-testid="office-output-workbook-table"]')

    expect(table.attributes('role')).toBe('region')
    expect(table.attributes('tabindex')).toBe('0')
    expect(table.get('table').classes()).toEqual(expect.arrayContaining([
      'table',
      'table-xs',
      'table-pin-rows',
    ]))
    expect(table.findAll('thead th').map(cell => cell.text()))
      .toEqual(['Row', 'A', 'B'])

    const rows = wrapper.findAll('[data-testid="office-output-workbook-row"]')

    expect(rows).toHaveLength(3)
    expect(rows[1]?.findAll('th, td').map(cell => cell.text()))
      .toEqual(['2', 'Pen', '3'])
  })

  it('shows one sheet as a heading, without tabs', async () => {
    const wrapper = await mountMap(mapOf([salesSheet]))

    expect(wrapper.find('[data-testid="office-output-workbook-tabs"]').exists())
      .toBe(false)
    expect(wrapper.get('[data-testid="office-output-workbook-sheet-name"]')
      .text()).toBe('Sales')
  })

  it('never shows the legend written for the model', async () => {
    const wrapper = await mountMap([
      '# Workbook map',
      'How to read this map: cells use A1 notation.',
      salesSheet,
    ].join('\n\n'))

    expect(wrapper.text()).not.toContain('How to read this map')
    expect(wrapper.text()).not.toContain('Workbook map')
  })

  it('says the values are as saved and not recalculated', async () => {
    const wrapper = await mountMap(mapOf([salesSheet]))

    expect(wrapper.get('[data-testid="office-output-workbook-disclaimer"]')
      .text())
      .toBe('Values as last saved in the file; formulas are not recalculated.')
  })

  it('lists formulas and number formats in collapsed details', async () => {
    const wrapper = await mountMap(mapOf([salesSheet]))
    const sections = wrapper.findAll(
      '[data-testid="office-output-workbook-section"]',
    )

    expect(sections.map((section) => {
      return section.get('summary').text().replace(/\s+/g, ' ')
    }))
      .toEqual(['Formulas (1)', 'Number formats (1)'])
    expect(sections.every((section) => {
      return section.attributes('open') === undefined
    })).toBe(true)
    expect(sections[0]?.get('li').text()).toBe('B2:B3 ↓ =A2*2')
    expect(sections[1]?.get('li').text()).toBe('0.00: B2:B3')
  })

  it('shows sheets as tabs on one row and switches between them',
    async () => {
      const wrapper = await mountMap(mapOf([salesSheet, costsSheet]))
      const tabs = wrapper.get('[data-testid="office-output-workbook-tabs"]')

      expect(tabs.classes()).toEqual(expect.arrayContaining([
        'tabs',
        'tabs-box',
        'flex-nowrap',
        'overflow-x-auto',
      ]))
      expect(tabs.attributes('role')).toBe('tablist')

      const first = wrapper.get('[data-testid="office-output-workbook-tab-0"]')
      const second = wrapper.get('[data-testid="office-output-workbook-tab-1"]')

      expect(first.attributes('aria-selected')).toBe('true')
      expect(wrapper.findAll('[data-testid="office-output-workbook-row"]'))
        .toHaveLength(3)

      await second.trigger('click')

      expect(second.attributes('aria-selected')).toBe('true')
      expect(first.attributes('aria-selected')).toBe('false')
      expect(wrapper.findAll('[data-testid="office-output-workbook-row"]'))
        .toHaveLength(1)
      expect(wrapper.get('[data-testid="office-output-workbook-panel"]')
        .attributes('role')).toBe('tabpanel')
    })

  it('moves between tabs with the arrow keys', async () => {
    const wrapper = await mountMap(mapOf([salesSheet, costsSheet]))

    await wrapper.get('[data-testid="office-output-workbook-tabs"]')
      .trigger('keydown', { key: 'ArrowRight' })

    expect(wrapper.get('[data-testid="office-output-workbook-tab-1"]')
      .attributes('aria-selected')).toBe('true')
  })

  it('shows a cell as text, never as markup', async () => {
    const wrapper = await mountMap(mapOf([[
      '## Sheet: S',
      '### Values',
      '#,A',
      '1,<b>bold</b>',
    ].join('\n')]))
    const cell = wrapper.get('[data-testid="office-output-workbook-row"] td')

    expect(cell.text()).toBe('<b>bold</b>')
    expect(cell.find('b').exists()).toBe(false)
  })

  it('says how many rows and columns it left out', async () => {
    const header = ['#', ...Array.from({ length: 60 }, (_value, index) => {
      return `C${index}`
    })].join(',')
    const rows = Array.from({ length: 520 }, (_value, index) => {
      return `${index + 1},x`
    })
    const wrapper = await mountMap(mapOf([[
      '## Sheet: Big',
      '### Values',
      header,
      ...rows,
    ].join('\n')]))

    expect(wrapper.findAll('[data-testid="office-output-workbook-row"]'))
      .toHaveLength(500)
    expect(wrapper.get('[data-testid="office-output-workbook-limit"]').text())
      .toBe('Showing first 500 of 520 rows and first 50 of 60 columns.')
  })

  it('says a sheet has no values', async () => {
    const wrapper = await mountMap(mapOf(['## Sheet: Blank\nEmpty.']))

    expect(wrapper.find('[data-testid="office-output-workbook-table"]')
      .exists()).toBe(false)
    expect(wrapper.find('[data-testid="office-output-workbook-empty"]')
      .exists()).toBe(true)
  })

  it('shows the named ranges and a size cut', async () => {
    const wrapper = await mountMap([
      '# Workbook map',
      '## Named ranges\n- TaxRate = Sales!$C$1',
      salesSheet,
      '[Truncated: the map size limit was reached and the rest is not included.]',
    ].join('\n\n'))

    expect(wrapper.get('[data-testid="office-output-workbook-names"] li')
      .text()).toBe('TaxRate = Sales!$C$1')
    expect(wrapper.find('[data-testid="office-output-workbook-truncated"]')
      .exists()).toBe(true)
  })
})
