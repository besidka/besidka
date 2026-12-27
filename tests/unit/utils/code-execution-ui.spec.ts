import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import {
  CODE_EXECUTION_CODE_TRUNCATED_NOTICE,
  CODE_EXECUTION_STREAM_TRUNCATED_NOTICE,
  getCodeExecutionLanguageLabel,
  getCodeExecutionNote,
  getCodeExecutionSavingCount,
  getCodeExecutionSkippedFiles,
  formatCodeExecutionStepReason,
  getCodeExecutionStepReason,
  isCodeExecutionStepFailed,
  readCodeExecutionConfirmed,
  stripCodeExecutionTool,
  writeCodeExecutionConfirmed,
} from '../../../app/utils/code-execution-ui'

import type { CodeExecutionView } from '#shared/utils/code-execution'

const DISCLAIMER = 'The provider runs the code; Besidka never executes it.'

describe('stripCodeExecutionTool', () => {
  it('removes only code_execution', () => {
    expect(
      stripCodeExecutionTool(['web_search', 'code_execution']),
    ).toEqual(['web_search'])
  })

  it('returns an equal list when the tool is absent', () => {
    expect(stripCodeExecutionTool(['web_search_exa'])).toEqual([
      'web_search_exa',
    ])
  })
})

describe('code execution part helpers', () => {
  const first = { type: 'tool-code_execution', toolCallId: 'a' }
  const second = { type: 'tool-code_execution', toolCallId: 'b' }
  const files = {
    type: 'data-code-execution-files',
    data: {
      savedCount: 1,
      skipped: [{ filename: 'big.csv', reason: 'too-large' }],
    },
  }
  const parts = [first, { type: 'text', text: 'hi' }, second, files]

  it('collects skipped files from the data part', () => {
    expect(getCodeExecutionSkippedFiles(parts)).toEqual([
      { filename: 'big.csv', reason: 'too-large' },
    ])
    expect(getCodeExecutionSkippedFiles([first])).toEqual([])
  })
})

describe('code execution step state', () => {
  const doneView: CodeExecutionView = {
    state: 'done',
    language: 'python',
    code: 'print(1)',
    codeTruncated: false,
    stdout: '1',
    stderr: '',
    stdoutTruncated: false,
    stderrTruncated: false,
    returnCode: 0,
    errorText: null,
  }

  it('treats a pending run as neither failed nor explained', () => {
    const running = { ...doneView, state: 'running' as const }

    expect(isCodeExecutionStepFailed(running, true)).toBe(false)
    expect(getCodeExecutionStepReason(running, true)).toBe('')
  })

  it('treats a run with exit code 0 as done', () => {
    expect(isCodeExecutionStepFailed(doneView, false)).toBe(false)
    expect(getCodeExecutionStepReason(doneView, false)).toBe('')
  })

  it('fails a non-zero exit code with that code as the reason', () => {
    const failed = { ...doneView, returnCode: 2 }

    expect(isCodeExecutionStepFailed(failed, false)).toBe(true)
    expect(getCodeExecutionStepReason(failed, false))
      .toBe('Exited with code 2')
  })

  it('fails a provider error with its error text as the reason', () => {
    const failed = {
      ...doneView,
      state: 'error' as const,
      returnCode: null,
      errorText: 'Container expired',
    }

    expect(isCodeExecutionStepFailed(failed, false)).toBe(true)
    expect(getCodeExecutionStepReason(failed, false))
      .toBe('Container expired')
  })

  it('does not fail a run without a result, whatever the reply state', () => {
    const unreported = {
      ...doneView,
      state: 'running' as const,
      returnCode: null,
    }

    expect(isCodeExecutionStepFailed(unreported, false)).toBe(false)
    expect(getCodeExecutionStepReason(unreported, false)).toBe('')
    expect(getCodeExecutionStepReason(unreported, false, false)).toBe('')
  })

  it('says a run did not report a result only once the reply is finished',
    () => {
      const unreported = {
        ...doneView,
        state: 'running' as const,
        returnCode: null,
      }

      expect(getCodeExecutionStepReason(unreported, false, true))
        .toBe('The run did not report a result')
      expect(getCodeExecutionStepReason(unreported, true, true)).toBe('')
    })

  it('formats a reason as one sentence without a second period', () => {
    expect(formatCodeExecutionStepReason('Exited with code 2'))
      .toBe('Exited with code 2.')
    expect(formatCodeExecutionStepReason('Container expired.'))
      .toBe('Container expired.')
    expect(formatCodeExecutionStepReason('Quota hit!')).toBe('Quota hit!')
  })
})

describe('getCodeExecutionSavingCount (BES-567)', () => {
  it('sums the files every step is still saving', () => {
    expect(getCodeExecutionSavingCount([
      { type: 'text', text: 'a' },
      {
        type: 'data-code-execution-saving',
        id: 'code-execution-saving-1',
        data: { count: 3 },
      },
      {
        type: 'data-code-execution-saving',
        id: 'code-execution-saving-2',
        data: { count: 2 },
      },
    ])).toBe(5)
  })

  it('is zero once every step has saved its files', () => {
    expect(getCodeExecutionSavingCount([
      {
        type: 'data-code-execution-saving',
        id: 'code-execution-saving-1',
        data: { count: 0 },
      },
    ])).toBe(0)
    expect(getCodeExecutionSavingCount([])).toBe(0)
  })
})

