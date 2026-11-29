import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import { mountSuspended } from '@nuxt/test-utils/runtime'
import { flushPromises } from '@vue/test-utils'
import {
  LEGAL_CHANGE_HISTORY_EMPTY_TEXT,
  buildLegalChangeHistoryItems,
} from '#shared/utils/legal-change-history'
import LegalChangeHistory from '../../../../app/components/content/LegalChangeHistory.vue'

vi.mock('#shared/utils/legal-change-history', async (importOriginal) => {
  const original = await importOriginal<
    typeof import('#shared/utils/legal-change-history')
  >()

  return {
    ...original,
    buildLegalChangeHistoryItems: vi.fn(original.buildLegalChangeHistoryItems),
  }
})

describe('LegalChangeHistory.vue', () => {
  beforeEach(() => {
    clearNuxtState('legal-change-history-rendered-at')
    vi.useFakeTimers({ toFake: ['Date'] })
    vi.setSystemTime(new Date('2026-11-05T00:00:00Z'))
  })

  afterEach(() => {
    vi.useRealTimers()
  })

  it('lists the first notice for the privacy policy with its dates', async () => {
    const wrapper = await mountSuspended(LegalChangeHistory, {
      props: { document: 'privacy-policy' },
    })
    const section = wrapper.find(
      '[data-testid="legal-change-history-2026-11-legal-notices"]',
    )

    expect(section.exists()).toBe(true)
    expect(section.find('strong').text()).toBe(
      'Announced 31 October 2026, in effect from 4 December 2026',
    )
    expect(section.findAll('time').map((time) => {
      return time.attributes('datetime')
    })).toEqual(['2026-10-31T06:00:00Z', '2026-12-04'])
    expect(section.findAll('li').length).toBeGreaterThanOrEqual(3)
    expect(wrapper.text()).toContain('Profile → Connected apps')
    expect(wrapper.find(
      '[data-testid="legal-change-history-note-2026-11-legal-notices"]',
    ).text()).toBe(
      'These features are already available; from 4 December 2026 they are '
      + 'part of the text you agree to.',
    )
  })

  it('says so when the document has no material change yet', async () => {
    const wrapper = await mountSuspended(LegalChangeHistory, {
      props: { document: 'cookie-policy' },
    })

    expect(wrapper.find('[data-testid="legal-change-history-empty"]').text())
      .toBe(LEGAL_CHANGE_HISTORY_EMPTY_TEXT)
    expect(wrapper.findAll('li')).toHaveLength(0)
  })

  it('shows nothing from a notice before it is published', async () => {
    vi.setSystemTime(new Date('2026-10-30T00:00:00Z'))

    const wrapper = await mountSuspended(LegalChangeHistory, {
      props: { document: 'privacy-policy' },
    })

    expect(wrapper.find('[data-testid="legal-change-history-empty"]').exists())
      .toBe(true)
  })

  it('renders with the time kept from the cached render, then the clock',
    async () => {
      const seededAt = '2026-10-30T23:30:00.000Z'
      const clockAt = '2026-10-31T07:00:00.000Z'

      vi.mocked(buildLegalChangeHistoryItems).mockClear()
      useState<string>('legal-change-history-rendered-at').value = seededAt
      vi.setSystemTime(new Date(clockAt))

      const wrapper = await mountSuspended(LegalChangeHistory, {
        props: { document: 'privacy-policy' },
      })

      await flushPromises()

      const renderTimes = vi.mocked(buildLegalChangeHistoryItems).mock.calls
        .map(([, now]) => {
          return (now as Date).toISOString()
        })

      expect(vi.mocked(buildLegalChangeHistoryItems).mock.results[0].value)
        .toEqual([])
      expect(renderTimes[0]).toBe(seededAt)
      expect(renderTimes.at(-1)).toBe(clockAt)
      expect(
        wrapper.find(
          '[data-testid="legal-change-history-2026-11-legal-notices"]',
        ).exists(),
      ).toBe(true)
    })
})
