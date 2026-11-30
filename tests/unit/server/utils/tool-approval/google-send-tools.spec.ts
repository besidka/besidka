import { describe, expect, it, vi } from 'vitest'
import type { ToolSet } from 'ai'
import {
  declaresRunCode,
  getGoogleSendTools,
} from '~~/server/utils/tool-approval/google-send-tools'

type Reason = 'provider_tool_not_removable'
  | 'model_may_not_receive_google_data'
  | null

interface Outcome {
  offered: boolean
  reason: Reason
  guardCalled: boolean
}

function legacyOutcome(facts: {
  toolCallingAllowed: boolean | undefined
  providerToolsStayCallable: boolean
  runCodeDeclared: boolean
  holdsGoogleData: boolean
  recipientAllowed: boolean
}): Outcome {
  if (facts.toolCallingAllowed === false) {
    return { offered: false, reason: null, guardCalled: false }
  }

  if (facts.providerToolsStayCallable && !facts.holdsGoogleData) {
    return {
      offered: false,
      reason: 'provider_tool_not_removable',
      guardCalled: false,
    }
  }

  if (!facts.recipientAllowed) {
    return {
      offered: false,
      reason: 'model_may_not_receive_google_data',
      guardCalled: true,
    }
  }

  if (
    facts.providerToolsStayCallable
    && facts.holdsGoogleData
    && facts.runCodeDeclared
  ) {
    return { offered: false, reason: null, guardCalled: true }
  }

  return { offered: true, reason: null, guardCalled: true }
}

function plan() {
  return {
    candidates: {
      tools: { google__drive_search: { execute: vi.fn() } },
      entries: new Map([['google__drive_search', {}]]),
    } as never,
    gatewaySafeguards: false,
  }
}

describe('getGoogleSendTools against the order it had before the shared '
  + 'predicate, plus the Run code read filter of BES-519', () => {
  const toolCallingValues = [undefined, true, false]
  const booleans = [false, true]

  for (const toolCallingAllowed of toolCallingValues) {
    for (const providerToolsStayCallable of booleans) {
      for (const runCodeDeclared of booleans) {
        for (const holdsGoogleData of booleans) {
          for (const recipientAllowed of booleans) {
            const label = `toolCalling=${String(toolCallingAllowed)} `
              + `providerTool=${providerToolsStayCallable} `
              + `runCode=${runCodeDeclared} `
              + `holds=${holdsGoogleData} recipientAllowed=${recipientAllowed}`

            it(`answers like before for ${label}`, async () => {
              const mayReceiveGoogleData = vi.fn(async () => recipientAllowed)
              const decision = await getGoogleSendTools({
                plan: plan(),
                mayReceiveGoogleData,
                holdsGoogleData,
                providerToolsStayCallable,
                runCodeDeclared,
                ...(toolCallingAllowed === undefined
                  ? {}
                  : { toolCallingAllowed }),
                logger: { set: vi.fn(), warn: vi.fn() },
              })
              const expected = legacyOutcome({
                toolCallingAllowed,
                providerToolsStayCallable,
                runCodeDeclared,
                holdsGoogleData,
                recipientAllowed,
              })

              expect(Object.keys(decision.tools).length > 0)
                .toBe(expected.offered)
              expect(decision.withheldReason).toBe(expected.reason)
              expect(mayReceiveGoogleData.mock.calls.length > 0)
                .toBe(expected.guardCalled)
            })
          }
        }
      }
    }
  }

  it('writes the same log label for each reason', async () => {
    const cases: Array<[Record<string, unknown>, string]> = [
      [{ toolCallingAllowed: false }, 'tool-calling-off'],
      [
        { providerToolsStayCallable: true, holdsGoogleData: false },
        'provider-tools-declared',
      ],
      [{ recipientAllowed: false }, 'recipient-refused'],
    ]

    for (const [overrides, label] of cases) {
      const logger = { set: vi.fn(), warn: vi.fn() }

      await getGoogleSendTools({
        plan: plan(),
        mayReceiveGoogleData: async () => overrides.recipientAllowed !== false,
        ...overrides,
        logger,
      } as never)

      expect(logger.set).toHaveBeenCalledWith({
        attributes: { googleDataGuard: { googleTools: label } },
      })
    }
  })
})

