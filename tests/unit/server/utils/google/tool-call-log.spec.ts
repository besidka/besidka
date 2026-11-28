import { describe, expect, it, vi } from 'vitest'
import type { ToolSet } from 'ai'
import {
  GOOGLE_TOOL_GENERIC_ERROR_TEXT,
  createGoogleToolCallLog,
  googleReasonForLog,
  googleToolPersistedErrorText,
  isGooglePersistedErrorText,
  markGoogleToolFailure,
  readGoogleToolFailure,
} from '~~/server/utils/google/tool-call-log'
import type {
  GoogleToolCallOutcome,
} from '~~/server/utils/google/tool-call-log'

const ALL_OUTCOMES: GoogleToolCallOutcome[] = [
  'ok',
  'invalid_input',
  'call_cap',
  'not_connected',
  'needs_reauth',
  'missing_scope',
  'token_unavailable',
  'http_error',
  'too_large',
  'timeout',
  'unreachable',
  'error',
]

function createLogger() {
  return { set: vi.fn() }
}

function toolSetOf(execute: (input: unknown, options: unknown) => unknown) {
  return {
    google__calendar_list_events: {
      description: 'List events',
      inputSchema: {},
      execute,
      requiresFollowUpTurn: true,
    },
    google__no_execute: { description: 'Declared only', inputSchema: {} },
  } as unknown as ToolSet
}

describe('the Google tool call log', () => {
  it('records a successful call with its duration and item count', async () => {
    const logger = createLogger()
    const callLog = createGoogleToolCallLog(logger)
    const wrapped = callLog.wrap(toolSetOf(async () => {
      return { references: [{ id: 'a' }, { id: 'b' }], secret: 'Salary talk' }
    }))
    const execute = wrapped.google__calendar_list_events!.execute as (
      input: unknown,
      options: unknown,
    ) => Promise<unknown>

    const result = await execute(
      { from: '2026-12-01T00:00:00Z' },
      { toolCallId: 'call-1' },
    )

    expect(result).toEqual({
      references: [{ id: 'a' }, { id: 'b' }],
      secret: 'Salary talk',
    })
    expect(callLog.outcomeOf('call-1')).toEqual({
      tool: 'google__calendar_list_events',
      outcome: 'ok',
      durationMs: expect.any(Number),
      items: 2,
    })
  })

  it('omits the item count when the result has no references', async () => {
    const callLog = createGoogleToolCallLog(createLogger())
    const wrapped = callLog.wrap(toolSetOf(async () => 'plain'))

    await (wrapped.google__calendar_list_events!.execute as Function)(
      {},
      { toolCallId: 'call-2' },
    )

    expect(callLog.outcomeOf('call-2')).not.toHaveProperty('items')
  })

  it('keeps every other property of the tool and skips tools without '
    + 'execute', () => {
    const callLog = createGoogleToolCallLog(createLogger())
    const original = toolSetOf(async () => 'ok')
    const wrapped = callLog.wrap(original)

    expect(wrapped.google__calendar_list_events).toMatchObject({
      description: 'List events',
      requiresFollowUpTurn: true,
    })
    expect(wrapped.google__no_execute).toBe(original.google__no_execute)
    expect(wrapped.google__calendar_list_events)
      .not.toBe(original.google__calendar_list_events)
  })

  it('records a marked failure and rethrows the same error', async () => {
    const logger = createLogger()
    const callLog = createGoogleToolCallLog(logger)
    const failure = markGoogleToolFailure(new Error('Google says Salary talk'), {
      outcome: 'http_error',
      code: 'no_access',
      httpStatus: 403,
      reason: 'forbidden',
    })
    const wrapped = callLog.wrap(toolSetOf(async () => {
      throw failure
    }))

    await expect(
      (wrapped.google__calendar_list_events!.execute as Function)(
        {},
        { toolCallId: 'call-3' },
      ),
    ).rejects.toBe(failure)

    expect(callLog.outcomeOf('call-3')).toEqual({
      tool: 'google__calendar_list_events',
      outcome: 'http_error',
      code: 'no_access',
      httpStatus: 403,
      reason: 'forbidden',
      durationMs: expect.any(Number),
    })
    expect(JSON.stringify(logger.set.mock.calls)).not.toContain('Salary')
  })

  it('records an unmarked failure as a plain error', async () => {
    const callLog = createGoogleToolCallLog(createLogger())
    const wrapped = callLog.wrap(toolSetOf(async () => {
      throw new Error('anything')
    }))

    await expect(
      (wrapped.google__calendar_list_events!.execute as Function)(
        {},
        { toolCallId: 'call-4' },
      ),
    ).rejects.toThrow('anything')

    expect(callLog.outcomeOf('call-4')).toEqual({
      tool: 'google__calendar_list_events',
      outcome: 'error',
      durationMs: expect.any(Number),
    })
  })

  it('logs each call once with only the record, never the arguments',
    async () => {
      const logger = createLogger()
      const callLog = createGoogleToolCallLog(logger)
      const wrapped = callLog.wrap(toolSetOf(async () => ({ references: [] })))
      const execute = wrapped.google__calendar_list_events!.execute as Function

      await execute({ from: 'SECRET-FROM' }, { toolCallId: 'a' })
      await execute({ from: 'SECRET-FROM' }, { toolCallId: 'b' })

      expect(logger.set).toHaveBeenCalledTimes(2)
      expect(logger.set).toHaveBeenNthCalledWith(1, {
        attributes: {
          googleToolCalls: [{
            tool: 'google__calendar_list_events',
            outcome: 'ok',
            durationMs: expect.any(Number),
            items: 0,
          }],
        },
      })
      expect(JSON.stringify(logger.set.mock.calls)).not.toContain('SECRET')
    })

  it('records an invalid input without overwriting an executed call', async () => {
    const logger = createLogger()
    const callLog = createGoogleToolCallLog(logger)
    const wrapped = callLog.wrap(toolSetOf(async () => 'ok'))

    callLog.recordInvalidInput('bad-1', 'google__calendar_list_events')

    expect(callLog.outcomeOf('bad-1')).toEqual({
      tool: 'google__calendar_list_events',
      outcome: 'invalid_input',
    })

    await (wrapped.google__calendar_list_events!.execute as Function)(
      {},
      { toolCallId: 'ran-1' },
    )
    callLog.recordInvalidInput('ran-1', 'google__calendar_list_events')

    expect(callLog.outcomeOf('ran-1')?.outcome).toBe('ok')
    expect(logger.set).toHaveBeenCalledTimes(2)
  })

  it('has no outcome for a call it never saw', () => {
    expect(createGoogleToolCallLog(createLogger()).outcomeOf('nope'))
      .toBeUndefined()
  })
})

