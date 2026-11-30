import { mockNuxtImport, mountSuspended } from '@nuxt/test-utils/runtime'
import { enableAutoUnmount, flushPromises } from '@vue/test-utils'
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import type { CodeExecutionView } from '#shared/utils/code-execution'
import CodeStep from '../../../../../app/components/Chat/Reasoning/CodeStep.vue'
import { useSidePanel } from '../../../../../app/composables/side-panel'

enableAutoUnmount(afterEach)

const mocks = vi.hoisted(() => {
  return {
    highlightCode: vi.fn(),
  }
})

mockNuxtImport('highlightCode', () => {
  return mocks.highlightCode
})

function viewOf(overrides: Partial<CodeExecutionView> = {}): CodeExecutionView {
  return {
    state: 'done',
    language: 'python',
    code: 'x = 1\nprint(x)',
    codeTruncated: false,
    stdout: '1\n',
    stderr: '',
    stdoutTruncated: false,
    stderrTruncated: false,
    returnCode: 0,
    errorText: null,
    ...overrides,
  }
}

async function mountStep(
  view: CodeExecutionView = viewOf(),
  options: { pending?: boolean, failed?: boolean } = {},
) {
  return mountSuspended(CodeStep, {
    props: {
      view,
      title: 'Calculated',
      pending: options.pending ?? false,
      failed: options.failed ?? false,
      panelViewKey: 'code-execution:m1-tool-call_1',
    },
  })
}

async function openDetails(
  wrapper: Awaited<ReturnType<typeof mountStep>>,
  testId: string,
) {
  const details = wrapper.get(`[data-testid="${testId}"]`)

  ;(details.element as HTMLDetailsElement).open = true
  await details.trigger('toggle')
  await flushPromises()

  return details
}

beforeEach(() => {
  mocks.highlightCode.mockReset()
  mocks.highlightCode.mockResolvedValue([
    [
      { content: 'x', color: '#ff0000' },
      { content: ' = 1', color: '#00ff00' },
    ],
    [{ content: 'print(x)', color: '#0000ff' }],
  ])
  useSidePanel().close()
})

afterEach(() => {
  useSidePanel().close()
})

