import { describe, expect, it, vi } from 'vitest'
import type { ModelTool } from '#shared/types/providers.d'
import { RUN_CODE_REQUEST_TOOL_NAME } from '#shared/utils/run-code-request'
import { isToolBudgetDataPart } from '#shared/utils/tool-rounds'
import type { ToolPermissionMode } from '#shared/utils/tool-approval-policy'
import {
  RUN_CODE_REQUEST_LEFT_OUT_TEXT,
  RUN_CODE_REQUEST_NO_EARLIER_FILES_TEXT,
  RUN_CODE_REQUEST_NOT_FOUND_TEXT,
  RUN_CODE_REQUEST_PENDING_TEXT,
  RUN_CODE_REQUEST_RESULT_TEXT,
  RUN_CODE_REQUEST_TOOL_DESCRIPTION,
  RUN_CODE_REQUEST_UNAVAILABLE_TEXT,
  buildRunCodeRequestApprovalEntry,
  canOfferRunCodeRequest,
  createRunCodeRequestTool,
  hasTurnedOnRunCode,
  readRunCodeRequestCallFileIds,
  withholdCodeExecutionForBlockedMode,
} from '~~/server/utils/code-execution/run-code-request'
import { resolveToolApproval } from '~~/server/utils/tool-approval/policy'
import { createSendToolApproval } from '~~/server/utils/tool-approval/send'
import { createApprovalState } from '~~/server/utils/tool-approval/state'
import { applyRememberGrants } from '~~/server/utils/tool-approval/continuation'

const runCodeMocks = vi.hoisted(() => ({
  setRunCodeRequestMode: vi.fn(async () => {}),
}))

vi.mock(
  '~~/server/utils/code-execution/run-code-request',
  async (importOriginal) => {
    const actual = await importOriginal<
      typeof import('~~/server/utils/code-execution/run-code-request')
    >()

    return {
      ...actual,
      setRunCodeRequestMode: runCodeMocks.setRunCodeRequestMode,
    }
  },
)

type OfferInput = Parameters<typeof canOfferRunCodeRequest>[0]

function offerInput(overrides: Partial<OfferInput> = {}): OfferInput {
  return {
    isCodeExecutionActive: true,
    isToolApprovalsActive: true,
    isToolCallingAllowed: true,
    gatewayId: undefined,
    providerId: 'anthropic',
    modelId: 'claude-haiku-4-5',
    modelTools: ['web_search', 'code_execution'],
    requestedTools: [] as ModelTool[],
    holdsGoogleToolContent: false,
    mode: 'ask',
    ...overrides,
  }
}

function entry(mode: ToolPermissionMode = 'ask') {
  return buildRunCodeRequestApprovalEntry({
    mode,
    providerId: 'openai',
    publicConfig: {},
  })
}

describe('canOfferRunCodeRequest', () => {
  it('offers the request when Run code is available but off', () => {
    expect(canOfferRunCodeRequest(offerInput())).toBe(true)
    expect(canOfferRunCodeRequest(offerInput({ mode: 'allow' }))).toBe(true)
    expect(canOfferRunCodeRequest(offerInput({
      providerId: 'google',
      modelId: 'gemini-3-flash',
    }))).toBe(true)
  })

  it.each<[string, Partial<OfferInput>]>([
    ['the feature is off', { isCodeExecutionActive: false }],
    ['approvals are off', { isToolApprovalsActive: false }],
    ['tools cannot be called', { isToolCallingAllowed: false }],
    ['a gateway routes the model', { gatewayId: 'openrouter' }],
    ['the provider has no sandbox', { providerId: 'xai' }],
    ['the model has no Run code', { modelTools: ['web_search'] }],
    ['the model is Gemini 2.5', {
      providerId: 'google',
      modelId: 'gemini-2.5-flash-lite',
    }],
    ['Run code is already on', {
      requestedTools: ['code_execution'] as ModelTool[],
    }],
    ['the chat holds Google tool content', { holdsGoogleToolContent: true }],
    ['the user set it to Blocked', { mode: 'blocked' }],
  ])('does not offer it when %s', (_label, overrides) => {
    expect(canOfferRunCodeRequest(offerInput(overrides))).toBe(false)
  })
})

