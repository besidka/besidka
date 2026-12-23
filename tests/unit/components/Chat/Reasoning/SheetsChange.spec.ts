import { mountSuspended } from '@nuxt/test-utils/runtime'
import { describe, expect, it } from 'vitest'
import SheetsChange from '../../../../../app/components/Chat/Reasoning/SheetsChange.vue'
import {
  GOOGLE_SHEETS_EDIT_TOOL_NAME,
  readSheetsApprovalView,
} from '#shared/utils/google-sheets-edit'

function testId(name: string): string {
  return `[data-testid="reasoning-approval-step-sheets-change-${name}"]`
}

describe('Chat/Reasoning/SheetsChange', () => {
  it('shows where each change goes, the old value and the new one',
    async () => {
      const view = readSheetsApprovalView(GOOGLE_SHEETS_EDIT_TOOL_NAME, {
        fileId: 'f_1',
        changes: [
          {
            type: 'set_cell',
            tab: 'Hours',
            cell: 'D4',
            before: '=SUM(D2:D3)',
            after: '5',
          },
          {
            type: 'set_cell',
            tab: 'Hours',
            cell: 'D5',
            before: '',
            after: 'New',
          },
          {
            type: 'set_cell',
            tab: 'Hours',
            cell: 'D6',
            before: '  ',
            after: '',
          },
          {
            type: 'set_format',
            tab: 'Hours',
            range: 'D2:D70',
            format: 'General',
          },
          { type: 'set_format', tab: 'Hours', range: 'E:E', format: '0.00' },
        ],
      })

      expect(view).not.toBeNull()

      const wrapper = await mountSuspended(SheetsChange, {
        props: { view: view! },
      })
      const items = wrapper.findAll(testId('item'))

      expect(items).toHaveLength(5)
      expect(items[0]!.text()).toContain('1. Hours, D4')
      expect(items[0]!.get(testId('before')).text()).toBe('=SUM(D2:D3)')
      expect(items[0]!.get(testId('after')).text()).toBe('5')
      expect(items[1]!.get(testId('before')).text()).toBe('(empty)')
      expect(items[3]!.find(testId('before')).exists()).toBe(false)
      expect(items[2]!.get(testId('before')).text()).toBe('(spaces)')
      expect(items[2]!.get(testId('after')).text()).toBe('(empty)')
      expect(items[3]!.text()).toContain('Hours, D2:D70: number format')
      expect(items[3]!.get(testId('after')).text()).toContain('Automatic')
      expect(items[4]!.get(testId('after')).text()).toBe('0.00')
      expect(wrapper.get(testId('note')).text()).toContain('version history')
    })
})
