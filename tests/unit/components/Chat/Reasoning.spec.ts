import { mountSuspended, mockNuxtImport } from '@nuxt/test-utils/runtime'
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import { shallowRef } from 'vue'
import type { UIMessage } from 'ai'
import type { VueWrapper } from '@vue/test-utils'
import Reasoning from '../../../../app/components/Chat/Reasoning.vue'
import { expandReasoningSteps } from './Reasoning/expand-steps'
import { useSkillPreview } from '../../../../app/composables/composer-skills'
import { isThinkingActive } from '../../../../app/utils/reasoning'
import {
  WEB_SEARCH_AFTER_PRIVATE_READ_TEXT,
  WEB_SEARCH_BESIDE_PRIVATE_READ_TEXT,
  WEB_SEARCH_BESIDE_READ_STEP_TEXT,
  WEB_SEARCH_BLOCKED_AFTER_READ_TEXT,
  WEB_SEARCH_BLOCKED_STEP_TEXT,
  WEB_SEARCH_WITHHELD_ERROR_TEXT,
} from '#shared/utils/web-search-permission'

const mocks = vi.hoisted(() => ({
  useUserSetting: vi.fn(),
}))

mockNuxtImport('useUserSetting', () => mocks.useUserSetting)

function setReasoningUserSetting(
  stepsExpanded: boolean,
  stepsAutoHide: boolean,
) {
  mocks.useUserSetting.mockReturnValue({
    stepsExpanded: shallowRef<boolean>(stepsExpanded),
    stepsAutoHide: shallowRef<boolean>(stepsAutoHide),
  })
}

const multiStepReasoning = [
  '**Step 1**',
  '',
  'First body',
  '',
  '**Step 2**',
  '',
  'Second body',
].join('\n')

async function mountExpanded(
  ...args: Parameters<typeof mountSuspended<typeof Reasoning>>
) {
  const wrapper = await mountSuspended(...args)

  await expandReasoningSteps(wrapper)

  return wrapper
}

function createMessage(parts: UIMessage['parts']): UIMessage {
  return {
    id: 'msg-1',
    role: 'assistant',
    parts,
  } as UIMessage
}

function heldFor(parts: UIMessage['parts']): boolean {
  return isThinkingActive(parts)
}

function timerLabel(wrapper: VueWrapper): string {
  return wrapper.find('[data-testid="reasoning-timer-label"]').text()
}

function headerSpan(wrapper: VueWrapper) {
  return wrapper.get('summary').get('span.flex')
}

function isMainExpanded(wrapper: VueWrapper): boolean {
  return wrapper.get('details').element.hasAttribute('open')
}

async function mountSettledReasoning(text: string): Promise<VueWrapper> {
  const parts: UIMessage['parts'] = [
    { type: 'reasoning', text, state: 'done' },
  ]

  return await mountSuspended(Reasoning, {
    props: {
      message: createMessage(parts),
      status: 'ready',
      reasoningLevel: 'low',
      turnStartedAt: Date.now(),
      reasoningAccumulatedMs: 0,
      reasoningSegmentStartedAt: 0,
      isTurnThinkingHeld: heldFor(parts),
    },
    global: {
      stubs: {
        MDCCached: true,
      },
    },
  })
}

async function mountAndStartReasoning(
  turnStartedAt: number,
): Promise<VueWrapper> {
  const wrapper = await mountSuspended(Reasoning, {
    props: {
      message: createMessage([]),
      status: 'streaming',
      reasoningLevel: 'low',
      turnStartedAt,
      reasoningAccumulatedMs: 0,
      reasoningSegmentStartedAt: turnStartedAt,
      isTurnThinkingHeld: heldFor([]),
    },
  })

  const streamingParts: UIMessage['parts'] = [
    {
      type: 'reasoning',
      text: 'Thinking about the request.',
      state: 'streaming',
    },
  ]

  await wrapper.setProps({
    message: createMessage(streamingParts),
    isTurnThinkingHeld: heldFor(streamingParts),
  })
  await wrapper.vm.$nextTick()

  return wrapper
}