describe('withholdCodeExecutionForBlockedMode (BES-639)', () => {
  const gate = {
    tools: ['web_search', 'code_execution'] as ModelTool[],
    active: true,
    filesActive: true,
  }

  it('drops Run code when the user set it to Blocked', () => {
    expect(withholdCodeExecutionForBlockedMode(gate, 'blocked')).toEqual({
      tools: ['web_search'],
      active: false,
      filesActive: false,
    })
  })

  it.each<[string, ToolPermissionMode | null]>([
    ['Needs approval', 'ask'],
    ['Always allow', 'allow'],
    ['no setting', null],
  ])('keeps Run code under %s', (_label, mode) => {
    expect(withholdCodeExecutionForBlockedMode(gate, mode)).toBe(gate)
  })
})

describe('request_run_code tool', () => {
  it('tells the model to ask before giving back an edited attached file',
    () => {
      expect(RUN_CODE_REQUEST_TOOL_DESCRIPTION)
        .toContain('always needs Run code')
      expect(RUN_CODE_REQUEST_TOOL_DESCRIPTION)
        .toContain('never rebuild the file with')
      expect(RUN_CODE_REQUEST_TOOL_DESCRIPTION)
        .toContain('cannot change an attached file')
      expect(RUN_CODE_REQUEST_TOOL_DESCRIPTION)
        .toContain('never say you saved, edited or attached a file')
    })

  it('records the run and tells the model to stop until Run code is on',
    async () => {
      const onRun = vi.fn(async () => {})
      const tools = createRunCodeRequestTool({
        isRunCodeOn: false,
        isUnavailable: () => false,
        onRun,
      })
      const requestTool = tools[RUN_CODE_REQUEST_TOOL_NAME] as unknown as {
        execute: (input: unknown, options: unknown) => Promise<unknown>
      }

      await expect(requestTool.execute({ reason: 'Edit the sheet' }, {}))
        .resolves.toEqual({
          status: 'on',
          message: RUN_CODE_REQUEST_PENDING_TEXT,
        })
      expect(onRun).toHaveBeenCalledOnce()
    })

  it('tells the model to write code when the send already runs it',
    async () => {
      const tools = createRunCodeRequestTool({
        isRunCodeOn: true,
        isUnavailable: () => false,
        onRun: async () => {},
      })
      const requestTool = tools[RUN_CODE_REQUEST_TOOL_NAME] as unknown as {
        execute: (input: unknown, options: unknown) => Promise<unknown>
      }

      await expect(requestTool.execute({ reason: 'Chart it' }, {}))
        .resolves.toMatchObject({ message: RUN_CODE_REQUEST_RESULT_TEXT })
    })

  it('turns nothing on once a Google tool returned content', async () => {
    const onRun = vi.fn(async () => {})
    const tools = createRunCodeRequestTool({
      isRunCodeOn: false,
      isUnavailable: () => true,
      onRun,
    })
    const requestTool = tools[RUN_CODE_REQUEST_TOOL_NAME] as unknown as {
      execute: (input: unknown, options: unknown) => Promise<unknown>
    }

    await expect(requestTool.execute({ reason: 'Edit the sheet' }, {}))
      .resolves.toEqual({
        status: 'unavailable',
        message: RUN_CODE_REQUEST_UNAVAILABLE_TEXT,
      })
    expect(onRun).not.toHaveBeenCalled()
  })
})

describe('hasTurnedOnRunCode', () => {
  const part = (output: unknown, state = 'output-available') => {
    return {
      type: `tool-${RUN_CODE_REQUEST_TOOL_NAME}`,
      toolCallId: 'call-run',
      state,
      output,
    }
  }

  it('reads a request that answered on', () => {
    expect(hasTurnedOnRunCode([{ type: 'step-start' }, part({
      status: 'on',
      message: 'On',
    })])).toBe(true)
  })

  it('ignores an unavailable, pending or missing request', () => {
    expect(hasTurnedOnRunCode([part({ status: 'unavailable' })])).toBe(false)
    expect(hasTurnedOnRunCode([part(undefined, 'approval-requested')]))
      .toBe(false)
    expect(hasTurnedOnRunCode([{ type: 'text', text: 'Hi' }, null]))
      .toBe(false)
  })
})

