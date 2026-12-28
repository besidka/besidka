import { beforeEach, describe, expect, it, vi } from 'vitest'
import { ref } from 'vue'
import { mockNuxtImport, mountSuspended } from '@nuxt/test-utils/runtime'
import StatGrid from '../../../../app/components/landing/StatGrid.vue'

const mocks = vi.hoisted(() => ({
  useLazyFetch: vi.fn(),
}))

mockNuxtImport('useLazyFetch', () => mocks.useLazyFetch)

const FIVE_METRICS = [
  { metric: 'users', label: 'Users' },
  { metric: 'chats', label: 'Chats' },
  { metric: 'messages', label: 'Messages' },
  { metric: 'files', label: 'Files' },
  { metric: 'sharedChats', label: 'Conversations shared' },
] as const

describe('StatGrid.vue', () => {
  beforeEach(() => {
    mocks.useLazyFetch.mockReturnValue({
      data: ref({
        users: 10,
        chats: 20,
        messages: 30,
        files: 40,
        uploadedFiles: 35,
        generatedImages: 5,
        sharedChats: 50,
      }),
      pending: ref(false),
    })
  })

  it('renders one card per metric including sharedChats', async () => {
    const wrapper = await mountSuspended(StatGrid, {
      props: { metrics: [...FIVE_METRICS] },
    })

    const labels = wrapper.findAll('p').map((paragraph) => {
      return paragraph.text()
    })

    expect(labels).toEqual([
      'Users',
      'Chats',
      'Messages',
      'Files',
      'Conversations shared',
    ])
    expect(mocks.useLazyFetch).toHaveBeenCalledWith('/api/v1/stats', {
      query: { v: 'feature-stats-2' },
    }, expect.any(String))
  })

  it('arranges 3 per row on md+ and 2 columns on mobile', async () => {
    const wrapper = await mountSuspended(StatGrid, {
      props: { metrics: [...FIVE_METRICS] },
    })

    const grid = wrapper.find('div.grid')

    expect(grid.classes()).toContain('md:grid-cols-12')
    expect(wrapper.findAll('.rounded-2xl').every((card) => {
      return card.classes().includes('md:col-span-4')
    })).toBe(true)
    expect(grid.classes()).toContain('grid-cols-2')
    expect(grid.classes()).not.toContain('md:grid-flow-col')
    expect(grid.classes()).not.toContain('md:auto-cols-fr')
  })

  it('makes the last card full-width below md when count is odd', async () => {
    const wrapper = await mountSuspended(StatGrid, {
      props: { metrics: [...FIVE_METRICS] },
    })

    const cards = wrapper.findAll('.rounded-2xl')

    expect(cards).toHaveLength(5)
    expect(cards[4]?.classes()).toContain('max-md:col-span-2')
    expect(cards[3]?.classes()).not.toContain('max-md:col-span-2')
  })

  it('does not stretch the last card when count is even', async () => {
    const wrapper = await mountSuspended(StatGrid, {
      props: { metrics: [...FIVE_METRICS.slice(0, 4)] },
    })

    const cards = wrapper.findAll('.rounded-2xl')

    expect(cards).toHaveLength(4)
    expect(cards[3]?.classes()).not.toContain('max-md:col-span-2')
  })

  it('puts four cards in the last row when one would be alone', async () => {
    const wrapper = await mountSuspended(StatGrid, {
      props: {
        metrics: Array.from({ length: 13 }, () => FIVE_METRICS[0]),
      },
    })

    const cards = wrapper.findAll('.rounded-2xl')

    expect(cards.map((card) => {
      return card.classes().includes('md:col-span-3')
    })).toEqual([
      ...Array.from({ length: 9 }, () => false),
      ...Array.from({ length: 4 }, () => true),
    ])
  })

  describe('an optional metric', () => {
    const metrics = [
      ...FIVE_METRICS.slice(0, 2),
      { metric: 'organizations', label: 'Organizations', isOptional: true },
    ] as const

    async function mountWith(data: Record<string, number> | null) {
      mocks.useLazyFetch.mockReturnValue({
        data: ref(data),
        pending: ref(false),
      })

      return await mountSuspended(StatGrid, {
        props: { metrics: [...metrics] },
      })
    }

    it.each([
      ['the answer does not have it', { users: 10, chats: 20 }],
      ['there is no answer', null],
    ])('is left out while %s', async (_name, data) => {
      const wrapper = await mountWith(data)

      expect(wrapper.findAll('.rounded-2xl')).toHaveLength(2)
      expect(wrapper.text()).not.toContain('Organizations')
    })

    it('shows a zero', async () => {
      const wrapper = await mountWith({
        users: 10, chats: 20, organizations: 0,
      })
      const cards = wrapper.findAll('.rounded-2xl')

      expect(cards).toHaveLength(3)
      expect(cards[2]?.text()).toContain('0')
      expect(cards[2]?.text()).toContain('Organizations')
      expect(cards[2]?.classes()).toContain('max-md:col-span-2')
    })
  })
})
