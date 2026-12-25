import { mockNuxtImport, mountSuspended } from '@nuxt/test-utils/runtime'
import { describe, expect, it, vi } from 'vitest'
import type { CustomResearchJobView } from '#shared/types/research-custom.d'
import type { ResearchJobView } from '#shared/types/research.d'
import { getResearchCaps } from '#shared/utils/research-custom'
import DeepResearchPending from '../../../../app/components/Chat/DeepResearchPending.vue'

const useConfirmMock = vi.hoisted(() => {
  return vi.fn<() => Promise<{ label: string, index: number } | null>>(
    async () => null,
  )
})

mockNuxtImport('useConfirm', () => {
  return useConfirmMock
})

function createJob(
  overrides: Partial<ResearchJobView> = {},
): ResearchJobView {
  return {
    publicId: 'job-1',
    status: 'running',
    provider: 'openai',
    level: 'quick',
    modelId: 'o4-mini-deep-research',
    startedAt: Date.now(),
    error: null,
    resultMessageId: null,
    userMessageId: 'user-msg-1',
    answers: null,
    ...overrides,
  }
}

describe('Chat/DeepResearchPending', () => {
  it('shows the pending status before a job starts running', async () => {
    const wrapper = await mountSuspended(DeepResearchPending, {
      props: {
        job: createJob({ status: 'pending' }),
        elapsedMs: 0,
      },
    })

    expect(
      wrapper.get('[data-testid="research-pending-status"]').text(),
    ).toBe('Preparing your research…')
    expect(
      wrapper.find('[data-testid="research-pending-timer"]').exists(),
    ).toBe(false)
  })

  it('hides the timer while the job has not started yet', async () => {
    const wrapper = await mountSuspended(DeepResearchPending, {
      props: {
        job: createJob({ status: 'pending', startedAt: null }),
        elapsedMs: 0,
      },
    })

    expect(
      wrapper.find('[data-testid="research-pending-timer"]').exists(),
    ).toBe(false)
  })

  it('shows the running status, elapsed timer, and model + tier in the merged header', async () => {
    const wrapper = await mountSuspended(DeepResearchPending, {
      props: {
        job: createJob({ status: 'running' }),
        elapsedMs: 65_000,
      },
    })

    const status = wrapper.get('[data-testid="research-pending-status"]')

    expect(status.text()).toContain('Researching with')
    expect(status.text()).toContain('o4-mini Deep Research')
    expect(status.text()).toContain('Quick')
    expect(
      wrapper.get('[data-testid="research-pending-timer"]').text(),
    ).toBe('(1:05)')
  })

  it('renders an indeterminate progress bar while not terminal', async () => {
    const wrapper = await mountSuspended(DeepResearchPending, {
      props: {
        job: createJob({ status: 'running' }),
        elapsedMs: 65_000,
      },
    })

    const progress = wrapper.get('[data-testid="research-pending-progress"]')

    expect(progress.attributes('value')).toBeUndefined()
  })

  it('shows the OpenAI provider logo next to the status instead of a spinner', async () => {
    const wrapper = await mountSuspended(DeepResearchPending, {
      props: {
        job: createJob({ status: 'running' }),
        elapsedMs: 65_000,
      },
    })

    const statusRow = wrapper.get('[data-testid="research-pending-status"]')
      .element.parentElement
    const logo = statusRow?.querySelector('svg')

    expect(logo).not.toBeNull()
    expect(logo?.getAttribute('viewBox')).toBe('0 0 256 260')
    expect(
      wrapper.find('[data-testid="research-pending-progress"]').exists(),
    ).toBe(true)
  })

  it('shows the Gemini provider logo for a google job', async () => {
    const wrapper = await mountSuspended(DeepResearchPending, {
      props: {
        job: createJob({ status: 'running', provider: 'google' }),
        elapsedMs: 65_000,
      },
    })

    const statusRow = wrapper.get('[data-testid="research-pending-status"]')
      .element.parentElement
    const logo = statusRow?.querySelector('svg')

    expect(logo).not.toBeNull()
    expect(logo?.getAttribute('viewBox')).toBe('0 0 50 50')
  })

  it('does not render the progress bar in a terminal state', async () => {
    const wrapper = await mountSuspended(DeepResearchPending, {
      props: {
        job: createJob({ status: 'cancelled' }),
        elapsedMs: 0,
      },
    })

    expect(
      wrapper.find('[data-testid="research-pending-progress"]').exists(),
    ).toBe(false)
  })

  it('shows the time estimate pulled from the model research config', async () => {
    const wrapper = await mountSuspended(DeepResearchPending, {
      props: {
        job: createJob({
          status: 'running',
          modelId: 'o3-deep-research',
          level: 'thorough',
        }),
        elapsedMs: 0,
      },
    })

    expect(wrapper.text()).toContain('10–30 min')
  })

  it('renders the alert-info expectation before the progress bar', async () => {
    const wrapper = await mountSuspended(DeepResearchPending, {
      props: {
        job: createJob({ status: 'running' }),
        elapsedMs: 65_000,
      },
    })

    const expectation = wrapper.get(
      '[data-testid="research-pending-expectation"]',
    )
    const progress = wrapper.get('[data-testid="research-pending-progress"]')
    const position = expectation.element.compareDocumentPosition(
      progress.element,
    )

    expect(position & Node.DOCUMENT_POSITION_FOLLOWING).toBeTruthy()
  })

  it('renders the answers section between the expectation box and the progress bar', async () => {
    const wrapper = await mountSuspended(DeepResearchPending, {
      props: {
        job: createJob({
          status: 'running',
          answers: [
            {
              id: 'q1',
              question: 'What is your budget?',
              answer: 'Under $500',
            },
            {
              id: 'q2',
              question: 'Preferred brand?',
              answer: 'No preference',
            },
          ],
        }),
        elapsedMs: 65_000,
      },
    })

    const expectation = wrapper.get(
      '[data-testid="research-pending-expectation"]',
    )
    const answers = wrapper.get('[data-testid="research-pending-answers"]')
    const progress = wrapper.get('[data-testid="research-pending-progress"]')
    const afterExpectation = expectation.element.compareDocumentPosition(
      answers.element,
    )
    const beforeProgress = answers.element.compareDocumentPosition(
      progress.element,
    )

    expect(afterExpectation & Node.DOCUMENT_POSITION_FOLLOWING).toBeTruthy()
    expect(beforeProgress & Node.DOCUMENT_POSITION_FOLLOWING).toBeTruthy()
    expect(answers.text()).toContain('Your preferences')

    const rows = answers.findAll('[data-testid="research-pending-answer"]')

    expect(rows).toHaveLength(2)
    expect(rows[0]?.text()).toContain('What is your budget?')
    expect(rows[0]?.text()).toContain('Under $500')
    expect(rows[1]?.text()).toContain('Preferred brand?')
    expect(rows[1]?.text()).toContain('No preference')
  })

  it('hides the answers section when the job has no answers', async () => {
    const wrapper = await mountSuspended(DeepResearchPending, {
      props: {
        job: createJob({ status: 'running', answers: null }),
        elapsedMs: 65_000,
      },
    })

    expect(
      wrapper.find('[data-testid="research-pending-answers"]').exists(),
    ).toBe(false)
  })

  it('hides the answers section when the job has an empty answers array', async () => {
    const wrapper = await mountSuspended(DeepResearchPending, {
      props: {
        job: createJob({ status: 'running', answers: [] }),
        elapsedMs: 65_000,
      },
    })

    expect(
      wrapper.find('[data-testid="research-pending-answers"]').exists(),
    ).toBe(false)
  })

  it('hides the answers section while checking, even with answers present', async () => {
    const wrapper = await mountSuspended(DeepResearchPending, {
      props: {
        job: createJob({
          status: 'running',
          answers: [
            { id: 'q1', question: 'What is your budget?', answer: '$500' },
          ],
        }),
        elapsedMs: 65_000,
        checking: true,
      },
    })

    expect(
      wrapper.find('[data-testid="research-pending-answers"]').exists(),
    ).toBe(false)
  })

  it('emits cancel while running and hides the current-step section when no steps are provided', async () => {
    const wrapper = await mountSuspended(DeepResearchPending, {
      props: {
        job: createJob({ status: 'running' }),
        elapsedMs: 1000,
        recentSteps: [],
      },
    })

    expect(wrapper.text()).not.toContain('Step')
    expect(wrapper.find('[role="progressbar"]').exists()).toBe(false)
    expect(
      wrapper.find('[data-testid="research-current-step"]').exists(),
    ).toBe(false)

    await wrapper.get('[data-testid="research-cancel"]').trigger('click')

    expect(wrapper.emitted('cancel')).toHaveLength(1)
  })

  it('shows the newest research step with a parsed title', async () => {
    const wrapper = await mountSuspended(DeepResearchPending, {
      props: {
        job: createJob({ status: 'running' }),
        elapsedMs: 5_000,
        recentSteps: [
          {
            kind: 'thought',
            text: '**Assessing options** Comparing the top candidates'
              + ' in detail.',
          },
        ],
      },
    })

    const step = wrapper.get('[data-testid="research-current-step"]')

    expect(step.text()).toContain('Assessing options')
    expect(step.text()).not.toContain('Comparing the top candidates')
    expect(step.get('.iconify').classes()).toContain('i-lucide:brain')
  })

  it('keeps the timeline start column collapsed so steps span the full width', async () => {
    const wrapper = await mountSuspended(DeepResearchPending, {
      props: {
        job: createJob({ status: 'running' }),
        elapsedMs: 5_000,
        recentSteps: [{ kind: 'thought', text: 'Thinking.' }],
      },
    })

    expect(wrapper.get('ul.timeline').classes())
      .toContain('[&>li]:[--timeline-col-start:0]')
  })

  it('applies the blinking skeleton treatment to the newest step title', async () => {
    const wrapper = await mountSuspended(DeepResearchPending, {
      props: {
        job: createJob({ status: 'running' }),
        elapsedMs: 5_000,
        recentSteps: [
          { kind: 'search', text: 'best espresso machines 2026' },
        ],
      },
    })

    const step = wrapper.get('[data-testid="research-current-step"]')

    expect(step.find('.research-step-title-skeleton').exists()).toBe(true)
    expect(step.get('.iconify').classes()).toContain('i-lucide:search')
  })

  it('renders the rolling window oldest to newest, dimming older steps', async () => {
    const wrapper = await mountSuspended(DeepResearchPending, {
      props: {
        job: createJob({ status: 'running' }),
        elapsedMs: 5_000,
        recentSteps: [
          { kind: 'thought', text: 'First thought.' },
          { kind: 'search', text: 'second search query' },
          { kind: 'thought', text: 'Newest thought.' },
        ],
      },
    })

    const rows = wrapper.findAll('[data-testid="research-recent-step"]')

    expect(rows).toHaveLength(3)
    expect(rows[0]?.text()).toContain('First thought.')
    expect(rows[1]?.text()).toContain('second search query')
    expect(rows[2]?.text()).toContain('Newest thought.')

    expect(rows[0]?.get('.timeline-end').classes()).toContain('opacity-50')
    expect(rows[1]?.get('.timeline-end').classes()).toContain('opacity-50')
    expect(rows[2]?.get('.timeline-end').classes())
      .not.toContain('opacity-50')

    expect(rows[0]?.find('.research-step-title-skeleton').exists())
      .toBe(false)
    expect(rows[1]?.find('.research-step-title-skeleton').exists())
      .toBe(false)
    expect(rows[2]?.find('.research-step-title-skeleton').exists())
      .toBe(true)
  })

  it('drops the oldest step from the window once a 4th distinct step arrives', async () => {
    const wrapper = await mountSuspended(DeepResearchPending, {
      props: {
        job: createJob({ status: 'running' }),
        elapsedMs: 5_000,
        recentSteps: [
          { kind: 'search', text: 'second query' },
          { kind: 'read', text: 'https://example.com/third' },
          { kind: 'thought', text: 'Fourth thought.' },
        ],
      },
    })

    const rows = wrapper.findAll('[data-testid="research-recent-step"]')

    expect(rows).toHaveLength(3)
    expect(rows[0]?.text()).not.toContain('First thought.')
    expect(rows[2]?.text()).toContain('Fourth thought.')
  })

  it('renders the newest read step as a clickable button that opens via the confirm flow', async () => {
    useConfirmMock.mockReset().mockResolvedValue({ label: 'Open', index: 0 })

    const windowOpen = vi.spyOn(window, 'open').mockImplementation(() => null)

    const wrapper = await mountSuspended(DeepResearchPending, {
      props: {
        job: createJob({ status: 'running' }),
        elapsedMs: 5_000,
        recentSteps: [
          {
            kind: 'read',
            text: 'https://example.com/research/crdt-maturity',
          },
        ],
      },
    })

    const step = wrapper.get('[data-testid="research-current-step"]')
    const link = step.get('[data-testid="research-current-step-link"]')

    expect(link.element.tagName).toBe('BUTTON')
    expect(step.get('.iconify').classes()).toContain('i-lucide:link')
    expect(link.text()).toBe('example.com')
    expect(step.find('.research-step-title-skeleton').exists()).toBe(true)

    await link.trigger('click')
    await new Promise(resolve => setTimeout(resolve))
    await new Promise(resolve => setTimeout(resolve))
    await wrapper.vm.$nextTick()

    expect(useConfirmMock).toHaveBeenCalledWith(expect.objectContaining({
      text: 'Open example.com?',
    }))
    expect(windowOpen).toHaveBeenCalledWith(
      'https://example.com/research/crdt-maturity',
      '_blank',
      'noopener,noreferrer',
    )

    windowOpen.mockRestore()
  })

  it('dims an older read step but keeps it clickable', async () => {
    useConfirmMock.mockReset().mockResolvedValue(null)

    const windowOpen = vi.spyOn(window, 'open').mockImplementation(() => null)

    const wrapper = await mountSuspended(DeepResearchPending, {
      props: {
        job: createJob({ status: 'running' }),
        elapsedMs: 5_000,
        recentSteps: [
          { kind: 'read', text: 'https://example.com/older-read' },
          { kind: 'thought', text: 'Newest thought.' },
        ],
      },
    })

    const rows = wrapper.findAll('[data-testid="research-recent-step"]')
    const olderRow = rows[0]?.get('.timeline-end')
    const olderLink = rows[0]?.get('[data-testid="research-current-step-link"]')

    expect(olderRow?.classes()).toContain('opacity-50')
    expect(olderRow?.classes()).toContain('hover:opacity-100')

    await olderLink?.trigger('click')
    await new Promise(resolve => setTimeout(resolve))

    expect(useConfirmMock).toHaveBeenCalled()

    windowOpen.mockRestore()
  })

  it('renders the error state with message, why, and fix', async () => {
    const wrapper = await mountSuspended(DeepResearchPending, {
      props: {
        job: createJob({
          status: 'failed',
          error: {
            code: 'provider-unavailable',
            message: 'Research failed',
            why: 'The provider timed out.',
            fix: 'Try again in a few minutes.',
          },
        }),
        elapsedMs: 30_000,
      },
    })

    const errorBlock = wrapper.get('[data-testid="research-pending-error"]')

    expect(errorBlock.text()).toContain('Research failed')
    expect(errorBlock.text()).toContain('The provider timed out.')
    expect(errorBlock.text()).toContain('Try again in a few minutes.')
    expect(wrapper.find('[data-testid="research-cancel"]').exists())
      .toBe(false)
  })

  it('emits retry from the failed state', async () => {
    const wrapper = await mountSuspended(DeepResearchPending, {
      props: {
        job: createJob({
          status: 'failed',
          error: { code: 'unknown', message: 'Research failed' },
        }),
        elapsedMs: 0,
      },
    })

    await wrapper.get('[data-testid="research-retry"]').trigger('click')

    expect(wrapper.emitted('retry')).toHaveLength(1)
  })

  it('shows a neutral checking status and hides progress, expectation, current step, and cancel', async () => {
    const wrapper = await mountSuspended(DeepResearchPending, {
      props: {
        job: createJob({ status: 'running' }),
        elapsedMs: 65_000,
        checking: true,
        recentSteps: [
          { kind: 'search', text: 'best espresso machines 2026' },
        ],
      },
    })

    expect(
      wrapper.get('[data-testid="research-pending-status"]').text(),
    ).toBe('Checking research status…')
    expect(
      wrapper.find('[data-testid="research-pending-timer"]').exists(),
    ).toBe(false)
    expect(
      wrapper.find('[data-testid="research-pending-progress"]').exists(),
    ).toBe(false)
    expect(
      wrapper.find('[data-testid="research-pending-expectation"]').exists(),
    ).toBe(false)
    expect(
      wrapper.find('[data-testid="research-current-step"]').exists(),
    ).toBe(false)
    expect(wrapper.find('[data-testid="research-cancel"]').exists())
      .toBe(false)
    expect(wrapper.text()).not.toContain('This can take')
  })

  it('shows the merged header, progress, and expectation box once checking clears', async () => {
    const wrapper = await mountSuspended(DeepResearchPending, {
      props: {
        job: createJob({ status: 'running' }),
        elapsedMs: 65_000,
        checking: false,
      },
    })

    const status = wrapper.get('[data-testid="research-pending-status"]')

    expect(status.text()).toContain('Researching with')
    expect(status.text()).toContain('o4-mini Deep Research')
    expect(status.text()).toContain('Quick')
    expect(
      wrapper.find('[data-testid="research-pending-progress"]').exists(),
    ).toBe(true)

    const expectation = wrapper.get(
      '[data-testid="research-pending-expectation"]',
    )

    expect(expectation.classes()).toContain('alert-info')
    expect(expectation.classes()).toContain('alert-soft')
    expect(wrapper.find('[data-testid="research-cancel"]').exists())
      .toBe(true)
  })

  it('shows canceled text with no buttons at all', async () => {
    const wrapper = await mountSuspended(DeepResearchPending, {
      props: {
        job: createJob({ status: 'cancelled' }),
        elapsedMs: 0,
      },
    })

    const canceledBlock = wrapper.get(
      '[data-testid="research-pending-canceled"]',
    )

    expect(canceledBlock.text()).toBe('Research canceled by user')
    expect(wrapper.find('[data-testid="research-cancel"]').exists())
      .toBe(false)
    expect(wrapper.find('[data-testid="research-dismiss"]').exists())
      .toBe(false)
    expect(wrapper.find('[data-testid="research-retry"]').exists())
      .toBe(false)
  })

  it('keeps dismiss and retry on the failed state', async () => {
    const wrapper = await mountSuspended(DeepResearchPending, {
      props: {
        job: createJob({
          status: 'failed',
          error: { code: 'unknown', message: 'Research failed' },
        }),
        elapsedMs: 0,
      },
    })

    expect(wrapper.find('[data-testid="research-dismiss"]').exists())
      .toBe(true)
    expect(wrapper.find('[data-testid="research-retry"]').exists())
      .toBe(true)

    await wrapper.get('[data-testid="research-dismiss"]').trigger('click')

    expect(wrapper.emitted('dismiss')).toHaveLength(1)
  })

  describe('custom research', () => {
    function createCustom(
      overrides: Partial<CustomResearchJobView> = {},
    ): CustomResearchJobView {
      return {
        gatewayId: null,
        searchProvider: 'exa',
        preset: 'standard',
        caps: getResearchCaps('standard', 'exa'),
        costCapUsd: 0.5,
        progress: {
          phase: 'researching',
          sources: 34,
          segmentsDone: 3,
          segmentsPlanned: 8,
          searchCalls: 9,
          pageReads: 4,
          inputTokens: 1,
          outputTokens: 1,
          cachedInputTokens: 0,
          tokenCostUsd: 0.05,
          searchCostUsd: 0.07,
          hasUnknownCost: false,
        },
        isStopping: false,
        ...overrides,
      }
    }

    function mountCustom(custom: CustomResearchJobView) {
      return mountSuspended(DeepResearchPending, {
        props: {
          job: createJob({
            provider: 'deepseek',
            modelId: 'deepseek-flash',
            level: 'standard',
            custom,
          }),
          elapsedMs: 65_000,
        },
      })
    }

    it('shows the sources, the searches and the money so far', async () => {
      const wrapper = await mountCustom(createCustom())
      const progress = wrapper.get('[data-testid="research-pending-progress"]')

      expect(wrapper.get('[data-testid="research-pending-stats"]').text())
        .toBe('34 of 120 sources · 9 searches · $0.12 of $0.50')
      expect(progress.attributes('value')).toBe('3')
      expect(progress.attributes('max')).toBe('8')
      expect(wrapper.text()).toContain('up to 12 minutes')
      expect(wrapper.get('[data-testid="research-pending-status"]').text())
        .toContain('Standard')
    })

    it('can write the report before the research ends', async () => {
      const wrapper = await mountCustom(createCustom())

      await wrapper.get('[data-testid="research-stop"]').trigger('click')

      expect(wrapper.emitted('stop')).toHaveLength(1)
    })

    it('cannot stop before the first source or while it stops', async () => {
      const { progress } = createCustom()
      const early = await mountCustom(createCustom({
        progress: { ...progress!, sources: 0 },
      }))
      const stopping = await mountCustom(createCustom({ isStopping: true }))

      expect(early.find('[data-testid="research-stop"]').exists()).toBe(false)
      expect(stopping.find('[data-testid="research-stop"]').exists())
        .toBe(false)
      expect(stopping.get('[data-testid="research-pending-status"]').text())
        .toContain('Writing the report…')
    })
  })
})
