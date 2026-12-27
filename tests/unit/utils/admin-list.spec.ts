import { describe, expect, it } from 'vitest'
import {
  formatAdminChangeTime,
  formatAdminListRange,
  parseAdminListPage,
} from '~/utils/admin-list'

describe('admin list utils', () => {
  it('reads the page number from the query and falls back to 1', () => {
    expect(parseAdminListPage('3')).toBe(3)
    expect(parseAdminListPage(['4', '5'])).toBe(4)

    for (const value of [undefined, '0', '-2', 'abc']) {
      expect(parseAdminListPage(value)).toBe(1)
    }
  })

  it('names the rows of the page', () => {
    const list = { page: 2, pageSize: 25, total: 52 }

    expect(formatAdminListRange(list, 25)).toBe('26 to 50 of 52')
    expect(formatAdminListRange(list, 0)).toBe('')
  })

  it('formats change times in UTC with minutes', () => {
    expect(formatAdminChangeTime(Date.UTC(2026, 11, 14, 23, 23, 15) / 1000))
      .toBe('2026-12-14 23:23 UTC')
  })
})
