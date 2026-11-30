import { mockNuxtImport, mountSuspended } from '@nuxt/test-utils/runtime'
import { enableAutoUnmount } from '@vue/test-utils'
import { afterEach, describe, expect, it, vi } from 'vitest'
import { ref, shallowRef } from 'vue'
import type { UIMessage } from 'ai'
import Reasoning from '../../../../app/components/Chat/Reasoning.vue'
import { expandReasoningSteps } from './Reasoning/expand-steps'

enableAutoUnmount(afterEach)

const mocks = vi.hoisted(() => {
  return {
    highlightCode: vi.fn(),
  }
})

mockNuxtImport('highlightCode', () => {
  return mocks.highlightCode
})
mockNuxtImport('useNuxtData', () => {
  return () => ({ data: ref(null) })
})
mockNuxtImport('useConnectorLibrary', () => {
  return () => ({})
})
mockNuxtImport('useUserSetting', () => {
  return () => ({
    stepsExpanded: shallowRef<boolean>(false),
    stepsAutoHide: shallowRef<boolean>(true),
  })
})

function codeRun(
  toolCallId: string,
  code: string,
  overrides: Record<string, unknown> = {},
) {
  return {
    type: 'tool-code_execution',
    toolCallId,
    state: 'output-available',
    input: { language: 'python', code },
    output: { stdout: 'ok\n', stderr: '', returnCode: 0 },
    ...overrides,
  }
}

async function mountMessage(
  parts: unknown[],
  status: 'ready' | 'streaming' | 'submitted' = 'ready',
) {
  const wrapper = await mountSuspended(Reasoning, {
    props: {
      message: {
        id: 'msg-code',
        role: 'assistant',
        parts,
      } as UIMessage,
      status,
      reasoningLevel: 'off',
      turnStartedAt: 0,
      reasoningAccumulatedMs: 0,
      reasoningSegmentStartedAt: 0,
      isTurnThinkingHeld: false,
    },
    global: {
      stubs: { MDCCached: true },
    },
  })

  await expandReasoningSteps(wrapper)

  return wrapper
}

function stepTitles(wrapper: Awaited<ReturnType<typeof mountMessage>>) {
  return wrapper.findAll('[data-testid="reasoning-code-step-title"]')
    .map(title => title.text())
}

describe('Chat/Reasoning Run code steps', () => {
  it('turns every run into its own step with a title of what it did',
    async () => {
      const wrapper = await mountMessage([
        { type: 'step-start' },
        codeRun('call_1', 'import os\nprint(os.listdir("/mnt/data"))'),
        { type: 'step-start' },
        codeRun('call_2', 'import pandas as pd\n'
        + 'df = pd.read_excel("/mnt/data/q3.xlsx")'),
        { type: 'step-start' },
        codeRun('call_3', 'print(2 + 2)'),
        { type: 'text', text: 'All done.' },
      ])

      expect(wrapper.get('[data-testid="reasoning-header"]').text())
        .toContain('Steps')
      expect(wrapper.findAll('[data-testid="reasoning-code-step"]'))
        .toHaveLength(3)
      expect(stepTitles(wrapper)).toEqual([
        'Looked at the attached files',
        'Read spreadsheet q3.xlsx',
        'Calculated',
      ])
    })

  it('hides the code until its Code details is opened', async () => {
    const wrapper = await mountMessage([codeRun('call_1', 'print(2 + 2)')])
    const code = wrapper.get('[data-testid="reasoning-code-step-code"]')

    expect(code.attributes('open')).toBeUndefined()
    expect(wrapper.find('[data-testid="code-execution-card"]').exists())
      .toBe(false)
    expect(mocks.highlightCode).not.toHaveBeenCalled()
  })

  it('marks a run with a non-zero exit code as failed and keeps its title',
    async () => {
      const wrapper = await mountMessage([
        codeRun('call_1', 'print(1 / 0)', {
          output: { stdout: '', stderr: 'ZeroDivisionError', returnCode: 1 },
        }),
      ])
      const step = wrapper.get('[data-testid="reasoning-code-step"]')

      expect(step.attributes('data-failed')).toBe('true')
      expect(stepTitles(wrapper)).toEqual(['Calculation failed'])
      expect(wrapper.get('[data-testid="reasoning-code-step-reason"]').text())
        .toBe('Exited with code 1.')
    })

  it('shows a running step while the reply streams', async () => {
    const wrapper = await mountMessage([
      codeRun('call_1', 'print(2 + 2)', {
        state: 'input-available',
        output: undefined,
      }),
    ], 'streaming')

    expect(stepTitles(wrapper)).toEqual(['Calculating…'])
  })

  it('names what a failed run tried and keeps a provider error as its reason',
    async () => {
      const wrapper = await mountMessage([
        codeRun('call_1', [
          'from openpyxl import load_workbook',
          'wb = load_workbook("/mnt/data/budget.xlsx")',
          'wb.save("/mnt/data/budget.xlsx")',
        ].join('\n'), {
          state: 'output-error',
          output: undefined,
          errorText: 'Container expired.',
        }),
      ])

      expect(stepTitles(wrapper))
        .toEqual(['Tried to edit spreadsheet budget.xlsx'])
      expect(wrapper.get('[data-testid="reasoning-code-step-reason"]').text())
        .toBe('Container expired.')
    })

  it('treats a denied run as failed', async () => {
    const wrapper = await mountMessage([
      codeRun('call_1', 'print(2 + 2)', {
        state: 'output-denied',
        output: undefined,
      }),
    ])

    expect(wrapper.get('[data-testid="reasoning-code-step"]')
      .attributes('data-failed')).toBe('true')
    expect(wrapper.get('[data-testid="reasoning-code-step-reason"]').text())
      .toBe('The run was not approved.')
  })

  it('shows a neutral note, not a failure, for a stored run without a result',
    async () => {
      const wrapper = await mountMessage([
        codeRun('call_1', 'print(2 + 2)', {
          state: 'input-available',
          output: undefined,
        }),
      ])

      expect(wrapper.get('[data-testid="reasoning-code-step"]')
        .attributes('data-failed')).toBe('false')
      expect(stepTitles(wrapper)).toEqual(['Calculated'])
      expect(wrapper.get('[data-testid="reasoning-code-step-reason"]').text())
        .toBe('The run did not report a result.')
    })

  it('says nothing about a missing result while the reply resumes',
    async () => {
      const wrapper = await mountMessage([
        codeRun('call_1', 'print(2 + 2)', {
          state: 'input-available',
          output: undefined,
        }),
      ], 'submitted')

      expect(wrapper.get('[data-testid="reasoning-code-step"]')
        .attributes('data-failed')).toBe('false')
      expect(wrapper.find('[data-testid="reasoning-code-step-reason"]')
        .exists()).toBe(false)
    })
})