describe('Chat/Reasoning/CodeStep', () => {
  it('shows the title and keeps the code and output collapsed', async () => {
    const wrapper = await mountStep()

    expect(wrapper.get('[data-testid="reasoning-code-step-title"]').text())
      .toBe('Calculated')

    const code = wrapper.get('[data-testid="reasoning-code-step-code"]')
    const output = wrapper.get('[data-testid="reasoning-code-step-output"]')

    expect(code.element.tagName).toBe('DETAILS')
    expect(code.attributes('open')).toBeUndefined()
    expect(code.get('summary').text()).toBe('Code')
    expect(output.attributes('open')).toBeUndefined()
    expect(output.get('summary').text()).toBe('Output')
  })

  it('keeps the code in a small scrolling box', async () => {
    const wrapper = await mountStep()
    const pre = wrapper.get('[data-testid="reasoning-code-step-code-text"]')

    expect(pre.classes()).toEqual(
      expect.arrayContaining(['max-h-40', 'overflow-auto']),
    )
    expect(pre.text()).toBe('x = 1\nprint(x)')
  })

  it('loads no highlighter while the code is closed', async () => {
    await mountStep()
    await flushPromises()

    expect(mocks.highlightCode).not.toHaveBeenCalled()
  })

  it('highlights the code once when it is opened', async () => {
    const wrapper = await mountStep()
    const details = await openDetails(wrapper, 'reasoning-code-step-code')
    const pre = wrapper.get('[data-testid="reasoning-code-step-code-text"]')

    expect(mocks.highlightCode).toHaveBeenCalledTimes(1)
    expect(mocks.highlightCode).toHaveBeenCalledWith(
      'x = 1\nprint(x)',
      'python',
      expect.stringMatching(/^github-(dark|light)-high-contrast$/),
    )
    expect(pre.attributes('data-highlighted')).toBe('true')
    expect(pre.find('span[style*="color"]').exists()).toBe(true)
    expect(pre.text()).toBe('x = 1\nprint(x)')

    ;(details.element as HTMLDetailsElement).open = false
    await details.trigger('toggle')
    ;(details.element as HTMLDetailsElement).open = true
    await details.trigger('toggle')
    await flushPromises()

    expect(mocks.highlightCode).toHaveBeenCalledTimes(1)
  })

  it('keeps the plain text when highlighting fails', async () => {
    mocks.highlightCode.mockRejectedValue(new Error('no grammar'))

    const wrapper = await mountStep()

    await openDetails(wrapper, 'reasoning-code-step-code')

    const pre = wrapper.get('[data-testid="reasoning-code-step-code-text"]')

    expect(pre.attributes('data-highlighted')).toBe('false')
    expect(pre.text()).toBe('x = 1\nprint(x)')
  })

  it('never highlights plain text code', async () => {
    const wrapper = await mountStep(viewOf({ language: 'text' }))

    await openDetails(wrapper, 'reasoning-code-step-code')

    expect(mocks.highlightCode).not.toHaveBeenCalled()
  })

  it('shows stdout, stderr and the exit code in the output', async () => {
    const wrapper = await mountStep(viewOf({
      stdout: 'partial',
      stderr: 'Traceback',
      returnCode: 1,
    }), { failed: true })

    expect(wrapper.get('[data-testid="reasoning-code-step-stdout"]').text())
      .toBe('partial')
    expect(wrapper.get('[data-testid="reasoning-code-step-stderr"]').text())
      .toBe('Traceback')
    expect(wrapper.get('[data-testid="reasoning-code-step-exit-code"]').text())
      .toBe('Exit code 1')
    expect(wrapper.get('[data-testid="reasoning-code-step-reason"]').text())
      .toBe('Exited with code 1.')
    expect(wrapper.get('[data-testid="reasoning-code-step-title"]').classes())
      .toContain('text-error/80')
  })

  it('shows the provider error as the reason of a failed run', async () => {
    const wrapper = await mountStep(viewOf({
      state: 'error',
      stdout: '',
      returnCode: null,
      errorText: 'Container expired',
    }), { failed: true })

    expect(wrapper.get('[data-testid="reasoning-code-step-reason"]').text())
      .toBe('Container expired.')
    expect(wrapper.find('[data-testid="reasoning-code-step-output"]').exists())
      .toBe(false)
  })

  it('has no output, reason or Open while the code runs', async () => {
    const wrapper = await mountStep(viewOf({
      state: 'running',
      stdout: '',
      returnCode: null,
    }), { pending: true })

    expect(wrapper.get('[data-testid="reasoning-code-step-title"]').text())
      .toBe('Calculated…')
    expect(wrapper.find('[data-testid="reasoning-code-step-output"]').exists())
      .toBe(false)
    expect(wrapper.find('[data-testid="reasoning-code-step-reason"]').exists())
      .toBe(false)
    expect(wrapper.find('[data-testid="reasoning-code-step-open"]').exists())
      .toBe(false)
  })

  it('opens the full code and output in the side panel', async () => {
    const wrapper = await mountStep()

    await wrapper.get('[data-testid="reasoning-code-step-open"]')
      .trigger('click')

    const sidePanel = useSidePanel()

    expect(sidePanel.isOpen.value).toBe(true)
    expect(sidePanel.viewKey.value).toBe('code-execution:m1-tool-call_1')
    const openButton = wrapper.get('[data-testid="reasoning-code-step-open"]')

    expect(openButton.attributes('aria-expanded')).toBe('true')
    expect(openButton.attributes('aria-current')).toBeUndefined()
    expect(openButton.attributes('aria-label'))
      .toBe('Open code and output of Calculated in the side panel')
  })

  it('closes the Open button state with the side panel', async () => {
    const wrapper = await mountStep()

    expect(wrapper.get('[data-testid="reasoning-code-step-open"]')
      .attributes('aria-expanded')).toBe('false')
  })

  it('gives the regions unique names and the summaries a title', async () => {
    const wrapper = await mountStep(viewOf({ stderr: 'Traceback' }))
    const code = wrapper.get('[data-testid="reasoning-code-step-code"]')
    const output = wrapper.get('[data-testid="reasoning-code-step-output"]')

    expect(code.get('summary').attributes('aria-label'))
      .toBe('Code of Calculated')
    expect(output.get('summary').attributes('aria-label'))
      .toBe('Output of Calculated')

    const regions = wrapper.findAll('pre[role="region"]')

    expect(regions.map(region => region.attributes('aria-label')))
      .toEqual([
        'Calculated: code',
        'Calculated: output',
        'Calculated: errors',
      ])
  })

  it('highlights an open Code details once the run stops pending', async () => {
    const wrapper = await mountStep(viewOf({ state: 'running' }), {
      pending: true,
    })

    await openDetails(wrapper, 'reasoning-code-step-code')

    expect(mocks.highlightCode).not.toHaveBeenCalled()

    await wrapper.setProps({ pending: false })
    await flushPromises()

    expect(mocks.highlightCode).toHaveBeenCalledTimes(1)
    expect(wrapper.get('[data-testid="reasoning-code-step-code-text"]')
      .attributes('data-highlighted')).toBe('true')
  })

  it('does not double the period of a reason that ends with one', async () => {
    const wrapper = await mountStep(viewOf({
      state: 'error',
      returnCode: null,
      errorText: 'Container expired.',
    }), { failed: true })

    expect(wrapper.get('[data-testid="reasoning-code-step-reason"]').text())
      .toBe('Container expired.')
  })

  it('shows the neutral note once the finished reply has no result', async () => {
    const wrapper = await mountSuspended(CodeStep, {
      props: {
        view: viewOf({ state: 'running', stdout: '', returnCode: null }),
        title: 'Calculated',
        pending: false,
        isReplyFinished: true,
        panelViewKey: 'code-execution:m1-tool-call_1',
      },
    })

    expect(wrapper.get('[data-testid="reasoning-code-step-reason"]').text())
      .toBe('The run did not report a result.')
  })

  it('shows the truncation notices', async () => {
    const wrapper = await mountStep(viewOf({
      codeTruncated: true,
      stdoutTruncated: true,
    }))

    expect(wrapper.find('[data-testid="reasoning-code-step-code-truncated"]')
      .exists()).toBe(true)
    expect(
      wrapper.find('[data-testid="reasoning-code-step-output-truncated"]')
        .exists(),
    ).toBe(true)
  })
})