describe('Chat/Reasoning', () => {
  beforeEach(() => {
    vi.useFakeTimers()
    setReasoningUserSetting(true, true)
  })

  afterEach(() => {
    vi.useRealTimers()
  })

  it('shows 1s immediately once reasoning starts streaming', async () => {
    const wrapper = await mountAndStartReasoning(Date.now())

    expect(timerLabel(wrapper)).toBe('(1s)')
  })

  it('shows real elapsed time after a JS suspension, not tick count', async () => {
    const wrapper = await mountAndStartReasoning(Date.now())

    vi.setSystemTime(Date.now() + 45000)
    vi.advanceTimersByTime(1000)
    await wrapper.vm.$nextTick()

    expect(timerLabel(wrapper)).toBe('(46s)')
  })

  it('reports the real duration when reasoning finishes', async () => {
    const wrapper = await mountAndStartReasoning(Date.now())

    vi.setSystemTime(Date.now() + 9000)
    vi.advanceTimersByTime(1000)
    await wrapper.vm.$nextTick()

    await wrapper.setProps({
      message: createMessage([
        {
          type: 'reasoning',
          text: 'Thinking about the request.',
          state: 'done',
        },
        { type: 'text', text: 'Here is the answer.', state: 'streaming' },
      ]),
      reasoningAccumulatedMs: 10000,
      reasoningSegmentStartedAt: 0,
      isTurnThinkingHeld: false,
    })
    await wrapper.vm.$nextTick()

    expect(timerLabel(wrapper)).toBe('(10s)')
  })

  it('reports the same duration when text starts one tick before reasoning ends, matching DeepSeek wire order', async () => {
    const wrapper = await mountAndStartReasoning(Date.now())

    vi.setSystemTime(Date.now() + 9000)
    vi.advanceTimersByTime(1000)
    await wrapper.vm.$nextTick()

    await wrapper.setProps({
      message: createMessage([
        {
          type: 'reasoning',
          text: 'Thinking about the request.',
          state: 'streaming',
        },
        { type: 'text', text: 'Here is the answer.', state: 'streaming' },
      ]),
      isTurnThinkingHeld: true,
    })
    await wrapper.vm.$nextTick()

    await wrapper.setProps({
      message: createMessage([
        {
          type: 'reasoning',
          text: 'Thinking about the request.',
          state: 'done',
        },
        { type: 'text', text: 'Here is the answer.', state: 'streaming' },
      ]),
      reasoningAccumulatedMs: 10000,
      reasoningSegmentStartedAt: 0,
      isTurnThinkingHeld: false,
    })
    await wrapper.vm.$nextTick()

    expect(timerLabel(wrapper)).toBe('(10s)')
  })

  it('treats an orphaned streaming reasoning part as settled once status leaves streaming', async () => {
    const segmentStartedAt = Date.now()
    const wrapper = await mountSuspended(Reasoning, {
      props: {
        message: createMessage([
          {
            type: 'reasoning',
            text: 'Stuck mid-thought.',
            state: 'streaming',
          },
        ]),
        status: 'streaming',
        reasoningLevel: 'low',
        turnStartedAt: segmentStartedAt,
        reasoningAccumulatedMs: 0,
        reasoningSegmentStartedAt: segmentStartedAt,
        isTurnThinkingHeld: true,
      },
    })

    vi.setSystemTime(Date.now() + 1000)
    vi.advanceTimersByTime(1000)
    await wrapper.vm.$nextTick()

    await wrapper.setProps({ status: 'ready' })
    await wrapper.vm.$nextTick()

    expect(wrapper.get('summary').text()).not.toContain('Reasoning:')

    const labelAfterOrphan = timerLabel(wrapper)

    vi.setSystemTime(Date.now() + 5000)
    vi.advanceTimersByTime(5000)
    await wrapper.vm.$nextTick()

    expect(timerLabel(wrapper)).toBe(labelAfterOrphan)
  })

  it('stays inert on the shared/read-only page configuration', async () => {
    const wrapper = await mountSuspended(Reasoning, {
      props: {
        message: createMessage([
          { type: 'reasoning', text: 'Cut mid-thought.', state: 'streaming' },
        ]),
        status: 'ready',
        reasoningLevel: 'low',
        turnStartedAt: 0,
        reasoningAccumulatedMs: 0,
        reasoningSegmentStartedAt: 0,
        isTurnThinkingHeld: true,
      },
    })

    expect(
      wrapper.find('[data-testid="reasoning-timer-label"]').exists(),
    ).toBe(false)
  })

  it('shows the real elapsed time immediately on a fresh mount, not 1s, when the turn already started earlier', async () => {
    const turnStartedAt = Date.now() - 12_000

    const wrapper = await mountSuspended(Reasoning, {
      props: {
        message: createMessage([
          {
            type: 'reasoning',
            text: 'Thinking about the request.',
            state: 'streaming',
          },
        ]),
        status: 'streaming',
        reasoningLevel: 'low',
        turnStartedAt,
        reasoningAccumulatedMs: 0,
        reasoningSegmentStartedAt: turnStartedAt,
        isTurnThinkingHeld: true,
      },
    })

    expect(timerLabel(wrapper)).toBe('(12s)')
  })

  it('seeds the frozen duration on a recovery-poll remount that lands after reasoning and any tool calls have already finished, with answer text now streaming', async () => {
    const wrapper = await mountSuspended(Reasoning, {
      props: {
        message: createMessage([
          {
            type: 'reasoning',
            text: 'Thinking about the request.',
            state: 'done',
          },
          { type: 'tool-web_search', state: 'output-available' },
          { type: 'text', text: 'Here is the answer.', state: 'streaming' },
        ]),
        status: 'streaming',
        reasoningLevel: 'low',
        turnStartedAt: Date.now() - 20_000,
        reasoningAccumulatedMs: 4000,
        reasoningSegmentStartedAt: 0,
        isTurnThinkingHeld: false,
      },
    })

    expect(timerLabel(wrapper)).toBe('(4s)')
  })

  it('keeps counting from the same anchor across a status flicker instead of resetting to 1s', async () => {
    const turnStartedAt = Date.now()
    const wrapper = await mountAndStartReasoning(turnStartedAt)

    vi.setSystemTime(Date.now() + 4000)
    vi.advanceTimersByTime(1000)

    await wrapper.setProps({ status: 'submitted' })
    await wrapper.vm.$nextTick()

    await wrapper.setProps({ status: 'ready' })
    await wrapper.vm.$nextTick()

    await wrapper.setProps({ status: 'streaming' })
    await wrapper.vm.$nextTick()

    expect(timerLabel(wrapper)).not.toBe('(1s)')
    expect(timerLabel(wrapper)).toBe('(5s)')

    vi.setSystemTime(Date.now() + 4000)
    vi.advanceTimersByTime(1000)

    await wrapper.setProps({ status: 'submitted' })
    await wrapper.vm.$nextTick()
    await wrapper.setProps({ status: 'streaming' })
    await wrapper.vm.$nextTick()

    expect(timerLabel(wrapper)).toBe('(10s)')
  })

  it('freezes the true short duration on a Grok-shaped turn instead of counting through the whole tool-calling gap', async () => {
    const wrapper = await mountSuspended(Reasoning, {
      props: {
        message: createMessage([]),
        status: 'streaming',
        reasoningLevel: 'low',
        turnStartedAt: Date.now(),
        reasoningAccumulatedMs: 0,
        reasoningSegmentStartedAt: 0,
        isTurnThinkingHeld: false,
      },
      global: {
        stubs: {
          MDCCached: true,
        },
      },
    })

    const segmentStartedAt = Date.now()

    await wrapper.setProps({
      message: createMessage([
        {
          type: 'reasoning',
          text: '**Thinking**\n\nWorking through the details.',
          state: 'streaming',
        },
      ]),
      reasoningSegmentStartedAt: segmentStartedAt,
      isTurnThinkingHeld: true,
    })
    await wrapper.vm.$nextTick()

    expect(timerLabel(wrapper)).toBe('(1s)')

    vi.advanceTimersByTime(250)
    await wrapper.vm.$nextTick()

    expect(wrapper.get('summary').text()).toContain('Reasoning:')
    expect(wrapper.get('summary').text()).toContain('Thinking')
    expect(headerSpan(wrapper).classes()).toContain('gap-1')

    vi.advanceTimersByTime(1750)
    await wrapper.vm.$nextTick()

    expect(timerLabel(wrapper)).toBe('(2s)')

    await wrapper.setProps({
      message: createMessage([
        {
          type: 'reasoning',
          text: '**Thinking**\n\nWorking through the details.',
          state: 'done',
        },
      ]),
      reasoningAccumulatedMs: 2000,
      reasoningSegmentStartedAt: 0,
      isTurnThinkingHeld: false,
    })
    await wrapper.vm.$nextTick()

    expect(timerLabel(wrapper)).toBe('(2s)')
    expect(wrapper.get('summary').text()).toContain('Reasoning process')
    expect(
      wrapper.findAll('.reasoning-step-complete'),
    ).toHaveLength(1)

    vi.advanceTimersByTime(15000)
    await wrapper.vm.$nextTick()

    expect(timerLabel(wrapper)).toBe('(2s)')

    await wrapper.setProps({
      message: createMessage([
        {
          type: 'reasoning',
          text: '**Thinking**\n\nWorking through the details.',
          state: 'done',
        },
        { type: 'text', text: 'Answer', state: 'streaming' },
      ]),
      isTurnThinkingHeld: false,
    })
    await wrapper.vm.$nextTick()

    expect(timerLabel(wrapper)).toBe('(2s)')
    expect(isMainExpanded(wrapper)).toBe(false)
  })

  it('resumes accumulating instead of re-expanding once reasoning reopens after text has started', async () => {
    const wrapper = await mountSuspended(Reasoning, {
      props: {
        message: createMessage([]),
        status: 'streaming',
        reasoningLevel: 'low',
        turnStartedAt: Date.now(),
        reasoningAccumulatedMs: 0,
        reasoningSegmentStartedAt: 0,
        isTurnThinkingHeld: false,
      },
    })

    const segment1StartedAt = Date.now()

    await wrapper.setProps({
      message: createMessage([
        { type: 'reasoning', text: 'First pass.', state: 'streaming' },
      ]),
      reasoningSegmentStartedAt: segment1StartedAt,
      isTurnThinkingHeld: true,
    })
    await wrapper.vm.$nextTick()

    expect(isMainExpanded(wrapper)).toBe(true)

    vi.advanceTimersByTime(2000)
    await wrapper.vm.$nextTick()

    await wrapper.setProps({
      message: createMessage([
        { type: 'reasoning', text: 'First pass.', state: 'done' },
        { type: 'text', text: 'Answer so far.', state: 'streaming' },
      ]),
      reasoningAccumulatedMs: 2000,
      reasoningSegmentStartedAt: 0,
      isTurnThinkingHeld: false,
    })
    await wrapper.vm.$nextTick()

    expect(timerLabel(wrapper)).toBe('(2s)')
    expect(isMainExpanded(wrapper)).toBe(false)

    vi.advanceTimersByTime(5000)
    await wrapper.vm.$nextTick()

    expect(timerLabel(wrapper)).toBe('(2s)')

    const segment2StartedAt = Date.now()

    await wrapper.setProps({
      message: createMessage([
        { type: 'reasoning', text: 'First pass.', state: 'done' },
        { type: 'text', text: 'Answer so far.', state: 'streaming' },
        { type: 'reasoning', text: 'Second pass.', state: 'streaming' },
      ]),
      reasoningSegmentStartedAt: segment2StartedAt,
      isTurnThinkingHeld: true,
    })
    await wrapper.vm.$nextTick()

    expect(isMainExpanded(wrapper)).toBe(false)

    vi.advanceTimersByTime(1000)
    await wrapper.vm.$nextTick()

    expect(wrapper.get('summary').text()).toContain('Reasoning:')
    expect(wrapper.get('summary').text()).toContain('Second pass')
    expect(timerLabel(wrapper)).toBe('(3s)')

    await wrapper.setProps({
      message: createMessage([
        { type: 'reasoning', text: 'First pass.', state: 'done' },
        { type: 'text', text: 'Answer so far.', state: 'streaming' },
        { type: 'reasoning', text: 'Second pass.', state: 'done' },
      ]),
      reasoningAccumulatedMs: 3000,
      reasoningSegmentStartedAt: 0,
      isTurnThinkingHeld: false,
    })
    await wrapper.vm.$nextTick()

    expect(timerLabel(wrapper)).toBe('(3s)')
    expect(isMainExpanded(wrapper)).toBe(false)
  })

  it('never auto-collapses or suppresses re-expansion when stepsAutoHide is off',
    async () => {
      setReasoningUserSetting(true, false)

      const wrapper = await mountSuspended(Reasoning, {
        props: {
          message: createMessage([]),
          status: 'streaming',
          reasoningLevel: 'low',
          turnStartedAt: Date.now(),
          reasoningAccumulatedMs: 0,
          reasoningSegmentStartedAt: 0,
          isTurnThinkingHeld: false,
        },
      })

      await wrapper.setProps({
        message: createMessage([
          { type: 'reasoning', text: 'First pass.', state: 'streaming' },
        ]),
        reasoningSegmentStartedAt: Date.now(),
        isTurnThinkingHeld: true,
      })
      await wrapper.vm.$nextTick()

      expect(isMainExpanded(wrapper)).toBe(true)

      await wrapper.setProps({
        message: createMessage([
          { type: 'reasoning', text: 'First pass.', state: 'done' },
          { type: 'text', text: 'Answer so far.', state: 'streaming' },
        ]),
        reasoningAccumulatedMs: 1000,
        reasoningSegmentStartedAt: 0,
        isTurnThinkingHeld: false,
      })
      await wrapper.vm.$nextTick()

      expect(isMainExpanded(wrapper)).toBe(true)

      await wrapper.setProps({
        message: createMessage([
          { type: 'reasoning', text: 'First pass.', state: 'done' },
          { type: 'text', text: 'Answer so far.', state: 'streaming' },
          { type: 'reasoning', text: 'Second pass.', state: 'streaming' },
        ]),
        reasoningSegmentStartedAt: Date.now(),
        isTurnThinkingHeld: true,
      })
      await wrapper.vm.$nextTick()

      expect(isMainExpanded(wrapper)).toBe(true)
    })

  it('assigns the exact accumulated duration across a multi-step agentic turn and auto-collapses exactly once', async () => {
    const wrapper = await mountSuspended(Reasoning, {
      props: {
        message: createMessage([]),
        status: 'streaming',
        reasoningLevel: 'low',
        turnStartedAt: Date.now(),
        reasoningAccumulatedMs: 0,
        reasoningSegmentStartedAt: 0,
        isTurnThinkingHeld: false,
      },
    })

    const segmentAStartedAt = Date.now()

    await wrapper.setProps({
      message: createMessage([
        { type: 'reasoning', text: 'Step A.', state: 'streaming' },
      ]),
      reasoningSegmentStartedAt: segmentAStartedAt,
      isTurnThinkingHeld: true,
    })
    await wrapper.vm.$nextTick()

    vi.advanceTimersByTime(3000)
    await wrapper.vm.$nextTick()

    expect(timerLabel(wrapper)).toBe('(3s)')

    await wrapper.setProps({
      message: createMessage([
        { type: 'reasoning', text: 'Step A.', state: 'done' },
      ]),
      reasoningAccumulatedMs: 3000,
      reasoningSegmentStartedAt: 0,
      isTurnThinkingHeld: false,
    })
    await wrapper.vm.$nextTick()

    expect(timerLabel(wrapper)).toBe('(3s)')

    await wrapper.setProps({
      message: createMessage([
        { type: 'reasoning', text: 'Step A.', state: 'done' },
        { type: 'tool-web_search', state: 'input-available' },
      ]),
      isTurnThinkingHeld: true,
    })
    await wrapper.vm.$nextTick()

    vi.advanceTimersByTime(8000)
    await wrapper.vm.$nextTick()

    expect(timerLabel(wrapper)).toBe('(3s)')

    const segmentBStartedAt = Date.now()

    await wrapper.setProps({
      message: createMessage([
        { type: 'reasoning', text: 'Step A.', state: 'done' },
        { type: 'tool-web_search', state: 'output-available' },
        { type: 'reasoning', text: 'Step B.', state: 'streaming' },
      ]),
      reasoningSegmentStartedAt: segmentBStartedAt,
      isTurnThinkingHeld: true,
    })
    await wrapper.vm.$nextTick()

    vi.advanceTimersByTime(4000)
    await wrapper.vm.$nextTick()

    expect(timerLabel(wrapper)).toBe('(7s)')

    await wrapper.setProps({
      message: createMessage([
        { type: 'reasoning', text: 'Step A.', state: 'done' },
        { type: 'tool-web_search', state: 'output-available' },
        { type: 'reasoning', text: 'Step B.', state: 'done' },
        { type: 'tool-web_search', state: 'input-available' },
      ]),
      reasoningAccumulatedMs: 7000,
      reasoningSegmentStartedAt: 0,
      isTurnThinkingHeld: true,
    })
    await wrapper.vm.$nextTick()

    vi.advanceTimersByTime(6000)
    await wrapper.vm.$nextTick()

    expect(timerLabel(wrapper)).toBe('(7s)')

    await wrapper.setProps({
      message: createMessage([
        { type: 'reasoning', text: 'Step A.', state: 'done' },
        { type: 'tool-web_search', state: 'output-available' },
        { type: 'reasoning', text: 'Step B.', state: 'done' },
        { type: 'tool-web_search', state: 'output-available' },
        { type: 'text', text: 'Final answer.', state: 'streaming' },
      ]),
      isTurnThinkingHeld: false,
    })
    await wrapper.vm.$nextTick()

    expect(timerLabel(wrapper)).toBe('(7s)')
    expect(isMainExpanded(wrapper)).toBe(false)

    const segmentCStartedAt = Date.now()

    await wrapper.setProps({
      message: createMessage([
        { type: 'reasoning', text: 'Step A.', state: 'done' },
        { type: 'tool-web_search', state: 'output-available' },
        { type: 'reasoning', text: 'Step B.', state: 'done' },
        { type: 'tool-web_search', state: 'output-available' },
        { type: 'text', text: 'Final answer.', state: 'streaming' },
        { type: 'reasoning', text: 'Step C.', state: 'streaming' },
      ]),
      reasoningSegmentStartedAt: segmentCStartedAt,
      isTurnThinkingHeld: true,
    })
    await wrapper.vm.$nextTick()

    expect(isMainExpanded(wrapper)).toBe(false)
  })

  it('constrains the reasoning steps to an inner max-height scroll wrapper', async () => {
    const wrapper = await mountSettledReasoning('Thinking about the request.')

    await expandReasoningSteps(wrapper)

    const steps = wrapper.get('[data-testid="reasoning-steps"]')
    const scrollWrapper = steps.element.parentElement

    expect(scrollWrapper?.classList.contains('max-h-[360px]')).toBe(true)
    expect(scrollWrapper?.classList.contains('overflow-y-auto')).toBe(true)
    expect(scrollWrapper?.classList.contains('overscroll-contain')).toBe(true)
  })

  it('lays the steps out without daisyUI timeline classes', async () => {
    const wrapper = await mountSettledReasoning(multiStepReasoning)

    await expandReasoningSteps(wrapper)

    expect(wrapper.html()).not.toMatch(/\btimeline(-[a-z-]+)?\b/)

    const steps = wrapper.get('[data-testid="reasoning-steps"]')

    expect(steps.classes()).toContain('flex')
    expect(steps.classes()).toContain('flex-col')
  })

  it('never lets a step row rely on a full-width box with side margins', async () => {
    const wrapper = await mountSettledReasoning(multiStepReasoning)

    await expandReasoningSteps(wrapper)

    const rows = wrapper.findAll('[data-testid="reasoning-steps"] > li')

    expect(rows).toHaveLength(2)

    for (const row of rows) {
      expect(row.classes()).toContain('min-w-0')

      const collapse = row.get('details')

      expect(collapse.classes()).toContain('flex-1')
      expect(collapse.classes()).toContain('min-w-0')
      expect(collapse.classes()).not.toContain('w-full')
      expect(collapse.classes()).not.toContain('mx-2')
    }
  })

  it('draws the connector only between steps, not past the first or last', async () => {
    const wrapper = await mountSettledReasoning(multiStepReasoning)

    await expandReasoningSteps(wrapper)

    const rows = wrapper.findAll('[data-testid="reasoning-steps"] > li')
    const topSelector = '[data-testid="reasoning-step-connector-top"]'
    const bottomSelector = '[data-testid="reasoning-step-connector-bottom"]'

    expect(rows[0]?.find(topSelector).exists()).toBe(false)
    expect(rows[0]?.find(bottomSelector).exists()).toBe(true)
    expect(rows[1]?.find(topSelector).exists()).toBe(true)
    expect(rows[1]?.find(bottomSelector).exists()).toBe(false)
  })

  it('renders a single step with no connector at all', async () => {
    const wrapper = await mountSettledReasoning('Thinking about the request.')

    expect(
      wrapper.find('[data-testid="reasoning-step-connector-top"]').exists(),
    ).toBe(false)
    expect(
      wrapper.find('[data-testid="reasoning-step-connector-bottom"]').exists(),
    ).toBe(false)
  })

  it('truncates a long step title but keeps the full text in the tooltip', async () => {
    const longTitle
      = 'Analyzing the request in considerable depth before answering'
    const wrapper = await mountSettledReasoning(`${longTitle}.\n\nSome body text.`)

    await expandReasoningSteps(wrapper)

    const title = wrapper.get('[data-testid="reasoning-step-title"]')

    expect(title.text()).toBe('Analyzing the request in…')
    expect(title.attributes('data-tooltip')).toBe(longTitle)
    expect(title.classes()).toContain('truncate')
    expect(title.classes()).toContain('min-w-0')
  })

  it('leaves a short step title untouched', async () => {
    const wrapper = await mountSettledReasoning('Thinking about the request.')

    await expandReasoningSteps(wrapper)

    const title = wrapper.get('[data-testid="reasoning-step-title"]')

    expect(title.text()).toBe('Thinking about the request')
    expect(title.attributes('data-tooltip')).toBe('Thinking about the request')
  })

  it(
    'renders the full untruncated title, wrapping instead of clipping, '
    + 'for a bodyless step with a long single-sentence title',
    async () => {
      const longSentence
        = 'The user wants to compare the Toyota Corolla and Camry 2026 '
          + 'to the Kia Ceed.'
      const wrapper = await mountSettledReasoning(longSentence)

      await expandReasoningSteps(wrapper)

      const title = wrapper.get('[data-testid="reasoning-step-title"]')
      const expectedTitle = longSentence.slice(0, -1)

      expect(title.text()).toBe(expectedTitle)
      expect(title.attributes('data-tooltip')).toBe(expectedTitle)
      expect(title.classes()).not.toContain('truncate')
      expect(title.classes()).toContain('break-words')
      expect(title.classes()).toContain('min-w-0')
    },
  )

  it('applies the min-h-0 padding treatment to the main summary', async () => {
    const wrapper = await mountSettledReasoning('Thinking about the request.')

    expect(wrapper.get('summary').classes()).toContain('min-h-0')
  })

  it(
    'separates the streaming "Reasoning:" prefix from the live summary '
    + 'with a flex gap, for any provider’s reasoning text',
    async () => {
      const wrapper = await mountAndStartReasoning(Date.now())

      vi.advanceTimersByTime(250)
      await wrapper.vm.$nextTick()

      const summary = wrapper.get('summary')

      expect(summary.text()).toContain('Reasoning:')
      expect(summary.text()).toContain('Thinking about the')
      expect(headerSpan(wrapper).classes()).toContain('gap-1')
    },
  )

  it('renders a step and mounts the box for a tool part alone', async () => {
    const wrapper = await mountExpanded(Reasoning, {
      props: {
        message: createMessage([
          {
            type: 'tool-web_search_preview',
            toolCallId: 'call-1',
            state: 'input-available',
          },
        ]),
        status: 'streaming',
        reasoningLevel: 'low',
        turnStartedAt: Date.now(),
        reasoningAccumulatedMs: 0,
        reasoningSegmentStartedAt: Date.now(),
        isTurnThinkingHeld: true,
      },
    })

    expect(wrapper.find('details').exists()).toBe(true)

    const titles = wrapper.findAll('[data-testid="reasoning-step-title"]')

    expect(titles).toHaveLength(1)
    expect(titles[0]?.text()).toBe('Searching the web')
    expect(wrapper.findAll('.reasoning-step-complete')).toHaveLength(0)
  })

  it('interleaves reasoning and tool steps in true chronological order', async () => {
    const wrapper = await mountExpanded(Reasoning, {
      props: {
        message: createMessage([
          { type: 'reasoning', text: 'Step A.', state: 'done' },
          { type: 'tool-web_search_preview', state: 'output-available' },
          { type: 'reasoning', text: 'Step B.', state: 'streaming' },
        ]),
        status: 'streaming',
        reasoningLevel: 'low',
        turnStartedAt: Date.now(),
        reasoningAccumulatedMs: 0,
        reasoningSegmentStartedAt: Date.now(),
        isTurnThinkingHeld: true,
      },
    })

    const titles = wrapper.findAll('[data-testid="reasoning-step-title"]')

    expect(titles.map(title => title.text())).toEqual([
      'Step A',
      'Searched the web',
      'Step B',
    ])
    expect(wrapper.findAll('.reasoning-step-complete')).toHaveLength(2)
  })

  it('keeps the header live via a pending tool call after reasoning has finished', async () => {
    const wrapper = await mountSuspended(Reasoning, {
      props: {
        message: createMessage([
          {
            type: 'reasoning',
            text: 'Thinking about the request.',
            state: 'done',
          },
        ]),
        status: 'streaming',
        reasoningLevel: 'low',
        turnStartedAt: Date.now(),
        reasoningAccumulatedMs: 2000,
        reasoningSegmentStartedAt: 0,
        isTurnThinkingHeld: false,
      },
    })

    const segmentStartedAt = Date.now()

    await wrapper.setProps({
      message: createMessage([
        {
          type: 'reasoning',
          text: 'Thinking about the request.',
          state: 'done',
        },
        { type: 'tool-web_search_preview', state: 'input-available' },
      ]),
      reasoningSegmentStartedAt: segmentStartedAt,
      isTurnThinkingHeld: true,
    })
    await wrapper.vm.$nextTick()

    expect(timerLabel(wrapper)).toBe('(2s)')

    const headerTitle = wrapper.get('[data-testid="reasoning-timer-label"]')
      .element.parentElement

    expect(headerTitle?.classList.contains('skeleton')).toBe(true)

    vi.advanceTimersByTime(3000)
    await wrapper.vm.$nextTick()

    expect(timerLabel(wrapper)).toBe('(5s)')

    await wrapper.setProps({
      message: createMessage([
        {
          type: 'reasoning',
          text: 'Thinking about the request.',
          state: 'done',
        },
        { type: 'tool-web_search_preview', state: 'output-available' },
      ]),
      reasoningAccumulatedMs: 5000,
      reasoningSegmentStartedAt: 0,
      isTurnThinkingHeld: false,
    })
    await wrapper.vm.$nextTick()

    expect(timerLabel(wrapper)).toBe('(5s)')

    vi.advanceTimersByTime(5000)
    await wrapper.vm.$nextTick()

    expect(timerLabel(wrapper)).toBe('(5s)')
  })

  it('switches the header title to the pending tool once reasoning has finished', async () => {
    const wrapper = await mountSuspended(Reasoning, {
      props: {
        message: createMessage([]),
        status: 'streaming',
        reasoningLevel: 'low',
        turnStartedAt: Date.now(),
        reasoningAccumulatedMs: 0,
        reasoningSegmentStartedAt: 0,
        isTurnThinkingHeld: false,
      },
      global: {
        stubs: {
          MDCCached: true,
        },
      },
    })

    await wrapper.setProps({
      message: createMessage([
        {
          type: 'reasoning',
          text: '**Thinking**\n\nWorking through the details.',
          state: 'streaming',
        },
      ]),
      reasoningSegmentStartedAt: Date.now(),
      isTurnThinkingHeld: true,
    })
    await wrapper.vm.$nextTick()

    vi.advanceTimersByTime(250)
    await wrapper.vm.$nextTick()

    expect(wrapper.get('summary').text()).toContain('Reasoning:')
    expect(wrapper.get('summary').text()).toContain('Thinking')

    await wrapper.setProps({
      message: createMessage([
        {
          type: 'reasoning',
          text: '**Thinking**\n\nWorking through the details.',
          state: 'done',
        },
        { type: 'tool-web_search_preview', state: 'input-available' },
      ]),
      reasoningAccumulatedMs: 1000,
      reasoningSegmentStartedAt: Date.now(),
      isTurnThinkingHeld: true,
    })
    await wrapper.vm.$nextTick()

    vi.advanceTimersByTime(250)
    await wrapper.vm.$nextTick()

    const summary = wrapper.get('summary').text()

    expect(summary).toContain('Searching the web')
    expect(summary).not.toContain('Thinking')
  })

  it('shows the done title and no spinner once a tool call settles to output-available', async () => {
    const wrapper = await mountExpanded(Reasoning, {
      props: {
        message: createMessage([
          { type: 'tool-web_search_preview', state: 'output-available' },
        ]),
        status: 'ready',
        reasoningLevel: 'low',
        turnStartedAt: Date.now(),
        reasoningAccumulatedMs: 0,
        reasoningSegmentStartedAt: 0,
        isTurnThinkingHeld: false,
      },
    })

    const title = wrapper.get('[data-testid="reasoning-step-title"]')

    expect(title.text()).toBe('Searched the web')
    expect(wrapper.findAll('.reasoning-step-complete')).toHaveLength(1)
  })

  it('renders a failed title for output-error, never spinning indefinitely', async () => {
    const wrapper = await mountExpanded(Reasoning, {
      props: {
        message: createMessage([
          { type: 'tool-web_search_preview', state: 'output-error' },
        ]),
        status: 'ready',
        reasoningLevel: 'low',
        turnStartedAt: Date.now(),
        reasoningAccumulatedMs: 0,
        reasoningSegmentStartedAt: 0,
        isTurnThinkingHeld: false,
      },
    })

    const title = wrapper.get('[data-testid="reasoning-step-title"]')

    expect(title.text()).toBe('Search failed')
    expect(wrapper.findAll('.reasoning-step-complete')).toHaveLength(0)
    expect(wrapper.findAll('.reasoning-step-failed')).toHaveLength(1)
  })

  it('shows why a withheld web search did not run as the step body',
    async () => {
      const wrapper = await mountExpanded(Reasoning, {
        props: {
          message: createMessage([{
            type: 'tool-web_search_preview',
            state: 'output-error',
            errorText: WEB_SEARCH_WITHHELD_ERROR_TEXT,
          }]),
          status: 'ready',
          reasoningLevel: 'low',
          turnStartedAt: Date.now(),
          reasoningAccumulatedMs: 0,
          reasoningSegmentStartedAt: 0,
          isTurnThinkingHeld: false,
        },
      })
      const title = wrapper.get('[data-testid="reasoning-step-title"]')
      const stepDetails = title.element.closest('details')

      expect(title.text()).toBe('Search failed')
      expect(stepDetails?.querySelector('summary')
        ?.getAttribute('aria-controls')).toBeTruthy()
      expect(stepDetails?.querySelector('.collapse-content')).not.toBeNull()
    })

  it.each([
    [WEB_SEARCH_BESIDE_PRIVATE_READ_TEXT, WEB_SEARCH_BESIDE_READ_STEP_TEXT],
    [WEB_SEARCH_AFTER_PRIVATE_READ_TEXT, WEB_SEARCH_BLOCKED_STEP_TEXT],
  ])('shows why a refused Brave or Exa search did not run: %s',
    async (refusal, expected) => {
      const wrapper = await mountExpanded(Reasoning, {
        props: {
          message: createMessage([{
            type: 'tool-web_search_exa',
            state: 'output-error',
            input: { query: 'Node.js 26 news' },
            errorText: JSON.stringify({
              code: 'unknown',
              message: refusal,
              status: 403,
            }),
          }]),
          status: 'ready',
          reasoningLevel: 'low',
          turnStartedAt: Date.now(),
          reasoningAccumulatedMs: 0,
          reasoningSegmentStartedAt: 0,
          isTurnThinkingHeld: false,
        },
      })
      const trigger = wrapper.get(
        '[data-testid="reasoning-search-step-trigger"]',
      )

      await trigger.trigger('click')

      expect(wrapper.get('[data-testid="reasoning-search-step-error"]').text())
        .toBe(expected)
    })

  it('shows why a Brave search denied by the Blocked setting did not run',
    async () => {
      const wrapper = await mountExpanded(Reasoning, {
        props: {
          message: createMessage([{
            type: 'tool-web_search_brave',
            toolCallId: 'call-search',
            state: 'output-denied',
            input: { query: 'Node.js 26 news' },
            approval: {
              id: 'approval-1',
              isAutomatic: true,
              approved: false,
              reason: WEB_SEARCH_BLOCKED_AFTER_READ_TEXT,
            },
          }]),
          status: 'ready',
          reasoningLevel: 'low',
          turnStartedAt: Date.now(),
          reasoningAccumulatedMs: 0,
          reasoningSegmentStartedAt: 0,
          isTurnThinkingHeld: false,
        },
      })

      await wrapper.get('[data-testid="reasoning-search-step-trigger"]')
        .trigger('click')

      expect(wrapper.get('[data-testid="reasoning-search-step-error"]').text())
        .toBe(WEB_SEARCH_BLOCKED_STEP_TEXT)
    })

  it('keeps an output-error with any other text without a body',
    async () => {
      const wrapper = await mountExpanded(Reasoning, {
        props: {
          message: createMessage([{
            type: 'tool-web_search_preview',
            state: 'output-error',
            errorText: 'Provider error',
          }]),
          status: 'ready',
          reasoningLevel: 'low',
          turnStartedAt: Date.now(),
          reasoningAccumulatedMs: 0,
          reasoningSegmentStartedAt: 0,
          isTurnThinkingHeld: false,
        },
      })
      const stepDetails = wrapper.get('[data-testid="reasoning-step-title"]')
        .element.closest('details')

      expect(stepDetails?.querySelector('summary')
        ?.hasAttribute('aria-controls')).toBe(false)
      expect(stepDetails?.querySelector('.collapse-content')).toBeNull()
    })

  describe('create_document attempts the model got wrong', () => {
    const invalidAttempt = {
      type: 'tool-create_document',
      toolCallId: 'call-1',
      state: 'output-error',
      input: { format: 'docx' },
      errorText: 'The document input did not match the schema.',
    }

    function mountSteps(parts: unknown[]) {
      return mountExpanded(Reasoning, {
        props: {
          message: createMessage(parts as UIMessage['parts']),
          status: 'ready',
          reasoningLevel: 'low',
          turnStartedAt: Date.now(),
          reasoningAccumulatedMs: 0,
          reasoningSegmentStartedAt: 0,
          isTurnThinkingHeld: false,
        },
      })
    }

    it('shows an invalid attempt as a failed step', async () => {
      const wrapper = await mountSteps([invalidAttempt])

      expect(wrapper.get('[data-testid="reasoning-step-title"]').text())
        .toBe('Document call failed')
      expect(wrapper.findAll('.reasoning-step-failed')).toHaveLength(1)
    })

    it('hides the attempt when a later call created a document', async () => {
      const wrapper = await mountSteps([
        invalidAttempt,
        {
          type: 'data-document',
          data: {
            documentId: 'doc_1',
            format: 'docx',
            title: 'Plan',
            specVersion: 1,
            status: 'spec_ready',
          },
        },
      ])

      expect(wrapper.findAll('.reasoning-step-failed')).toHaveLength(0)
      expect(wrapper.findAll('[data-testid="reasoning-step-title"]'))
        .toHaveLength(0)
    })
  })

  it('renders a failed title for output-denied, never spinning indefinitely', async () => {
    const wrapper = await mountExpanded(Reasoning, {
      props: {
        message: createMessage([
          { type: 'tool-web_search_preview', state: 'output-denied' },
        ]),
        status: 'ready',
        reasoningLevel: 'low',
        turnStartedAt: Date.now(),
        reasoningAccumulatedMs: 0,
        reasoningSegmentStartedAt: 0,
        isTurnThinkingHeld: false,
      },
    })

    const title = wrapper.get('[data-testid="reasoning-step-title"]')

    expect(title.text()).toBe('Search failed')
    expect(wrapper.findAll('.reasoning-step-complete')).toHaveLength(0)
    expect(wrapper.findAll('.reasoning-step-failed')).toHaveLength(1)
  })

  it('renders a waiting-for-approval title and green dot for approval-requested, not spinning nor failed', async () => {
    const wrapper = await mountExpanded(Reasoning, {
      props: {
        message: createMessage([
          { type: 'tool-web_search_preview', state: 'approval-requested' },
        ]),
        status: 'ready',
        reasoningLevel: 'low',
        turnStartedAt: Date.now(),
        reasoningAccumulatedMs: 0,
        reasoningSegmentStartedAt: 0,
        isTurnThinkingHeld: false,
      },
    })

    const title = wrapper.get('[data-testid="reasoning-step-title"]')

    expect(title.text()).toBe('Waiting for approval: web_search_preview')
    expect(wrapper.findAll('.reasoning-step-complete')).toHaveLength(1)
    expect(wrapper.findAll('.reasoning-step-failed')).toHaveLength(0)
  })

  it('treats an orphaned pending tool call as settled once status leaves streaming', async () => {
    const wrapper = await mountExpanded(Reasoning, {
      props: {
        message: createMessage([
          { type: 'tool-web_search_preview', state: 'input-available' },
        ]),
        status: 'streaming',
        reasoningLevel: 'low',
        turnStartedAt: Date.now(),
        reasoningAccumulatedMs: 0,
        reasoningSegmentStartedAt: Date.now(),
        isTurnThinkingHeld: true,
      },
    })

    expect(wrapper.findAll('.reasoning-step-complete')).toHaveLength(0)

    await wrapper.setProps({ status: 'ready' })
    await wrapper.vm.$nextTick()

    expect(wrapper.findAll('.reasoning-step-complete')).toHaveLength(1)
  })

  it('never turns a generate_image tool part into a reasoning step', async () => {
    const wrapper = await mountExpanded(Reasoning, {
      props: {
        message: createMessage([
          {
            type: 'reasoning',
            text: 'Thinking about the request.',
            state: 'done',
          },
          { type: 'tool-generate_image', state: 'input-available' },
        ]),
        status: 'streaming',
        reasoningLevel: 'low',
        turnStartedAt: Date.now(),
        reasoningAccumulatedMs: 0,
        reasoningSegmentStartedAt: 0,
        isTurnThinkingHeld: false,
      },
    })

    const titles = wrapper.findAll('[data-testid="reasoning-step-title"]')

    expect(titles).toHaveLength(1)
    expect(titles[0]?.text()).toBe('Thinking about the request')
    expect(
      wrapper.find('[data-testid="reasoning-timer-label"]').exists(),
    ).toBe(false)
  })

  it('titles a Moonshot-shaped dynamic tool key and a generic tool name', async () => {
    const wrapper = await mountExpanded(Reasoning, {
      props: {
        message: createMessage([
          { type: 'tool-$web_search', state: 'input-available' },
          { type: 'tool-some_other_thing', state: 'input-available' },
        ]),
        status: 'streaming',
        reasoningLevel: 'low',
        turnStartedAt: Date.now(),
        reasoningAccumulatedMs: 0,
        reasoningSegmentStartedAt: Date.now(),
        isTurnThinkingHeld: true,
      },
    })

    const titles = wrapper.findAll('[data-testid="reasoning-step-title"]')

    expect(titles.map(title => title.text())).toEqual([
      'Searching the web',
      'Using some other thing',
    ])
  })

  describe('collapsing the block while a multi-step turn streams', () => {
    const firstReasoning = {
      type: 'reasoning',
      text: '**Plan the document**\n\nFirst body\n\n**Pick a format**\n\nMore',
      state: 'done',
    }
    const createDocumentTool = {
      type: 'tool-create_document',
      toolCallId: 'call-1',
      state: 'input-streaming',
      input: {},
    }
    const secondReasoning = {
      type: 'reasoning',
      text: '**Write the body**\n\nSecond body',
      state: 'streaming',
    }

    async function mountStreamingTurn(
      stepsExpandedSetting: boolean,
    ): Promise<VueWrapper> {
      setReasoningUserSetting(stepsExpandedSetting, true)

      const firstStreamingParts = [
        { ...firstReasoning, state: 'streaming' },
      ] as UIMessage['parts']
      const wrapper = await mountSuspended(Reasoning, {
        props: {
          message: createMessage(firstStreamingParts),
          status: 'streaming',
          reasoningLevel: 'low',
          turnStartedAt: Date.now(),
          reasoningAccumulatedMs: 0,
          reasoningSegmentStartedAt: Date.now(),
          isTurnThinkingHeld: heldFor(firstStreamingParts),
        },
        global: {
          stubs: {
            MDCCached: true,
          },
        },
      })

      await wrapper.vm.$nextTick()

      if (!isMainExpanded(wrapper)) {
        await wrapper.get('summary').trigger('click')
        await wrapper.vm.$nextTick()
      }

      const nextStepParts = [
        firstReasoning,
        createDocumentTool,
        secondReasoning,
      ] as UIMessage['parts']

      await wrapper.setProps({
        message: createMessage(nextStepParts),
        isTurnThinkingHeld: heldFor(nextStepParts),
      })
      await wrapper.vm.$nextTick()

      return wrapper
    }

    it.each([
      ['off', false],
      ['on', true],
    ])(
      'lets the user collapse the expanded block once the next step starts, with the expanded-by-default setting %s',
      async (_label, stepsExpandedSetting) => {
        const wrapper = await mountStreamingTurn(stepsExpandedSetting)

        expect(isMainExpanded(wrapper)).toBe(true)

        await wrapper.get('summary').trigger('click')
        await wrapper.vm.$nextTick()

        expect(isMainExpanded(wrapper)).toBe(false)
      },
    )

    it('keeps the block collapsed while later steps keep streaming', async () => {
      const wrapper = await mountStreamingTurn(true)

      await wrapper.get('summary').trigger('click')
      await wrapper.vm.$nextTick()

      const laterParts = [
        firstReasoning,
        createDocumentTool,
        { ...secondReasoning, text: `${secondReasoning.text}\n\n**Review**\n\nThird` },
        { type: 'tool-create_document', toolCallId: 'call-2', state: 'input-streaming', input: {} },
      ] as UIMessage['parts']

      await wrapper.setProps({
        message: createMessage(laterParts),
        isTurnThinkingHeld: heldFor(laterParts),
      })
      await wrapper.vm.$nextTick()

      expect(isMainExpanded(wrapper)).toBe(false)
    })

    it('keeps the block collapsed when the user collapses it while answer text streams and a later reasoning segment starts', async () => {
      setReasoningUserSetting(true, false)

      const answeringParts = [
        { ...firstReasoning, state: 'done' },
        { type: 'text', text: 'Answer so far.', state: 'streaming' },
      ] as UIMessage['parts']
      const wrapper = await mountSuspended(Reasoning, {
        props: {
          message: createMessage(answeringParts),
          status: 'streaming',
          reasoningLevel: 'low',
          turnStartedAt: Date.now(),
          reasoningAccumulatedMs: 1000,
          reasoningSegmentStartedAt: 0,
          isTurnThinkingHeld: false,
        },
        global: {
          stubs: {
            MDCCached: true,
          },
        },
      })

      await wrapper.get('summary').trigger('click')
      await wrapper.vm.$nextTick()
      await wrapper.get('summary').trigger('click')
      await wrapper.vm.$nextTick()

      expect(isMainExpanded(wrapper)).toBe(false)

      const nextSegmentParts = [
        ...answeringParts,
        secondReasoning,
      ] as UIMessage['parts']

      await wrapper.setProps({
        message: createMessage(nextSegmentParts),
        reasoningSegmentStartedAt: Date.now(),
        isTurnThinkingHeld: heldFor(nextSegmentParts),
      })
      await wrapper.vm.$nextTick()

      expect(isMainExpanded(wrapper)).toBe(false)
    })

    it('expands again when the user reopens the collapsed block', async () => {
      const wrapper = await mountStreamingTurn(true)

      await wrapper.get('summary').trigger('click')
      await wrapper.vm.$nextTick()
      await wrapper.get('summary').trigger('click')
      await wrapper.vm.$nextTick()

      expect(isMainExpanded(wrapper)).toBe(true)
    })
  })

  it('still auto-expands the single expandable step once settled, with a tool step present', async () => {
    const wrapper = await mountSuspended(Reasoning, {
      props: {
        message: createMessage([
          {
            type: 'reasoning',
            text: '**Step 1**\n\nSome body text.',
            state: 'done',
          },
          { type: 'tool-web_search_preview', state: 'output-available' },
        ]),
        status: 'ready',
        reasoningLevel: 'low',
        turnStartedAt: Date.now(),
        reasoningAccumulatedMs: 0,
        reasoningSegmentStartedAt: 0,
        isTurnThinkingHeld: false,
      },
      global: {
        stubs: {
          MDCCached: true,
        },
      },
    })

    await wrapper.get('summary').trigger('click')
    await wrapper.vm.$nextTick()

    expect(isMainExpanded(wrapper)).toBe(true)

    const reasoningStepDetails = wrapper.findAll('details')[1]

    expect(reasoningStepDetails?.attributes('open')).toBeDefined()
  })

  it('exposes a chevron for a step with a body, which the bodyless check relies on', async () => {
    const wrapper = await mountExpanded(Reasoning, {
      props: {
        message: createMessage([
          { type: 'reasoning', text: '**Plan**\n\nBody of the step.', state: 'done' },
        ]),
        status: 'ready',
        reasoningLevel: 'low',
        turnStartedAt: Date.now(),
        reasoningAccumulatedMs: 0,
        reasoningSegmentStartedAt: 0,
        isTurnThinkingHeld: false,
      },
      global: { stubs: { MDCCached: true } },
    })
    const stepSummary = wrapper.findAll('details')[1]!.get('summary')
    const chevrons = stepSummary.findAll('.iconify').filter((icon) => {
      return icon.classes().join(' ').includes('chevron')
    })

    expect(chevrons).toHaveLength(1)
  })

  it('exposes no chevron for a bodyless tool step and ignores clicks on it', async () => {
    const wrapper = await mountExpanded(Reasoning, {
      props: {
        message: createMessage([
          { type: 'tool-web_search_preview', state: 'output-available' },
        ]),
        status: 'ready',
        reasoningLevel: 'low',
        turnStartedAt: Date.now(),
        reasoningAccumulatedMs: 0,
        reasoningSegmentStartedAt: 0,
        isTurnThinkingHeld: false,
      },
    })

    const stepDetails = wrapper.findAll('details')[1]
    const stepSummary = stepDetails!.get('summary')

    const chevrons = stepSummary.findAll('.iconify').filter((icon) => {
      return icon.classes().join(' ').includes('chevron')
    })

    expect(chevrons).toHaveLength(0)

    await stepSummary.trigger('click')
    await wrapper.vm.$nextTick()

    expect(
      wrapper.findAll('details')[1]?.attributes('open'),
    ).toBeUndefined()
  })

  it(
    'keeps the live tool title bare, without a leaked "Reasoning:" '
    + 'prefix, for a tool-only turn with zero reasoning-kind steps',
    async () => {
      const wrapper = await mountSuspended(Reasoning, {
        props: {
          message: createMessage([]),
          status: 'streaming',
          reasoningLevel: 'low',
          turnStartedAt: Date.now(),
          reasoningAccumulatedMs: 0,
          reasoningSegmentStartedAt: 0,
          isTurnThinkingHeld: false,
        },
      })

      await wrapper.setProps({
        message: createMessage([
          {
            type: 'tool-web_search_preview',
            state: 'input-available',
          },
        ]),
        reasoningSegmentStartedAt: Date.now(),
        isTurnThinkingHeld: true,
      })
      await wrapper.vm.$nextTick()

      vi.advanceTimersByTime(250)
      await wrapper.vm.$nextTick()

      const summary = wrapper.get('summary').text()

      expect(summary).toContain('Searching the web')
      expect(summary).not.toContain('Reasoning:')
    },
  )

  describe('header label of a turn that mixes reasoning and tools', () => {
    const thought = {
      type: 'reasoning',
      text: '**Planning the edit**\n\nLooking at the skill.',
      state: 'done',
    }
    const streamingThought = { ...thought, state: 'streaming' }
    const nextThought = {
      type: 'reasoning',
      text: '**Checking the result**\n\nReading it.',
      state: 'streaming',
    }

    function toolPart(type: string, state: string, extra = {}) {
      return {
        type,
        toolCallId: 'call-1',
        state,
        input: {},
        ...(state === 'output-available' ? { output: {} } : {}),
        ...extra,
      }
    }

    function messageOf(parts: unknown[]): UIMessage {
      return createMessage(parts as UIMessage['parts'])
    }

    async function mountLive(parts: unknown[]) {
      return await mountSuspended(Reasoning, {
        props: {
          message: messageOf(parts),
          status: 'streaming',
          reasoningLevel: 'low',
          turnStartedAt: Date.now(),
          reasoningAccumulatedMs: 0,
          reasoningSegmentStartedAt: Date.now(),
          isTurnThinkingHeld: true,
        },
        global: { stubs: { MDCCached: true } },
      })
    }

    async function showParts(wrapper: VueWrapper, parts: unknown[]) {
      await wrapper.setProps({ message: messageOf(parts) })
      vi.advanceTimersByTime(250)
      await wrapper.vm.$nextTick()
    }

    function headerText(wrapper: VueWrapper): string {
      return wrapper.get('summary').text()
    }

    it.each([
      ['a Besidka tool', 'tool-besidka__update_skill', {}, 'Besidka: update skill'],
      ['web search', 'tool-web_search_preview', {}, 'Searching the web'],
      ['a memory tool', 'tool-memory_write', {}, 'Saving to memory'],
      [
        'a connector',
        'dynamic-tool',
        { toolName: 'mcp__notion__search_pages' },
        'Using notion · search_pages',
      ],
      ['a skill', 'tool-activate_skill', { input: { name: 'pdf' } }, 'pdf'],
    ])(
      'shows %s without "Reasoning:" after a thought',
      async (_name, type, extra, title) => {
        const wrapper = await mountLive([])

        await showParts(wrapper, [streamingThought])

        expect(headerText(wrapper)).toContain('Reasoning:')
        expect(headerText(wrapper)).toContain('Planning the edit')

        await showParts(wrapper, [
          thought,
          toolPart(type, 'input-available', extra),
        ])

        expect(headerText(wrapper)).toContain(title)
        expect(headerText(wrapper)).not.toContain('Reasoning')
      },
    )

    it('does not go back to the old thought when the tool finishes', async () => {
      const wrapper = await mountLive([streamingThought])

      await showParts(wrapper, [
        thought,
        toolPart('tool-besidka__update_skill', 'input-available'),
      ])
      await showParts(wrapper, [
        thought,
        toolPart('tool-besidka__update_skill', 'output-available'),
      ])

      expect(headerText(wrapper)).toContain('Besidka: update skill')
      expect(headerText(wrapper)).not.toContain('Reasoning')
      expect(headerText(wrapper)).not.toContain('Planning the edit')
    })

    it('brings "Reasoning:" back with the next thought', async () => {
      const finishedTool = toolPart(
        'tool-besidka__update_skill',
        'output-available',
      )
      const wrapper = await mountLive([
        thought,
        toolPart('tool-besidka__update_skill', 'input-available'),
      ])

      await showParts(wrapper, [
        thought,
        finishedTool,
        { ...nextThought, text: 'Checking' },
      ])

      expect(headerText(wrapper)).not.toContain('Reasoning: Besidka')

      await showParts(wrapper, [thought, finishedTool, nextThought])

      expect(wrapper.get('[data-testid="reasoning-header-prefix"]').text())
        .toBe('Reasoning:')
      expect(headerText(wrapper)).toContain('Checking the result')
    })

    it('shows the tool at once when it mounts in the middle of a call', async () => {
      const wrapper = await mountLive([
        thought,
        toolPart('tool-besidka__update_skill', 'input-available'),
      ])

      expect(headerText(wrapper)).toContain('Besidka: update skill')
      expect(headerText(wrapper)).not.toContain('Reasoning')
    })

    it('shows the first tool at once when no title was shown before', async () => {
      const wrapper = await mountLive([])

      await wrapper.setProps({
        message: messageOf([
          thought,
          toolPart('tool-besidka__update_skill', 'input-available'),
        ]),
      })
      await wrapper.vm.$nextTick()

      expect(headerText(wrapper)).toContain('Besidka: update skill')
      expect(headerText(wrapper)).not.toContain('Working')
    })

    it('replaces a thought with a tool that appears finished', async () => {
      const wrapper = await mountLive([])

      await showParts(wrapper, [streamingThought])

      expect(headerText(wrapper)).toContain('Reasoning:')

      await showParts(wrapper, [
        thought,
        toolPart('tool-besidka__update_skill', 'output-available'),
      ])

      expect(headerText(wrapper)).toContain('Besidka: update skill')
      expect(headerText(wrapper)).not.toContain('Reasoning')
    })

    it('drops a thought that waits when a tool appears finished', async () => {
      const wrapper = await mountLive([])

      await wrapper.setProps({ message: messageOf([streamingThought]) })
      vi.advanceTimersByTime(100)
      await showParts(wrapper, [
        thought,
        toolPart('tool-besidka__update_skill', 'output-available'),
      ])

      expect(headerText(wrapper)).toContain('Working')
      expect(headerText(wrapper)).not.toContain('Reasoning')
    })

    it.each([
      ['mounts with them', true],
      ['gets them later', false],
    ])('hides the first words of a thought when it %s', async (
      _name,
      isMountedWithThought,
    ) => {
      const firstWords = {
        type: 'reasoning',
        text: '**Plan',
        state: 'streaming',
      }
      const wrapper = await mountLive(isMountedWithThought ? [firstWords] : [])

      await wrapper.setProps({ message: messageOf([firstWords]) })
      await wrapper.vm.$nextTick()

      expect(headerText(wrapper)).toContain('Reasoning')
      expect(headerText(wrapper)).not.toContain('Plan')

      vi.advanceTimersByTime(100)
      await showParts(wrapper, [streamingThought])

      expect(headerText(wrapper)).toContain('Planning the edit')
      expect(headerText(wrapper)).not.toContain('**')
    })

    it('shows the running tool when an older thought never closed', async () => {
      const wrapper = await mountLive([
        streamingThought,
        toolPart('tool-besidka__update_skill', 'input-available'),
      ])

      expect(headerText(wrapper)).toContain('Besidka: update skill')
      expect(headerText(wrapper)).not.toContain('Reasoning')
    })

    it('shows a bare "Thinking" while a thought has no text yet', async () => {
      const wrapper = await mountLive([
        thought,
        toolPart('tool-besidka__update_skill', 'output-available'),
        { type: 'reasoning', text: '', state: 'streaming' },
      ])

      expect(headerText(wrapper)).toContain('Thinking')
      expect(headerText(wrapper)).not.toContain('Reasoning')
    })
  })

  it('uses non-"Reasoning" wording for a tool-only box with zero reasoning-kind steps', async () => {
    const wrapper = await mountSuspended(Reasoning, {
      props: {
        message: createMessage([
          { type: 'tool-web_search_preview', state: 'output-available' },
        ]),
        status: 'ready',
        reasoningLevel: 'low',
        turnStartedAt: Date.now(),
        reasoningAccumulatedMs: 0,
        reasoningSegmentStartedAt: 0,
        isTurnThinkingHeld: false,
      },
    })

    expect(wrapper.get('summary').text()).not.toContain('Reasoning')
  })

  it('trusts the held prop over its own derivation from parts, keeping the live wording and timer running for fully settled parts while a turn is held active', async () => {
    const wrapper = await mountSuspended(Reasoning, {
      props: {
        message: createMessage([
          {
            type: 'reasoning',
            text: 'Thinking about the request.',
            state: 'done',
          },
          { type: 'tool-web_search_preview', state: 'output-available' },
        ]),
        status: 'streaming',
        reasoningLevel: 'low',
        turnStartedAt: Date.now(),
        reasoningAccumulatedMs: 2000,
        reasoningSegmentStartedAt: Date.now(),
        isTurnThinkingHeld: true,
      },
    })

    expect(wrapper.get('summary').text()).toContain('Working')
    expect(wrapper.get('summary').text()).not.toContain('Reasoning')

    const headerTitle = wrapper.get('[data-testid="reasoning-timer-label"]')
      .element.parentElement

    expect(headerTitle?.classList.contains('skeleton')).toBe(true)

    vi.advanceTimersByTime(3000)
    await wrapper.vm.$nextTick()

    expect(timerLabel(wrapper)).toBe('(5s)')
  })

  it('hides model citation markers in reasoning step bodies', async () => {
    const wrapper = await mountSettledReasoning([
      '**Checking sources**',
      '',
      'Found the figure 【5†L1-L8】 in the report 【3†source】.',
    ].join('\n'))

    await expandReasoningSteps(wrapper)

    const renderedValues = wrapper
      .findAllComponents({ name: 'MDCCached' })
      .map(component => String(component.props('value')))

    expect(renderedValues).toHaveLength(1)
    expect(renderedValues[0]).toBe('Found the figure in the report.')
    expect(wrapper.html()).not.toContain('†')
  })

  it('renders an expandable search step with query, freshness and count '
    + 'for an external search tool part', async () => {
    const wrapper = await mountExpanded(Reasoning, {
      props: {
        message: createMessage([
          {
            type: 'tool-web_search_brave',
            toolCallId: 'call-1',
            state: 'output-available',
            input: { query: 'ukraine news', freshness: 'day' },
            output: {
              provider: 'brave',
              results: [{
                title: 'Headline',
                url: 'https://news.example.com/a',
                snippet: 'Body',
              }],
            },
          },
        ] as UIMessage['parts']),
        status: 'ready',
        reasoningLevel: 'low',
        turnStartedAt: Date.now(),
        reasoningAccumulatedMs: 0,
        reasoningSegmentStartedAt: 0,
        isTurnThinkingHeld: false,
      },
    })

    const stepTrigger = wrapper.get(
      '[data-testid="reasoning-search-step-trigger"]',
    )

    expect(stepTrigger.text()).toContain('Searched with Brave')
    expect(stepTrigger.text()).toContain('“ukraine news”')
    expect(stepTrigger.text()).toContain('Last 24 hours')
    expect(stepTrigger.text()).toContain('1 result')
    expect(stepTrigger.attributes('aria-expanded')).toBe('false')

    await stepTrigger.trigger('click')

    expect(stepTrigger.attributes('aria-expanded')).toBe('true')
    expect(wrapper.get('[data-testid="reasoning-search-step-host"]').text())
      .toBe('news.example.com')
    expect(wrapper.text()).not.toContain('Body')
  })

  it('titles a past-chat pre-retrieval step by its count with links',
    async () => {
      const wrapper = await mountExpanded(Reasoning, {
        props: {
          message: createMessage([
            {
              type: 'tool-search_chats',
              toolCallId: 'past-chat-pre-retrieval-user-1',
              state: 'output-available',
              input: { query: 'invoice' },
              output: {
                results: [
                  { title: 'A', url: '/chats/a', date: '' },
                  { title: 'B', url: '/chats/b', date: '' },
                  { title: 'C', url: '/chats/c', date: '' },
                ],
              },
            },
          ] as UIMessage['parts']),
          status: 'ready',
          reasoningLevel: 'low',
          turnStartedAt: Date.now(),
          reasoningAccumulatedMs: 0,
          reasoningSegmentStartedAt: 0,
          isTurnThinkingHeld: false,
        },
      })
      const stepTrigger = wrapper.get(
        '[data-testid="reasoning-search-step-trigger"]',
      )

      expect(stepTrigger.text()).toContain('Used 3 earlier chats')
      expect(stepTrigger.text()).not.toContain('Searched your chats')
      expect(
        wrapper.find('[data-testid="reasoning-search-step-count"]').exists(),
      ).toBe(false)

      await stepTrigger.trigger('click')

      expect(
        wrapper.findAll('[data-testid="reasoning-search-step-chat-link"]'),
      ).toHaveLength(3)
    })

  it('shows a streaming external search step with a partial input',
    async () => {
      const wrapper = await mountExpanded(Reasoning, {
        props: {
          message: createMessage([
            {
              type: 'tool-web_search_exa',
              toolCallId: 'call-1',
              state: 'input-streaming',
              input: { query: 'partial qu' },
            },
          ] as UIMessage['parts']),
          status: 'streaming',
          reasoningLevel: 'low',
          turnStartedAt: Date.now(),
          reasoningAccumulatedMs: 0,
          reasoningSegmentStartedAt: Date.now(),
          isTurnThinkingHeld: true,
        },
      })

      expect(
        wrapper.get('[data-testid="reasoning-search-step-title"]').text(),
      ).toBe('Searching with Exa…')
      expect(
        wrapper.get('[data-testid="reasoning-search-step-query"]').text(),
      ).toBe('“partial qu”')
      expect(wrapper.findAll('[data-testid="reasoning-step-title"]'))
        .toHaveLength(0)
    })

  it('renders memory tool parts as memory steps, not generic ones',
    async () => {
      const wrapper = await mountExpanded(Reasoning, {
        props: {
          message: createMessage([
            {
              type: 'tool-memory_write',
              toolCallId: 'call-1',
              state: 'output-available',
              input: { category: 'people', title: 'Anna' },
              output: {
                notice: 'saved',
                action: 'created',
                entry: {
                  id: 'entry-9',
                  handle: 'people/anna',
                  scope: 'account',
                  category: 'people',
                  title: 'Anna',
                  description: 'Sister',
                },
              },
            },
            {
              type: 'tool-memory_list',
              toolCallId: 'call-2',
              state: 'output-available',
              input: {},
              output: {
                notice: 'data',
                entries: [{
                  id: 'a',
                  handle: 'topics/gardening',
                  scope: 'account',
                  category: 'topics',
                  title: 'Gardening',
                  description: 'Tomatoes',
                  body: 'Body',
                }],
              },
            },
          ] as UIMessage['parts']),
          status: 'ready',
          reasoningLevel: 'low',
          turnStartedAt: Date.now(),
          reasoningAccumulatedMs: 0,
          reasoningSegmentStartedAt: 0,
          isTurnThinkingHeld: false,
        },
      })

      const titles = wrapper.findAll(
        '[data-testid="reasoning-memory-step-title"]',
      )

      expect(titles.map(title => title.text())).toEqual([
        'Saved to memory',
        'Looked through your memory',
      ])
      expect(
        wrapper.get('[data-testid="reasoning-memory-step-undo"]').text(),
      ).toBe('Undo')
      expect(
        wrapper.get('[data-testid="reasoning-memory-step-count"]').text(),
      ).toBe('1 entry')
      expect(wrapper.findAll('[data-testid="reasoning-step-title"]'))
        .toHaveLength(0)
      expect(wrapper.find('[data-testid="reasoning-search-step"]').exists())
        .toBe(false)
    })

  describe('skill step', () => {
    const skillCall = {
      type: 'tool-activate_skill',
      toolCallId: 'call-skill',
      state: 'output-available',
      input: { name: 'writing-style' },
      output: { status: 'activated', skillId: 'skl1', name: 'writing-style' },
    }

    async function mountSkillMessage(
      parts: unknown[],
      options: { status?: 'ready' | 'streaming', role?: UIMessage['role'] } = {},
    ) {
      return await mountExpanded(Reasoning, {
        props: {
          message: {
            id: 'msg-skill',
            role: options.role ?? 'assistant',
            parts,
          } as UIMessage,
          status: options.status ?? 'ready',
          reasoningLevel: 'off',
          turnStartedAt: 0,
          reasoningAccumulatedMs: 0,
          reasoningSegmentStartedAt: 0,
          isTurnThinkingHeld: false,
        },
        global: { stubs: { MDCCached: true } },
      })
    }

    it('renders an applied skill as a step, even with no reasoning text',
      async () => {
        const wrapper = await mountSkillMessage([skillCall])

        expect(wrapper.find('[data-testid="reasoning-steps"]').exists())
          .toBe(true)
        expect(wrapper.get('[data-testid="reasoning-skill-step-title"]').text())
          .toBe('Applied skill · writing-style')
        expect(wrapper.find('[data-testid="skill-step"]').exists()).toBe(false)
      })

    it('renders a lone project activation as a Project skill step',
      async () => {
        const wrapper = await mountSkillMessage([{
          type: 'data-skill-activation',
          data: {
            skillId: 'skl1',
            name: 'writing-style',
            version: 1,
            source: 'project',
          },
        }])

        expect(wrapper.get('[data-testid="reasoning-skill-step-title"]').text())
          .toBe('Project skill · writing-style')
        expect(wrapper.get('[data-testid="reasoning-skill-step-open"]').text())
          .toBe('writing-style')
      })

    it('shows a running call as Reading skill and a failed call as failed',
      async () => {
        const running = await mountSkillMessage([{
          ...skillCall,
          state: 'input-available',
          output: undefined,
        }], { status: 'streaming' })

        expect(running.get('[data-testid="reasoning-skill-step-title"]')
          .text()).toContain('Reading skill · writing-style')
        expect(running.find('[data-testid="reasoning-skill-step-open"]')
          .exists()).toBe(false)

        const failed = await mountSkillMessage([{
          ...skillCall,
          state: 'output-error',
          output: undefined,
        }])

        expect(failed.get('[data-testid="reasoning-skill-step-title"]')
          .text()).toBe('Could not use skill · writing-style')
      })

    it('keeps the order the steps happened in', async () => {
      const wrapper = await mountSkillMessage([
        skillCall,
        {
          type: 'tool-memory_list',
          toolCallId: 'call-2',
          state: 'output-available',
          input: {},
          output: { notice: 'data', entries: [] },
        },
        { type: 'text', text: 'Answer' },
      ])
      const steps = wrapper.findAll('[data-testid="reasoning-steps"] > li')

      expect(steps).toHaveLength(2)
      expect(steps[0]!.find('[data-testid="reasoning-skill-step"]').exists())
        .toBe(true)
      expect(steps[1]!.find('[data-testid="reasoning-memory-step"]').exists())
        .toBe(true)
    })

    it('makes one step for a call and its activation part, and opens the preview',
      async () => {
        const preview = useSkillPreview()

        preview.close()

        const wrapper = await mountSkillMessage([
          skillCall,
          {
            type: 'data-skill-activation',
            data: { skillId: 'skl1', name: 'writing-style', version: 1 },
          },
        ])

        expect(wrapper.findAll('[data-testid="reasoning-skill-step"]'))
          .toHaveLength(1)

        await wrapper.get('[data-testid="reasoning-skill-step-open"]')
          .trigger('click')

        expect(preview.skillId.value).toBe('skl1')
        preview.close()
      })

    it('builds no step from message metadata alone, as on a shared page',
      async () => {
        const wrapper = await mountSuspended(Reasoning, {
          props: {
            message: {
              id: 'msg-shared',
              role: 'assistant',
              parts: [{ type: 'text', text: 'Rewritten.' }],
              metadata: {
                tools: ['activate_skill'],
                skills: [{ skillId: 'skl1', name: 'private-skill-name' }],
              },
            } as unknown as UIMessage,
            status: 'ready',
            reasoningLevel: 'off',
            turnStartedAt: 0,
            reasoningAccumulatedMs: 0,
            reasoningSegmentStartedAt: 0,
            isTurnThinkingHeld: false,
          },
          global: { stubs: { MDCCached: true } },
        })

        expect(wrapper.find('[data-testid="reasoning-skill-step"]').exists())
          .toBe(false)
        expect(wrapper.html()).not.toContain('private-skill-name')
      })

    it('steps for a lone activation part on an assistant message only',
      async () => {
        const activation = {
          type: 'data-skill-activation',
          data: { skillId: 'skl1', name: 'writing-style', version: 1 },
        }
        const assistant = await mountSkillMessage([activation])
        const user = await mountSkillMessage([activation], { role: 'user' })

        expect(assistant.get('[data-testid="reasoning-skill-step-title"]')
          .text()).toBe('Applied skill · writing-style')
        expect(user.find('[data-testid="reasoning-skill-step"]').exists())
          .toBe(false)
      })
  })

  describe('hidden reasoning indicator', () => {
    function createMessageWithUsage(
      parts: UIMessage['parts'],
      reasoningTokens: number | undefined,
      role: UIMessage['role'] = 'assistant',
    ): UIMessage {
      return {
        id: 'msg-hidden',
        role,
        parts,
        metadata: {
          usage: {
            model: 'grok-4.20-0309-reasoning',
            provider: 'xai',
            inputTokens: 20,
            outputTokens: 1300,
            totalTokens: 1320,
            ...(reasoningTokens === undefined ? {} : { reasoningTokens }),
          },
        },
      } as UIMessage
    }

    async function mountWithMessage(message: UIMessage) {
      return await mountSuspended(Reasoning, {
        props: {
          message,
          status: 'ready',
          reasoningLevel: 'off',
          turnStartedAt: 0,
          reasoningAccumulatedMs: 0,
          reasoningSegmentStartedAt: 0,
          isTurnThinkingHeld: false,
        },
        global: {
          stubs: {
            MDCCached: true,
          },
        },
      })
    }

    function findIndicator(wrapper: VueWrapper) {
      return wrapper.find('[data-testid="hidden-reasoning-indicator"]')
    }

    beforeEach(() => {
      setReasoningUserSetting(false, true)
    })

    it('shows a compact non-expandable indicator when the model reasoned '
      + 'but returned no reasoning part', async () => {
      const wrapper = await mountWithMessage(createMessageWithUsage(
        [
          { type: 'step-start' },
          { type: 'text', text: 'Answer', state: 'done' },
        ],
        1217,
      ))
      const indicator = findIndicator(wrapper)

      expect(indicator.exists()).toBe(true)
      expect(indicator.text()).toContain('Reasoned · 1,217 tokens')
      expect(indicator.find('details').exists()).toBe(false)
      expect(indicator.find('summary').exists()).toBe(false)
      expect(wrapper.find('[data-testid="reasoning-steps"]').exists())
        .toBe(false)
    })

    it('shows the indicator when the only reasoning part has empty text',
      async () => {
        const wrapper = await mountWithMessage(createMessageWithUsage(
          [
            { type: 'reasoning', text: '', state: 'done' },
            { type: 'text', text: 'Answer', state: 'done' },
          ],
          264,
        ))

        expect(findIndicator(wrapper).text())
          .toContain('Reasoned · 264 tokens')
      })

    it('hides the indicator when the provider returned reasoning text',
      async () => {
        const wrapper = await mountWithMessage(createMessageWithUsage(
          [
            { type: 'reasoning', text: multiStepReasoning, state: 'done' },
            { type: 'text', text: 'Answer', state: 'done' },
          ],
          900,
        ))

        await expandReasoningSteps(wrapper)

        expect(findIndicator(wrapper).exists()).toBe(false)
        expect(wrapper.find('[data-testid="reasoning-steps"]').exists())
          .toBe(true)
      })

    it('hides the indicator for a model that did not reason', async () => {
      const withoutTokens = await mountWithMessage(createMessageWithUsage(
        [{ type: 'text', text: 'Answer', state: 'done' }],
        undefined,
      ))
      const withZeroTokens = await mountWithMessage(createMessageWithUsage(
        [{ type: 'text', text: 'Answer', state: 'done' }],
        0,
      ))

      expect(findIndicator(withoutTokens).exists()).toBe(false)
      expect(findIndicator(withZeroTokens).exists()).toBe(false)
    })

    it('hides the indicator for a message without usage metadata',
      async () => {
        const wrapper = await mountWithMessage(createMessage([
          { type: 'text', text: 'Answer', state: 'done' },
        ]))

        expect(findIndicator(wrapper).exists()).toBe(false)
      })

    it('uses the medium effort icon, not the slashed off icon, on a '
      + 'reasoning block from an always-on model whose level is off',
    async () => {
      const message = createMessageWithUsage(
        [
          { type: 'reasoning', text: multiStepReasoning, state: 'done' },
          { type: 'text', text: 'Answer', state: 'done' },
        ],
        900,
      )
      const alwaysOnWrapper = await mountWithMessage(message)
      const mediumWrapper = await mountSuspended(Reasoning, {
        props: {
          message,
          status: 'ready',
          reasoningLevel: 'medium',
          turnStartedAt: 0,
          reasoningAccumulatedMs: 0,
          reasoningSegmentStartedAt: 0,
          isTurnThinkingHeld: false,
        },
        global: {
          stubs: {
            MDCCached: true,
          },
        },
      })

      expect(alwaysOnWrapper.get('summary svg').html())
        .toBe(mediumWrapper.get('summary svg').html())
    })

    describe('with a tool step and hidden reasoning tokens at level off', () => {
      const preRetrievalParts = [
        {
          type: 'tool-search_chats',
          toolCallId: 'past-chat-pre-retrieval-user-1',
          state: 'output-available',
          input: { query: 'invoice' },
          output: {
            results: [
              { title: 'A', url: '/chats/a', date: '' },
            ],
          },
        },
        { type: 'step-start' },
        { type: 'text', text: 'Answer', state: 'done' },
      ] as UIMessage['parts']

      async function mountWithStatus(
        status: 'ready' | 'streaming',
        isTurnThinkingHeld: boolean,
      ) {
        return await mountSuspended(Reasoning, {
          props: {
            message: createMessageWithUsage(preRetrievalParts, 1200),
            status,
            reasoningLevel: 'off',
            turnStartedAt: Date.now(),
            reasoningAccumulatedMs: 0,
            reasoningSegmentStartedAt: isTurnThinkingHeld ? Date.now() : 0,
            isTurnThinkingHeld,
          },
          global: {
            stubs: {
              MDCCached: true,
            },
          },
        })
      }

      it('renders one summary row titled Reasoned with the medium icon',
        async () => {
          const wrapper = await mountWithStatus('ready', false)
          const mediumWrapper = await mountSuspended(Reasoning, {
            props: {
              message: createMessageWithUsage(preRetrievalParts, 1200),
              status: 'ready',
              reasoningLevel: 'medium',
              turnStartedAt: Date.now(),
              reasoningAccumulatedMs: 0,
              reasoningSegmentStartedAt: 0,
              isTurnThinkingHeld: false,
            },
            global: {
              stubs: {
                MDCCached: true,
              },
            },
          })

          expect(wrapper.findAll('summary[id^="reasoning-"]')).toHaveLength(1)
          expect(findIndicator(wrapper).exists()).toBe(false)
          expect(headerSpan(wrapper).text())
            .toContain('Reasoned · 1,200 tokens')
          expect(headerSpan(wrapper).text()).not.toContain('Steps')
          expect(wrapper.get('[data-testid="hidden-reasoning-summary"]')
            .attributes('data-tooltip')).toContain('reasoned before answering')
          expect(wrapper.get('summary svg').html())
            .toBe(mediumWrapper.get('summary svg').html())
        })

      it('keeps the Working title while the turn is still live', async () => {
        const wrapper = await mountWithStatus('streaming', true)

        expect(wrapper.findAll('summary[id^="reasoning-"]')).toHaveLength(1)
        expect(findIndicator(wrapper).exists()).toBe(false)
        expect(headerSpan(wrapper).text()).toContain('Working')
        expect(headerSpan(wrapper).text()).not.toContain('Reasoned')
      })

      it('keeps the slashed icon when no tokens were reasoned', async () => {
        const wrapper = await mountSuspended(Reasoning, {
          props: {
            message: createMessageWithUsage(preRetrievalParts, 0),
            status: 'ready',
            reasoningLevel: 'off',
            turnStartedAt: Date.now(),
            reasoningAccumulatedMs: 0,
            reasoningSegmentStartedAt: 0,
            isTurnThinkingHeld: false,
          },
          global: {
            stubs: {
              MDCCached: true,
            },
          },
        })

        expect(headerSpan(wrapper).text()).toContain('Steps')
        expect(wrapper.find('[data-testid="hidden-reasoning-summary"]')
          .exists()).toBe(false)
      })
    })

    it('never shows the indicator on a user message', async () => {
      const wrapper = await mountWithMessage(createMessageWithUsage(
        [{ type: 'text', text: 'Question', state: 'done' }],
        500,
        'user',
      ))

      expect(findIndicator(wrapper).exists()).toBe(false)
    })
  })
})