describe('marking a failure', () => {
  it('attaches the detail out of sight and returns the same error', () => {
    const error = new Error('x')
    const marked = markGoogleToolFailure(error, { outcome: 'timeout' })

    expect(marked).toBe(error)
    expect(readGoogleToolFailure(error)).toEqual({ outcome: 'timeout' })
    expect(Object.keys(error)).toEqual([])
    expect(JSON.stringify(error)).toBe('{}')
  })

  it('reads nothing from a value that was never marked', () => {
    expect(readGoogleToolFailure(new Error('x'))).toBeUndefined()
    expect(readGoogleToolFailure('text')).toBeUndefined()
    expect(readGoogleToolFailure(null)).toBeUndefined()
  })
})

describe('googleReasonForLog', () => {
  it.each([
    'forbidden',
    'insufficientPermissions',
    'accessNotConfigured',
    'SERVICE_DISABLED',
    'rateLimitExceeded',
    'userRateLimitExceeded',
    'quotaExceeded',
    'calendarUsageLimitsExceeded',
    'notFound',
    'badRequest',
    'invalid',
    'authError',
    'backendError',
    'duplicate',
    'timeRangeEmpty',
    'required',
    'unauthorized',
    'dailyLimitExceeded',
  ])('passes %s through', (reason) => {
    expect(googleReasonForLog(reason)).toBe(reason)
  })

  it('reduces any other text to other and an empty one to nothing', () => {
    expect(googleReasonForLog('Salary talk with eve@evil.example'))
      .toBe('other')
    expect(googleReasonForLog('')).toBeUndefined()
    expect(googleReasonForLog(null)).toBeUndefined()
    expect(googleReasonForLog(undefined)).toBeUndefined()
  })
})