describe('the approval of request_run_code', () => {
  it('shows the model\'s reason and the provider\'s cost note', () => {
    const requestEntry = entry()

    expect(requestEntry.descriptor).toMatchObject({
      family: 'native',
      toolName: RUN_CODE_REQUEST_TOOL_NAME,
    })
    expect(requestEntry.summarize?.({ reason: 'Read the CSV' }))
      .toBe('Read the CSV')
    expect(requestEntry.summarize?.({})).toBe(
      'Besidka wants to turn on Run code',
    )
    expect(requestEntry.preview?.({})).toContain('OpenAI\'s sandbox')
  })

  it('asks every time with Allow once and Always allow, whatever the taint',
    () => {
      const state = createApprovalState()

      expect(resolveToolApproval({
        descriptor: entry().descriptor,
        state,
        permissionMode: 'ask',
      })).toMatchObject({
        status: { type: 'user-approval', reason: 'always-ask' },
        rememberOptions: ['once', 'always'],
        rule: 16,
      })

      state.taint.add('web')

      expect(resolveToolApproval({
        descriptor: entry().descriptor,
        state,
        permissionMode: 'ask',
      }).rule).toBe(16)
    })

  it('is denied in every mode once a Google tool returned content', () => {
    const state = createApprovalState()

    state.googleToolContent = true

    for (const permissionMode of ['ask', 'allow'] as const) {
      expect(resolveToolApproval({
        descriptor: entry(permissionMode).descriptor,
        state,
        permissionMode,
      })).toMatchObject({
        status: { type: 'denied', reason: 'google-run-code' },
        rule: 16,
      })
    }
  })

  it('runs without asking under Always allow and marks the grant', () => {
    const approval = createSendToolApproval({ state: createApprovalState() })

    approval.registerTools(
      { [RUN_CODE_REQUEST_TOOL_NAME]: {} } as never,
      new Map([[RUN_CODE_REQUEST_TOOL_NAME, entry('allow')]]),
    )

    expect(approval.toolApproval({
      toolCall: {
        toolCallId: 'call-1',
        toolName: RUN_CODE_REQUEST_TOOL_NAME,
        input: { reason: 'Edit the sheet' },
      },
    })).toBe('not-applicable')
    expect(approval.getGrantScope('call-1')).toBe('always')
  })

  it('stores Always allow when the card is answered that way', async () => {
    runCodeMocks.setRunCodeRequestMode.mockClear()

    await applyRememberGrants({
      db: {} as never,
      userId: 7,
      chatPublicId: 'chat-1',
      decisions: [{
        approvalId: 'approval-1',
        toolCallId: 'call-1',
        toolName: RUN_CODE_REQUEST_TOOL_NAME,
        approved: true,
        remember: 'always',
      } as never],
      entries: new Map([[RUN_CODE_REQUEST_TOOL_NAME, entry()]]),
      logger: { set: vi.fn() },
    })

    expect(runCodeMocks.setRunCodeRequestMode)
      .toHaveBeenCalledWith(7, 'allow', {})
  })
})

describe('the run-code round', () => {
  it('accepts a budget part that continues because Run code turned on',
    () => {
      expect(isToolBudgetDataPart({
        type: 'data-tool-budget',
        data: {
          round: 1,
          maxRounds: 10,
          reason: 'run-code',
          model: 'claude-haiku-4-5',
          gateway: null,
          reasoning: 'off',
          connectorIds: [],
        },
      })).toBe(true)
    })
})