describe('getCodeExecutionLanguageLabel', () => {
  it('names each language', () => {
    expect(getCodeExecutionLanguageLabel('python')).toBe('Python')
    expect(getCodeExecutionLanguageLabel('bash')).toBe('Bash')
    expect(getCodeExecutionLanguageLabel('text')).toBe('Text')
  })

  it('states the truncation limits in kilobytes', () => {
    expect(CODE_EXECUTION_CODE_TRUNCATED_NOTICE).toBe(
      'Code was truncated to 32 KB.',
    )
    expect(CODE_EXECUTION_STREAM_TRUNCATED_NOTICE).toBe(
      'Output was truncated to 32 KB.',
    )
  })
})

describe('getCodeExecutionNote', () => {
  it('writes the Anthropic note with the configured prices', () => {
    expect(getCodeExecutionNote('anthropic', {
      anthropicCodeExecutionCostPerHourUsd: '0.05',
      anthropicCodeExecutionFreeHoursPerMonth: '1550',
    })).toBe(
      'Runs in Anthropic\'s sandbox on your API key. Anthropic bills '
      + 'container time at $0.05 per hour after 1,550 free hours a month '
      + 'for your organization, with a 5-minute minimum, and bills '
      + 'attached files even if no code runs. Free hours depend on your '
      + `organization. ${DISCLAIMER}`,
    )
  })

  it('omits Anthropic numbers that are not configured', () => {
    const note = getCodeExecutionNote('anthropic', {
      anthropicCodeExecutionCostPerHourUsd: '',
      anthropicCodeExecutionFreeHoursPerMonth: '',
    })

    expect(note).toContain('container time (see your provider\'s pricing),')
    expect(note).not.toContain('$')
    expect(note).not.toContain('free hours a month')
  })

  it('writes the OpenAI note with and without the price', () => {
    expect(getCodeExecutionNote('openai', {
      openaiCodeInterpreterCostPerSessionUsd: '0.03',
    })).toBe(
      'Runs in OpenAI\'s sandbox on your API key. OpenAI bills about $0.03 '
      + 'per container session (1 GB, up to 20 minutes), separate from '
      + `tokens. ${DISCLAIMER}`,
    )
    expect(getCodeExecutionNote('openai', {})).toContain(
      'bills container sessions separately from tokens '
      + '(see your provider\'s pricing).',
    )
  })

  it('writes the Google note without any price', () => {
    const note = getCodeExecutionNote('google', {})

    expect(note).toContain('There is no extra charge beyond tokens.')
    expect(note).toContain('Switzerland and the UK')
    expect(note.endsWith(DISCLAIMER)).toBe(true)
  })

  it('falls back to a generic note for another provider', () => {
    expect(getCodeExecutionNote('xai', {})).toContain(
      'See the provider\'s pricing.',
    )
    expect(getCodeExecutionNote(null, {}).endsWith(DISCLAIMER)).toBe(true)
  })

  it.each(['anthropic', 'openai', 'google', 'xai'])(
    'names the key of the organization on %s',
    (provider) => {
      const note = getCodeExecutionNote(provider, {}, true)

      expect(note).toMatch(/on the organization's (?:API|Gemini) key\./)
      expect(note).not.toMatch(/on your (?:API|Gemini) key/)
    },
  )

  it('never uses payment or donation wording', () => {
    for (const provider of ['anthropic', 'openai', 'google']) {
      const note = getCodeExecutionNote(provider, {}).toLowerCase()

      expect(note).not.toMatch(/donat|tip|subscribe|buy|pay us/)
    }
  })
})

describe('code execution confirmation storage', () => {
  const storedValues = new Map<string, string>()

  beforeEach(() => {
    storedValues.clear()
    vi.stubGlobal('localStorage', {
      getItem: (key: string) => storedValues.get(key) ?? null,
      setItem: (key: string, value: string) => {
        storedValues.set(key, value)
      },
    })
  })

  afterEach(() => {
    vi.unstubAllGlobals()
  })

  it('remembers a confirmation per provider', () => {
    expect(readCodeExecutionConfirmed('openai')).toBe(false)

    writeCodeExecutionConfirmed('openai')

    expect(readCodeExecutionConfirmed('openai')).toBe(true)
    expect(readCodeExecutionConfirmed('anthropic')).toBe(false)
    expect(storedValues.get('besidka:code-execution-confirmed:openai'))
      .toBe('true')
  })

  it('renders fine without storage', () => {
    vi.stubGlobal('localStorage', {
      getItem: () => {
        throw new Error('blocked')
      },
      setItem: () => {
        throw new Error('blocked')
      },
    })

    expect(readCodeExecutionConfirmed('openai')).toBe(false)
    expect(() => writeCodeExecutionConfirmed('openai')).not.toThrow()
  })

  it('treats a missing storage object as unconfirmed', () => {
    vi.stubGlobal('localStorage', undefined)

    expect(readCodeExecutionConfirmed('openai')).toBe(false)
    expect(() => writeCodeExecutionConfirmed('openai')).not.toThrow()
  })
})
