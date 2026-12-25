import { describe, expect, it } from 'vitest'
import { mountSuspended } from '@nuxt/test-utils/runtime'
import ComparisonTable from '../../../../app/components/landing/ComparisonTable.vue'

function mountTable(heading?: string) {
  return mountSuspended(ComparisonTable, {
    props: {
      heading,
      columns: ['Besidka', 'Gemini', 'T3 Chat'],
      rows: [
        { label: 'Open source', values: ['yes', 'no', 'no'] },
        {
          label: 'Voice chats',
          values: ['yes', 'Yes, in the mobile app', 'Not listed by T3'],
        },
      ],
    },
  })
}

describe('ComparisonTable.vue', () => {
  it('keeps the table roles that the grid display would drop', async () => {
    const wrapper = await mountTable()

    expect(wrapper.get('table').attributes('role')).toBe('table')
    expect(wrapper.findAll('[role="columnheader"]')).toHaveLength(4)
    expect(wrapper.findAll('[role="rowheader"]')).toHaveLength(2)
    expect(wrapper.findAll('[role="cell"]')).toHaveLength(6)
  })

  it('gives a screen reader the whole value of a mark', async () => {
    const wrapper = await mountTable()
    const cells = wrapper.findAll('[role="cell"]').map((cell) => {
      return cell.text()
    })

    expect(cells).toEqual([
      'Yes',
      'No',
      'No',
      'Yes',
      'Yes, in the mobile app',
      'Not listed by T3',
    ])
  })

  it('shows a detail once, only in the row that has one', async () => {
    const wrapper = await mountTable()
    const details = wrapper.findAll(
      '[data-testid="landing-comparison-details"]',
    )

    expect(details).toHaveLength(1)
    expect(details[0]!.attributes('aria-hidden')).toBe('true')
    expect(details[0]!.text().replace(/\s+/g, ' '))
      .toBe('Gemini: In the mobile app.')
  })

  it('shows the topic as the first column header', async () => {
    const wrapper = await mountTable('Voice and images')

    expect(wrapper.get('[role="columnheader"]').text())
      .toBe('Voice and images')
  })
})