describe('earlier files for Run code (BES-560)', () => {
  it('tells the model to pass earlier file ids instead of asking again', () => {
    expect(RUN_CODE_REQUEST_TOOL_DESCRIPTION).toContain('fileIds')
    expect(RUN_CODE_REQUEST_TOOL_DESCRIPTION)
      .toContain('never ask the user to send them again')
  })

  it('reads unique string ids, at most ten', () => {
    expect(readRunCodeRequestCallFileIds({
      reason: 'Crop',
      fileIds: ['a', 'a', '', 3, ...Array.from({ length: 12 }, (_, index) => {
        return `id-${index}`
      })],
    })).toEqual(['a', ...Array.from({ length: 9 }, (_, index) => {
      return `id-${index}`
    })])
    expect(readRunCodeRequestCallFileIds({ reason: 'Crop' })).toEqual([])
    expect(readRunCodeRequestCallFileIds(null)).toEqual([])
  })

  it('reports the files that reach the sandbox and the ids that do not',
    async () => {
      const resolveFiles = vi.fn(async () => ({
        names: ['page-1.jpg'],
        notFoundIds: ['missing'],
      }))
      const tools = createRunCodeRequestTool({
        isRunCodeOn: false,
        isUnavailable: () => false,
        onRun: async () => {},
        resolveFiles,
      })
      const requestTool = tools[RUN_CODE_REQUEST_TOOL_NAME] as unknown as {
        execute: (input: unknown, options: unknown) => Promise<unknown>
      }

      await expect(requestTool.execute({
        reason: 'Crop the pictures',
        fileIds: ['f1', 'missing'],
      }, {})).resolves.toEqual({
        status: 'on',
        message: RUN_CODE_REQUEST_PENDING_TEXT,
        sandboxFiles: ['page-1.jpg'],
        notFound: ['missing'],
        notFoundNote: RUN_CODE_REQUEST_NOT_FOUND_TEXT,
      })
      expect(resolveFiles).toHaveBeenCalledWith(['f1', 'missing'])
    })

  it('names the earlier files on the approval card', async () => {
    const entry = buildRunCodeRequestApprovalEntry({
      mode: 'ask',
      providerId: 'anthropic',
      publicConfig: {},
      resolveFileNames: async () => ({
        names: ['page-1.jpg', 'page-2.jpg'],
        notFound: 1,
      }),
    })

    await expect(entry.describe?.({
      reason: 'Crop the pictures',
      fileIds: ['f1', 'f2', 'x'],
    })).resolves.toBe('Crop the pictures Files from earlier in this chat: '
      + 'page-1.jpg, page-2.jpg. 1 file was not found in this chat and will '
      + 'not be shared.')
    await expect(entry.describe?.({ reason: 'Crop' })).resolves.toBeNull()
  })

  it('reports the files that do not fit the sandbox limits', async () => {
    const tools = createRunCodeRequestTool({
      isRunCodeOn: true,
      isUnavailable: () => false,
      onRun: async () => {},
      resolveFiles: async () => ({
        names: ['page-1.jpg'],
        notFoundIds: [],
        leftOutNames: ['huge.tif'],
      }),
    })
    const requestTool = tools[RUN_CODE_REQUEST_TOOL_NAME] as unknown as {
      execute: (input: unknown, options: unknown) => Promise<unknown>
    }

    await expect(requestTool.execute({
      reason: 'Crop',
      fileIds: ['f1', 'f2'],
    }, {})).resolves.toEqual({
      status: 'on',
      message: RUN_CODE_REQUEST_RESULT_TEXT,
      sandboxFiles: ['page-1.jpg'],
      leftOut: ['huge.tif'],
      leftOutNote: RUN_CODE_REQUEST_LEFT_OUT_TEXT,
    })
  })

  it('tells the model earlier files do not reach this sandbox', async () => {
    const onRun = vi.fn(async () => {})
    const tools = createRunCodeRequestTool({
      isRunCodeOn: false,
      isUnavailable: () => false,
      onRun,
    })
    const requestTool = tools[RUN_CODE_REQUEST_TOOL_NAME] as unknown as {
      execute: (input: unknown, options: unknown) => Promise<unknown>
    }

    await expect(requestTool.execute({
      reason: 'Crop',
      fileIds: ['f1'],
    }, {})).resolves.toEqual({
      status: 'on',
      message: RUN_CODE_REQUEST_PENDING_TEXT,
      sandboxFiles: [],
      earlierFilesNote: RUN_CODE_REQUEST_NO_EARLIER_FILES_TEXT,
    })
    expect(onRun).toHaveBeenCalledOnce()
  })

  it('says on the card that earlier files are not shared with this model',
    async () => {
      const entry = buildRunCodeRequestApprovalEntry({
        mode: 'ask',
        providerId: 'google',
        publicConfig: {},
      })

      await expect(entry.describe?.({
        reason: 'Crop the pictures',
        fileIds: ['f1'],
      })).resolves.toBe('Crop the pictures Files from earlier in this chat '
        + 'are not shared with this model.')
      await expect(entry.describe?.({ reason: 'Crop' })).resolves.toBeNull()
    })

  it('counts the files that do not fit on the card', async () => {
    const entry = buildRunCodeRequestApprovalEntry({
      mode: 'ask',
      providerId: 'anthropic',
      publicConfig: {},
      resolveFileNames: async () => ({
        names: ['page-1.jpg'],
        notFound: 0,
        leftOut: 2,
      }),
    })

    await expect(entry.describe?.({
      reason: 'Crop',
      fileIds: ['f1', 'f2', 'f3'],
    })).resolves.toBe('Crop Files from earlier in this chat: page-1.jpg. '
      + '2 files do not fit the 10 files and 20 MB limit and will not be '
      + 'shared.')
  })
})