describe('getGoogleSendTools with Run code declared on direct Anthropic in a '
  + 'chat that holds only attached Google copies (BES-519)', () => {
  const offeredNames = [
    'google__drive_list_picked',
    'google__drive_read_file',
    'google__drive_save_file',
    'google__drive_search',
    'google__drive_read_found_file',
    'google__drive_list_folder',
    'google__drive_create_file',
    'google__gmail_search',
    'google__gmail_read_thread',
    'google__gmail_create_draft',
    'google__calendar_list_events',
    'google__calendar_free_busy',
    'google__calendar_create_event',
  ]

  function fullPlan() {
    return {
      candidates: {
        tools: Object.fromEntries(offeredNames.map((name) => {
          return [name, { execute: vi.fn() }]
        })),
        entries: new Map<string, Record<string, unknown>>([
          ...offeredNames.map((name) => {
            return [name, { permissionMode: 'ask' }] as [
              string,
              Record<string, unknown>,
            ]
          }),
          ['google__drive_move', { permissionMode: 'blocked' }],
          ['google__gmail_search_blocked', { permissionMode: 'blocked' }],
        ]),
        permissionModes: new Map(),
      } as never,
      gatewaySafeguards: false,
    }
  }

  it('offers only the tools that return no content and the picked list and '
    + 'read, with no withheld note', async () => {
    const logger = { set: vi.fn(), warn: vi.fn() }
    const decision = await getGoogleSendTools({
      plan: fullPlan(),
      mayReceiveGoogleData: async () => true,
      holdsGoogleData: true,
      providerToolsStayCallable: true,
      runCodeDeclared: true,
      logger,
    })

    expect(Object.keys(decision.tools).sort()).toEqual([
      'google__calendar_create_event',
      'google__drive_create_file',
      'google__drive_list_picked',
      'google__drive_read_file',
      'google__drive_save_file',
      'google__gmail_create_draft',
    ])
    expect(decision.withheldReason).toBeNull()
    expect(logger.set).toHaveBeenCalledWith({
      attributes: {
        googleDataGuard: { googleTools: 'run-code-reads-withheld' },
      },
    })
  })

  it('keeps no entry of a withheld read, but keeps Blocked entries so a '
    + 'replayed approval is denied as blocked', async () => {
    const decision = await getGoogleSendTools({
      plan: fullPlan(),
      mayReceiveGoogleData: async () => true,
      holdsGoogleData: true,
      providerToolsStayCallable: true,
      runCodeDeclared: true,
      logger: { set: vi.fn(), warn: vi.fn() },
    })
    const entryNames = [...decision.entries.keys()]

    expect(entryNames).toEqual(expect.arrayContaining([
      'google__drive_list_picked',
      'google__drive_save_file',
      'google__drive_move',
      'google__gmail_search_blocked',
    ]))
    expect(entryNames).not.toContain('google__gmail_search')
    expect(entryNames).toContain('google__drive_read_file')
    expect(entryNames).not.toContain('google__drive_search')
    expect(entryNames).not.toContain('google__calendar_free_busy')
  })

  it('offers every Google tool when the provider tool that stays callable is '
    + 'not Run code, such as web search', async () => {
    const logger = { set: vi.fn(), warn: vi.fn() }
    const decision = await getGoogleSendTools({
      plan: fullPlan(),
      mayReceiveGoogleData: async () => true,
      holdsGoogleData: true,
      providerToolsStayCallable: true,
      runCodeDeclared: false,
      logger,
    })

    expect(Object.keys(decision.tools).sort())
      .toEqual([...offeredNames].sort())
    expect(decision.withheldReason).toBeNull()
    expect(logger.set).not.toHaveBeenCalled()
  })

  it('offers every Google tool when no provider tool stays callable, as in '
    + 'a chat where a Google tool already returned content', async () => {
    const logger = { set: vi.fn(), warn: vi.fn() }
    const decision = await getGoogleSendTools({
      plan: fullPlan(),
      mayReceiveGoogleData: async () => true,
      holdsGoogleData: true,
      providerToolsStayCallable: false,
      logger,
    })

    expect(Object.keys(decision.tools).sort())
      .toEqual([...offeredNames].sort())
    expect(logger.set).not.toHaveBeenCalled()
  })

  it('still withholds every Google tool with the note in a chat without '
    + 'Google data', async () => {
    const decision = await getGoogleSendTools({
      plan: fullPlan(),
      mayReceiveGoogleData: async () => true,
      holdsGoogleData: false,
      providerToolsStayCallable: true,
      logger: { set: vi.fn(), warn: vi.fn() },
    })

    expect(decision.tools).toEqual({})
    expect(decision.withheldReason).toBe('provider_tool_not_removable')
  })

  it('writes no log line when nothing is withheld', async () => {
    const logger = { set: vi.fn(), warn: vi.fn() }
    const decision = await getGoogleSendTools({
      plan: {
        candidates: {
          tools: { google__drive_save_file: { execute: vi.fn() } },
          entries: new Map([['google__drive_save_file', {}]]),
        } as never,
        gatewaySafeguards: false,
      },
      mayReceiveGoogleData: async () => true,
      holdsGoogleData: true,
      providerToolsStayCallable: true,
      runCodeDeclared: true,
      logger,
    })

    expect(Object.keys(decision.tools)).toEqual(['google__drive_save_file'])
    expect(logger.set).not.toHaveBeenCalled()
  })
})

describe('declaresRunCode', () => {
  it('is true only for the provider Run code tool', () => {
    expect(declaresRunCode({
      code_execution: { type: 'provider' },
    } as unknown as ToolSet)).toBe(true)
    expect(declaresRunCode({
      web_search_preview: { type: 'provider' },
    } as unknown as ToolSet)).toBe(false)
    expect(declaresRunCode({
      code_execution: { execute: vi.fn() },
    } as unknown as ToolSet)).toBe(false)
    expect(declaresRunCode(undefined)).toBe(false)
  })
})
