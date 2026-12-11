import { beforeEach, describe, expect, it, vi } from 'vitest'
import { ref } from 'vue'
import { mockNuxtImport, mountSuspended } from '@nuxt/test-utils/runtime'
import StatCard from '../../../../app/components/landing/StatCard.vue'

const mocks = vi.hoisted(() => ({
  useLazyFetch: vi.fn(),
}))

mockNuxtImport('useLazyFetch', () => mocks.useLazyFetch)

function makeInjectedStats(
  data: Record<string, unknown> | null,
  pending = false,
) {
  return {
    data: ref(data),
    pending: ref(pending),
  }
}

describe('StatCard.vue', () => {
  beforeEach(() => {
    mocks.useLazyFetch.mockReturnValue({
      data: ref(null),
      pending: ref(false),
    })
  })

  it('renders the real value when injected stats provide it', async () => {
    const injected = makeInjectedStats({ users: 1234, chats: 56 })
    const wrapper = await mountSuspended(StatCard, {
      props: { metric: 'users', label: 'Users' },
      global: {
        provide: { 'stat-grid-data': injected },
      },
    })

    const span = wrapper.find('span.tabular-nums')

    expect(span.exists()).toBe(true)
    expect(span.text()).toBe('1.2K')
  })

  it('renders the em-dash when stats data is null (error/missing)', async () => {
    const injected = makeInjectedStats(null, false)
    const wrapper = await mountSuspended(StatCard, {
      props: { metric: 'users', label: 'Users' },
      global: {
        provide: { 'stat-grid-data': injected },
      },
    })

    const span = wrapper.find('span.tabular-nums')

    expect(span.exists()).toBe(true)
    expect(span.text()).toBe('—')
  })

  it('renders the em-dash when the specific metric key is absent', async () => {
    const injected = makeInjectedStats({ chats: 99 })
    const wrapper = await mountSuspended(StatCard, {
      props: { metric: 'users', label: 'Users' },
      global: {
        provide: { 'stat-grid-data': injected },
      },
    })

    const span = wrapper.find('span.tabular-nums')

    expect(span.text()).toBe('—')
  })

  it('renders a skeleton while data is still loading', async () => {
    const injected = makeInjectedStats(null, true)
    const wrapper = await mountSuspended(StatCard, {
      props: { metric: 'chats', label: 'Chats' },
      global: {
        provide: { 'stat-grid-data': injected },
      },
    })

    expect(wrapper.find('.skeleton').exists()).toBe(true)
    expect(wrapper.find('span.tabular-nums').exists()).toBe(false)
  })

  it('NEVER renders hardcoded fallback numbers (regression guard)', async () => {
    const injected = makeInjectedStats(null, false)
    const wrapper = await mountSuspended(StatCard, {
      props: { metric: 'users', label: 'Users' },
      global: {
        provide: { 'stat-grid-data': injected },
      },
    })

    const html = wrapper.html()

    expect(html).not.toContain('>100<')
    expect(html).not.toContain('>1000<')
    expect(html).not.toContain('>5000<')
    expect(html).not.toContain('>1K<')
    expect(html).not.toContain('>5K<')
  })

  it('formats compact numbers correctly for chats metric', async () => {
    const injected = makeInjectedStats({ chats: 5678 })
    const wrapper = await mountSuspended(StatCard, {
      props: { metric: 'chats', label: 'Chats', format: 'compact' },
      global: {
        provide: { 'stat-grid-data': injected },
      },
    })

    const span = wrapper.find('span.tabular-nums')

    expect(span.text()).toBe('5.7K')
  })

  it('renders the sharedChats metric from injected stats', async () => {
    const injected = makeInjectedStats({ sharedChats: 50 })
    const wrapper = await mountSuspended(StatCard, {
      props: { metric: 'sharedChats', label: 'Conversations shared' },
      global: {
        provide: { 'stat-grid-data': injected },
      },
    })

    const span = wrapper.find('span.tabular-nums')

    expect(span.text()).toBe('50')
  })

  it('renders the generatedImages metric from injected stats', async () => {
    const injected = makeInjectedStats({ generatedImages: 42 })
    const wrapper = await mountSuspended(StatCard, {
      props: {
        metric: 'generatedImages',
        label: 'Images generated',
      },
      global: {
        provide: { 'stat-grid-data': injected },
      },
    })

    const span = wrapper.find('span.tabular-nums')

    expect(span.text()).toBe('42')
    expect(mocks.useLazyFetch).toHaveBeenCalledWith('/api/v1/stats', {
      immediate: false,
      query: { v: 'feature-stats-2' },
    }, expect.any(String))
  })

  it('formats full numbers correctly when format is full', async () => {
    const injected = makeInjectedStats({ messages: 12345 })
    const wrapper = await mountSuspended(StatCard, {
      props: { metric: 'messages', label: 'Messages', format: 'full' },
      global: {
        provide: { 'stat-grid-data': injected },
      },
    })

    const span = wrapper.find('span.tabular-nums')

    expect(span.text()).toBe('12,345')
  })

  it('renders the label text', async () => {
    const injected = makeInjectedStats({ files: 10 })
    const wrapper = await mountSuspended(StatCard, {
      props: { metric: 'files', label: 'Files uploaded' },
      global: {
        provide: { 'stat-grid-data': injected },
      },
    })

    expect(wrapper.find('p').text()).toBe('Files uploaded')
  })

  it('sets aria-label to unavailable when value is em-dash', async () => {
    const injected = makeInjectedStats(null, false)
    const wrapper = await mountSuspended(StatCard, {
      props: { metric: 'users', label: 'Users' },
      global: {
        provide: { 'stat-grid-data': injected },
      },
    })

    const span = wrapper.find('span.tabular-nums')

    expect(span.attributes('aria-label')).toBe('Users unavailable')
  })

  it('shows a green rise against the previous 30 days', async () => {
    const injected = makeInjectedStats({
      users: 263,
      changes: { users: { recent: 63, previous: 47 } },
    })
    const wrapper = await mountSuspended(StatCard, {
      props: { metric: 'users', label: 'Users' },
      global: {
        provide: { 'stat-grid-data': injected },
      },
    })

    const change = wrapper.find('[data-testid="stat-change"]')
    const percent = wrapper.find('[data-testid="stat-change-percent"]')

    expect(change.text()).toContain('+63')
    expect(percent.text()).toContain('+34%')
    expect(percent.classes()).toContain('badge-success')
    expect(percent.classes()).toContain('grayscale-50')
    expect(percent.classes()).toContain('[@media(hover:hover)]:grayscale')
    expect(change.find('.sr-only').text()).toBe(
      '63 new in the last 30 days, 34% more than the 30 days before',
    )
  })

  it('hides the badge on a fall but keeps it for screen readers',
    async () => {
      const injected = makeInjectedStats({
        projects: 53,
        changes: { projects: { recent: 9, previous: 44 } },
      })
      const wrapper = await mountSuspended(StatCard, {
        props: { metric: 'projects', label: 'Projects' },
        global: {
          provide: { 'stat-grid-data': injected },
        },
      })

      expect(wrapper.find('[data-testid="stat-change"]').text())
        .toContain('+9')
      expect(wrapper.find('[data-testid="stat-change-percent"]').exists())
        .toBe(false)
      expect(wrapper.find('.sr-only').text()).toBe(
        '9 new in the last 30 days, 80% fewer than the 30 days before',
      )
    })

  it('shows the difference instead of a percentage under 5 earlier items',
    async () => {
      const injected = makeInjectedStats({
        sharedChats: 27,
        changes: { sharedChats: { recent: 2, previous: 1 } },
      })
      const wrapper = await mountSuspended(StatCard, {
        props: { metric: 'sharedChats', label: 'Shared' },
        global: {
          provide: { 'stat-grid-data': injected },
        },
      })

      const badge = wrapper.find('[data-testid="stat-change-percent"]')

      expect(badge.text()).toBe('+1')
      expect(badge.classes()).toContain('badge-success')
      expect(wrapper.find('.sr-only').text()).toBe(
        '2 new in the last 30 days, 1 more than the 30 days before',
      )
    })

  it('shows a New badge after an empty window',
    async () => {
      const injected = makeInjectedStats({
        skills: 12,
        changes: { skills: { recent: 12, previous: 0 } },
      })
      const wrapper = await mountSuspended(StatCard, {
        props: { metric: 'skills', label: 'Skills' },
        global: {
          provide: { 'stat-grid-data': injected },
        },
      })

      const badge = wrapper.find('[data-testid="stat-change-percent"]')

      expect(badge.text()).toBe('New')
      expect(badge.classes()).toContain('badge-success')
      expect(wrapper.find('.sr-only').text()).toBe(
        '12 new in the last 30 days, none in the 30 days before',
      )
    })

  it('shows no badge when both windows are empty', async () => {
    const injected = makeInjectedStats({
      researches: 1,
      changes: { researches: { recent: 0, previous: 0 } },
    })
    const wrapper = await mountSuspended(StatCard, {
      props: { metric: 'researches', label: 'Research' },
      global: {
        provide: { 'stat-grid-data': injected },
      },
    })

    expect(wrapper.find('[data-testid="stat-change"]').text())
      .toContain('+0')
    expect(wrapper.find('[data-testid="stat-change-percent"]').exists())
      .toBe(false)
  })

  it('hides the badge when both windows are equal', async () => {
    const injected = makeInjectedStats({
      chats: 40,
      changes: { chats: { recent: 5, previous: 5 } },
    })
    const wrapper = await mountSuspended(StatCard, {
      props: { metric: 'chats', label: 'Chats' },
      global: {
        provide: { 'stat-grid-data': injected },
      },
    })

    expect(wrapper.find('[data-testid="stat-change"]').text())
      .toContain('+5')
    expect(wrapper.find('[data-testid="stat-change-percent"]').exists())
      .toBe(false)
    expect(wrapper.find('.sr-only').text()).toBe(
      '5 new in the last 30 days, the same as the 30 days before',
    )
  })

  it('hides the change line when the metric has no change data', async () => {
    const injected = makeInjectedStats({ files: 10, changes: {} })
    const wrapper = await mountSuspended(StatCard, {
      props: { metric: 'files', label: 'Files' },
      global: {
        provide: { 'stat-grid-data': injected },
      },
    })

    expect(wrapper.find('[data-testid="stat-change"]').exists()).toBe(false)
  })
})