describe('googleToolPersistedErrorText', () => {
  it.each([
    ['invalid_input', 'the model\'s request was not valid, so nothing was sent '
    + 'to Google.'],
    ['call_cap', 'the limit of Google tool calls for this message was '
    + 'reached, so nothing was sent to Google.'],
    ['too_large', 'Google\'s answer was too large to use.'],
    ['timeout', 'Google did not answer in time.'],
    ['unreachable', 'Google could not be reached.'],
  ] as const)('says the class of %s in fixed words', (outcome, tail) => {
    expect(googleToolPersistedErrorText({ tool: 'google__x', outcome }))
      .toBe(`The Google tool did not return a result: ${tail}`)
  })

  it.each([
    'not_connected',
    'needs_reauth',
    'missing_scope',
    'token_unavailable',
  ] as const)('gives the connection outcome %s its own sentence', (outcome) => {
    const text = googleToolPersistedErrorText({ tool: 'google__x', outcome })

    expect(text).toMatch(/^The Google tool did not return a result: /)
    expect(text).not.toBe(GOOGLE_TOOL_GENERIC_ERROR_TEXT)
    expect(isGooglePersistedErrorText(text)).toBe(true)
  })

  it('names an allowed HTTP status and nothing else', () => {
    expect(googleToolPersistedErrorText({
      tool: 'google__x',
      outcome: 'http_error',
      httpStatus: 403,
    })).toBe('The Google tool did not return a result: Google answered 403.')
    expect(googleToolPersistedErrorText({
      tool: 'google__x',
      outcome: 'http_error',
      httpStatus: 418,
    })).toBe('The Google tool did not return a result: Google answered with '
      + 'an error.')
    expect(googleToolPersistedErrorText({
      tool: 'google__x',
      outcome: 'http_error',
    })).toBe('The Google tool did not return a result: Google answered with '
      + 'an error.')
  })

  it('falls back to the generic sentence for ok, error and no record', () => {
    expect(googleToolPersistedErrorText(undefined))
      .toBe(GOOGLE_TOOL_GENERIC_ERROR_TEXT)
    expect(googleToolPersistedErrorText({ tool: 'google__x', outcome: 'ok' }))
      .toBe(GOOGLE_TOOL_GENERIC_ERROR_TEXT)
    expect(googleToolPersistedErrorText({
      tool: 'google__x',
      outcome: 'error',
    })).toBe(GOOGLE_TOOL_GENERIC_ERROR_TEXT)
  })

  it('never puts the code or reason of a record into the sentence', () => {
    const text = googleToolPersistedErrorText({
      tool: 'google__x',
      outcome: 'http_error',
      httpStatus: 403,
      code: 'no_access',
      reason: 'forbidden',
    })

    expect(text).not.toContain('forbidden')
    expect(text).not.toContain('no_access')
  })
})

describe('isGooglePersistedErrorText', () => {
  it('is true for every sentence the family can produce', () => {
    for (const outcome of ALL_OUTCOMES) {
      for (const httpStatus of [undefined, 400, 403, 429, 504, 418]) {
        expect(isGooglePersistedErrorText(googleToolPersistedErrorText({
          tool: 'google__x',
          outcome,
          ...(httpStatus ? { httpStatus } : {}),
        }))).toBe(true)
      }
    }
  })

  it('is false for any other text', () => {
    expect(isGooglePersistedErrorText('Google says Salary talk')).toBe(false)
    expect(isGooglePersistedErrorText(
      'The Google tool did not return a result: Google answered 999.',
    )).toBe(false)
    expect(isGooglePersistedErrorText('')).toBe(false)
    expect(isGooglePersistedErrorText(undefined)).toBe(false)
    expect(isGooglePersistedErrorText(42)).toBe(false)
  })
})
