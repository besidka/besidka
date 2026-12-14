import { mountSuspended } from '@nuxt/test-utils/runtime'
import { describe, expect, it } from 'vitest'
import Pagination from '../../../../app/components/ui/Pagination.vue'

function toPage(page: number) {
  return { path: '/admin/users', query: { page: String(page) } }
}

async function mountPagination(page: number, pageCount: number) {
  return await mountSuspended(Pagination, {
    props: { page, pageCount, to: toPage },
  })
}

function readPageLabels(wrapper: Awaited<ReturnType<typeof mountPagination>>) {
  return wrapper.findAll('li').map((item) => {
    return item.text()
  })
}

describe('UiPagination', () => {
  it('renders nothing for a single page', async () => {
    const wrapper = await mountPagination(1, 1)

    expect(wrapper.find('[data-testid="pagination"]').exists()).toBe(false)
  })

  it('shows the first, last and neighboring pages with gaps', async () => {
    const wrapper = await mountPagination(6, 12)

    expect(readPageLabels(wrapper))
      .toEqual(['1', '…', '5', '6', '7', '…', '12'])
    expect(wrapper.find('[data-testid="pagination-page-6"]')
      .attributes('aria-current')).toBe('page')
    expect(wrapper.find('[data-testid="pagination-page-7"]')
      .attributes('href')).toBe('/admin/users?page=7')
    expect(wrapper.find('[data-testid="pagination-status"]').text())
      .toBe('Page 6 of 12')
  })

  it('links Previous and Next and disables them at the ends', async () => {
    const first = await mountPagination(1, 3)
    const last = await mountPagination(3, 3)

    expect(first.find('[data-testid="pagination-previous"]').exists())
      .toBe(false)
    expect(first.find('[data-testid="pagination-next"]').attributes('href'))
      .toBe('/admin/users?page=2')
    expect(last.find('[data-testid="pagination-next"]').exists()).toBe(false)
    expect(last.find('[data-testid="pagination-previous"]')
      .attributes('href')).toBe('/admin/users?page=2')
    expect(readPageLabels(last)).toEqual(['1', '2', '3'])
  })

  it('gives every link the 48x48 touch area', async () => {
    const wrapper = await mountPagination(2, 5)

    for (const link of wrapper.findAll('a.btn')) {
      expect(link.classes()).toContain('hitslop')
    }
  })
})
