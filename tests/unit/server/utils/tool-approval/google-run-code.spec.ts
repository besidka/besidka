import { describe, expect, it } from 'vitest'
import type { ToolSet } from 'ai'
import { googleToolWithholdsRunCode } from '#shared/utils/google-tool-approvals'
import { SEND_TOOL_DENIAL_TEXT } from '~~/server/utils/tool-approval/denial-texts'
import {
  chatHoldsGoogleData,
  chatHoldsGoogleToolContent,
  withholdCodeExecutionForGoogleToolContent,
} from '~~/server/utils/tool-approval/google'
import { createToolRoundApprovalState } from '~~/server/utils/tool-approval/round-state'
import {
  buildConnectorApprovalEntry,
  buildGoogleApprovalEntry,
  buildMemoryApprovalEntry,
  createSendToolApproval,
  presetApprovalTaint,
} from '~~/server/utils/tool-approval/send'
import type { SendToolEntry } from '~~/server/utils/tool-approval/send'
import { TOOL_APPROVAL_BESIDKA_READ_SOURCE } from '#shared/utils/tool-approval-policy'
import {
  createApprovalState,
  deserializeApprovalState,
  serializeApprovalState,
} from '~~/server/utils/tool-approval/state'
import type { ApprovalState } from '~~/server/utils/tool-approval/state'

const HASH = 'e'.repeat(64)
const LIST_PICKED = 'google__drive_list_picked'
const READ_PICKED = 'google__drive_read_file'
const SAVE_FILE = 'google__drive_save_file'
const GMAIL_SEARCH = 'google__gmail_search'
const GMAIL_READ = 'google__gmail_read_thread'
const CALENDAR_LIST = 'google__calendar_list_events'
const CONNECTOR_TOOL = 'mcp__linear__search_issues'

const PROVIDER_TOOLS = {
  code_execution: { type: 'provider' },
  web_search: { type: 'provider' },
  web_search_brave: { execute: () => null },
} as unknown as ToolSet

function toolPart(
  toolName: string,
  overrides: Record<string, unknown> = {},
) {
  return {
    type: `tool-${toolName}`,
    toolCallId: `call-${toolName}`,
    state: 'output-available',
    input: {},
    output: { references: [{ id: 'ref-1', kind: 'drive-file' }] },
    ...overrides,
  }
}

function attachedCopyMessage() {
  return {
    role: 'user',
    parts: [
      { type: 'text', text: 'Fix the totals in this sheet' },
      {
        type: 'file',
        mediaType: 'application/vnd.openxmlformats-officedocument.'
          + 'spreadsheetml.sheet',
        filename: 'Budget.xlsx',
        url: '/files/google-copy.xlsx',
      },
    ],
  }
}

function googleEntry(toolName: string, kind: 'read' | 'write') {
  return buildGoogleApprovalEntry({
    toolName,
    kind,
    definitionHash: HASH,
    summary: `Besidka wants to run ${toolName}`,
    toolApprovalsActive: true,
    ...(kind === 'read' ? { chatGrantHash: HASH } : {}),
  })
}

function presetState(input: {
  holdsGoogleData: boolean
  holdsGoogleToolContent?: boolean
}): ApprovalState {
  const state = createApprovalState()

  presetApprovalTaint(state, {
    requestedTools: [],
    holdsUntrustedKnowledge: false,
    holdsArtifactContext: false,
    holdsSkillText: false,
    holdsPastChatExcerpts: false,
    isBranchedFromShare: false,
    ...input,
  })

  return state
}

const BESIDKA_READ = 'besidka__list_files'
const BESIDKA_READ_FILE = 'besidka__read_file'
const BESIDKA_GET_ARTIFACT = 'besidka__get_artifact'
const BESIDKA_LIST_ARTIFACTS = 'besidka__list_artifacts'
const BESIDKA_WRITE = 'besidka__create_file'
const BESIDKA_LIST_CHATS = 'besidka__list_chats'

function besidkaEntry(
  toolName: string,
  access: 'read' | 'write',
): SendToolEntry {
  return {
    descriptor: {
      family: 'besidka',
      access,
      toolName,
      definitionHash: HASH,
      destructiveHint: false,
    },
    summary: `Besidka wants to run ${toolName}`,
    permissionMode: 'allow',
    taint: 'besidka',
    readSource: TOOL_APPROVAL_BESIDKA_READ_SOURCE,
    connector: null,
  }
}

function besidkaApprovalFor(state: ApprovalState) {
  const approval = createSendToolApproval({ state })

  approval.registerTools(PROVIDER_TOOLS, new Map([
    [BESIDKA_READ, besidkaEntry(BESIDKA_READ, 'read')],
    [BESIDKA_READ_FILE, besidkaEntry(BESIDKA_READ_FILE, 'read')],
    [BESIDKA_GET_ARTIFACT, besidkaEntry(BESIDKA_GET_ARTIFACT, 'read')],
    [BESIDKA_LIST_ARTIFACTS, besidkaEntry(BESIDKA_LIST_ARTIFACTS, 'read')],
    [BESIDKA_WRITE, besidkaEntry(BESIDKA_WRITE, 'write')],
    [BESIDKA_LIST_CHATS, besidkaEntry(BESIDKA_LIST_CHATS, 'read')],
  ]))

  return approval
}

function approvalFor(state: ApprovalState, toolNames: string[]) {
  const approval = createSendToolApproval({ state })

  approval.registerTools(PROVIDER_TOOLS, new Map(toolNames.map((toolName) => {
    const kind = toolName === SAVE_FILE ? 'write' : 'read'

    return [toolName, googleEntry(toolName, kind)]
  })))

  return approval
}

describe('googleToolWithholdsRunCode', () => {
  it('lets the picked-file list and read and the tools without content keep '
    + 'Run code', () => {
    expect(googleToolWithholdsRunCode(LIST_PICKED)).toBe(false)
    expect(googleToolWithholdsRunCode(READ_PICKED)).toBe(false)
    expect(googleToolWithholdsRunCode(SAVE_FILE)).toBe(false)
    expect(googleToolWithholdsRunCode('google__gmail_create_draft'))
      .toBe(false)
    expect(googleToolWithholdsRunCode('google__calendar_create_event'))
      .toBe(false)
  })

  it('withholds Run code after every own-client content read', () => {
    for (const toolName of [
      GMAIL_SEARCH,
      GMAIL_READ,
      CALENDAR_LIST,
      'google__calendar_free_busy',
      'google__drive_search',
      'google__drive_read_found_file',
      'google__drive_list_folder',
    ]) {
      expect(googleToolWithholdsRunCode(toolName)).toBe(true)
    }
  })

  it('counts an unlisted or mis-cased name, and a name that is not a '
    + 'string', () => {
    expect(googleToolWithholdsRunCode('google__docs_lookup')).toBe(true)
    expect(googleToolWithholdsRunCode('google__Drive_List_Picked'))
      .toBe(true)
    expect(googleToolWithholdsRunCode('google__Drive_Read_File'))
      .toBe(true)
    expect(googleToolWithholdsRunCode(undefined)).toBe(true)
  })
})

describe('chatHoldsGoogleToolContent', () => {
  it('is false for a chat that holds only an attached Google copy', () => {
    expect(chatHoldsGoogleToolContent([attachedCopyMessage()])).toBe(false)
    expect(chatHoldsGoogleToolContent([])).toBe(false)
    expect(chatHoldsGoogleToolContent()).toBe(false)
  })

  it('is true after a Gmail, Drive search or Calendar read returned content',
    () => {
      for (const toolName of [
        GMAIL_READ,
        'google__drive_read_found_file',
        CALENDAR_LIST,
      ]) {
        expect(chatHoldsGoogleToolContent([
          attachedCopyMessage(),
          { parts: [{ type: 'text', text: 'Done.' }, toolPart(toolName)] },
        ])).toBe(true)
      }
    })

  it('is false for a picked-file read, which reads the attached copy', () => {
    const messages = [{ parts: [toolPart(READ_PICKED)] }]

    expect(chatHoldsGoogleToolContent(messages)).toBe(false)
    expect(chatHoldsGoogleData({ messages })).toBe(true)
  })

  it('is false for a search that found nothing', () => {
    const emptySearch = toolPart(GMAIL_SEARCH, {
      output: { references: [], note: 'No matching email.' },
    })

    expect(chatHoldsGoogleToolContent([{ parts: [emptySearch] }]))
      .toBe(false)
  })

  it('is false for the picked-file list, which still flags the chat', () => {
    const messages = [{ parts: [toolPart(LIST_PICKED)] }]

    expect(chatHoldsGoogleToolContent(messages)).toBe(false)
    expect(chatHoldsGoogleData({ messages })).toBe(true)
  })

  it('is false for a Google call that failed or never ran', () => {
    const failed = toolPart(GMAIL_READ, {
      state: 'output-error',
      output: undefined,
      errorText: 'Gmail refused the id.',
    })
    const pending = toolPart(GMAIL_READ, {
      state: 'input-available',
      output: undefined,
    })

    expect(chatHoldsGoogleToolContent([{ parts: [failed, pending] }]))
      .toBe(false)
  })

  it('is false for a model-invented dynamic google__ call and for a write',
    () => {
      const invented = {
        type: 'dynamic-tool',
        toolName: GMAIL_READ,
        toolCallId: 'call-x',
        state: 'output-available',
        output: { text: 'invented' },
      }

      expect(chatHoldsGoogleToolContent([
        { parts: [invented, toolPart(SAVE_FILE)] },
      ])).toBe(false)
    })

  it('ignores parts that are not an array', () => {
    expect(chatHoldsGoogleToolContent([{ parts: null }])).toBe(false)
  })
})

describe('withholdCodeExecutionForGoogleToolContent', () => {
  it('keeps the gate as it is without Google tool content', () => {
    const gate = {
      tools: ['code_execution'],
      active: true,
      filesActive: true,
    }

    expect(withholdCodeExecutionForGoogleToolContent(gate, false)).toBe(gate)
    expect(withholdCodeExecutionForGoogleToolContent(gate, true)).toEqual({
      tools: [],
      active: false,
      filesActive: false,
    })
  })
})

describe('the send step guard for Run code (BES-519)', () => {
  it('keeps Run code with only attached Google copies, but still withholds '
    + 'web search and Brave', () => {
    const state = presetState({ holdsGoogleData: true })
    const approval = approvalFor(state, [])

    expect(state.taint.has('google')).toBe(true)
    expect(state.googleToolContent).toBe(false)
    expect(approval.listWithheldProviderTools(PROVIDER_TOOLS))
      .toEqual(['web_search', 'web_search_brave'])
  })

  it('withholds Run code from the first step when a Google tool already '
    + 'returned content in the chat', () => {
    const state = presetState({
      holdsGoogleData: true,
      holdsGoogleToolContent: true,
    })
    const approval = approvalFor(state, [])

    expect(approval.listWithheldProviderTools(PROVIDER_TOOLS))
      .toEqual(['code_execution', 'web_search', 'web_search_brave'])
  })

  it('withholds Run code in the steps after a Google read cleared to run in '
    + 'the same send', () => {
    const state = presetState({ holdsGoogleData: true })
    const approval = approvalFor(state, [CALENDAR_LIST])

    expect(approval.toolApproval({
      toolCall: { toolCallId: 'call-1', toolName: CALENDAR_LIST, input: {} },
    })).toBe('not-applicable')
    expect(state.googleToolContent).toBe(true)
    expect(approval.listWithheldProviderTools(PROVIDER_TOOLS))
      .toContain('code_execution')
  })

  it('keeps Run code after the picked-file read, which still taints the '
    + 'send', () => {
    const state = createApprovalState()
    const approval = approvalFor(state, [READ_PICKED])

    expect(approval.toolApproval({
      toolCall: { toolCallId: 'call-1', toolName: READ_PICKED, input: {} },
    })).toBe('not-applicable')
    expect(state.taint.has('google')).toBe(true)
    expect(state.googleToolContent).toBe(false)
    expect(approval.listWithheldProviderTools(PROVIDER_TOOLS))
      .toEqual(['web_search', 'web_search_brave'])
  })

  it('keeps Run code after a Besidka file or artifact read cleared to run '
    + 'under google taint: only the item the handler returned decides', () => {
    const state = presetState({ holdsGoogleData: true })
    const approval = besidkaApprovalFor(state)

    for (const toolName of [
      BESIDKA_READ,
      BESIDKA_READ_FILE,
      BESIDKA_GET_ARTIFACT,
      BESIDKA_LIST_ARTIFACTS,
    ]) {
      expect(approval.toolApproval({
        toolCall: { toolCallId: `call-${toolName}`, toolName, input: {} },
      })).toBe('not-applicable')
    }

    expect(state.googleToolContent).toBe(false)
    expect(approval.listWithheldProviderTools(PROVIDER_TOOLS))
      .not.toContain('code_execution')
  })

  it('keeps Run code after a Besidka read that leaves Google content out, '
    + 'under google taint', () => {
    const state = presetState({ holdsGoogleData: true })
    const approval = besidkaApprovalFor(state)

    expect(approval.toolApproval({
      toolCall: { toolCallId: 'call-1', toolName: BESIDKA_LIST_CHATS, input: {} },
    })).toBe('not-applicable')
    expect(state.googleToolContent).toBe(false)
    expect(approval.listWithheldProviderTools(PROVIDER_TOOLS))
      .not.toContain('code_execution')
  })

  it('keeps Run code after a Besidka read without google taint', () => {
    const state = createApprovalState()
    const approval = besidkaApprovalFor(state)

    expect(approval.toolApproval({
      toolCall: { toolCallId: 'call-1', toolName: BESIDKA_READ, input: {} },
    })).toBe('not-applicable')
    expect(state.googleToolContent).toBe(false)
    expect(approval.listWithheldProviderTools(PROVIDER_TOOLS))
      .not.toContain('code_execution')
  })

  it('keeps Run code after an approved Besidka write replays under google '
    + 'taint', () => {
    const state = presetState({ holdsGoogleData: true })
    const approval = besidkaApprovalFor(state)

    approval.markApprovedByUser({
      toolCallId: 'call-1',
      toolName: BESIDKA_WRITE,
      input: {},
    })

    expect(approval.toolApproval({
      toolCall: { toolCallId: 'call-1', toolName: BESIDKA_WRITE, input: {} },
    })).toBe('not-applicable')
    expect(state.googleToolContent).toBe(false)
    expect(approval.listWithheldProviderTools(PROVIDER_TOOLS))
      .not.toContain('code_execution')
  })

  it('keeps Run code after the picked-file list, which still taints the '
    + 'send', () => {
    const state = createApprovalState()
    const approval = approvalFor(state, [LIST_PICKED])

    expect(approval.toolApproval({
      toolCall: { toolCallId: 'call-1', toolName: LIST_PICKED, input: {} },
    })).toBe('not-applicable')
    expect(state.taint.has('google')).toBe(true)
    expect(state.googleToolContent).toBe(false)
    expect(approval.listWithheldProviderTools(PROVIDER_TOOLS))
      .toEqual(['web_search', 'web_search_brave'])
  })

  it('does not withhold Run code for a Google read that waits for approval',
    () => {
      const state = createApprovalState()
      const approval = createSendToolApproval({ state })

      approval.registerTools(PROVIDER_TOOLS, new Map([[
        GMAIL_READ,
        buildGoogleApprovalEntry({
          toolName: GMAIL_READ,
          kind: 'read',
          definitionHash: HASH,
          summary: 'Read a thread',
          toolApprovalsActive: true,
        }),
      ]]))

      expect(approval.toolApproval({
        toolCall: { toolCallId: 'call-1', toolName: GMAIL_READ, input: {} },
      })).toMatchObject({ type: 'user-approval' })
      expect(state.googleToolContent).toBe(false)
    })

  it('withholds Run code once an approved Google read replays on resume',
    () => {
      const state = presetState({ holdsGoogleData: true })
      const approval = approvalFor(state, [GMAIL_READ])

      approval.markApprovedByUser({
        toolCallId: 'call-approved',
        toolName: GMAIL_READ,
        input: { threadId: 't-1' },
      })

      expect(approval.toolApproval({
        toolCall: {
          toolCallId: 'call-approved',
          toolName: GMAIL_READ,
          input: { threadId: 't-1' },
        },
      })).toBe('not-applicable')
      expect(approval.listWithheldProviderTools(PROVIDER_TOOLS))
        .toContain('code_execution')
    })

  it('keeps Run code once an approved Drive save replays', () => {
    const state = presetState({ holdsGoogleData: true })
    const approval = approvalFor(state, [SAVE_FILE])

    approval.markApprovedByUser({
      toolCallId: 'call-save',
      toolName: SAVE_FILE,
      input: {},
    })
    approval.toolApproval({
      toolCall: { toolCallId: 'call-save', toolName: SAVE_FILE, input: {} },
    })

    expect(state.googleToolContent).toBe(false)
    expect(approval.listWithheldProviderTools(PROVIDER_TOOLS))
      .not.toContain('code_execution')
  })

  it('still denies a memory write with only attached Google copies', () => {
    const state = presetState({ holdsGoogleData: true })
    const approval = createSendToolApproval({ state })

    approval.registerTools(undefined, new Map([
      ['memory_write', buildMemoryApprovalEntry('memory_write', 'allow')],
    ]))

    expect(approval.toolApproval({
      toolCall: { toolCallId: 'call-m', toolName: 'memory_write', input: {} },
    })).toEqual({
      type: 'denied',
      reason: SEND_TOOL_DENIAL_TEXT['google-data'],
    })
  })

  it('still asks a connector call for the Google egress grant with only '
    + 'attached Google copies', () => {
    const state = presetState({ holdsGoogleData: true })
    const approval = createSendToolApproval({ state })

    approval.registerTools(undefined, new Map([[
      CONNECTOR_TOOL,
      buildConnectorApprovalEntry({
        exposedName: CONNECTOR_TOOL,
        connectorId: 'conn-linear',
        connectorTitle: 'Linear',
        connectorHost: 'mcp.linear.app',
        remoteToolName: 'search_issues',
        definitionHash: HASH,
        annotations: { readOnlyHint: true },
        isAlwaysDefault: true,
        grantHashes: { always: HASH, chat: HASH },
      }),
    ]]))

    expect(approval.toolApproval({
      toolCall: { toolCallId: 'call-c', toolName: CONNECTOR_TOOL, input: {} },
    })).toEqual({ type: 'user-approval', reason: 'google-egress' })
  })
})

describe('googleToolContent across a pause', () => {
  it('round-trips through the serialized state and a second pause', () => {
    const state = presetState({ holdsGoogleData: true })
    const approval = approvalFor(state, [CALENDAR_LIST])

    approval.toolApproval({
      toolCall: { toolCallId: 'call-1', toolName: CALENDAR_LIST, input: {} },
    })

    const first = deserializeApprovalState(serializeApprovalState(state))

    expect(first.ok && first.state.googleToolContent).toBe(true)

    const resumed = createSendToolApproval({
      state: (first as { ok: true, state: ApprovalState }).state,
    })
    const second = deserializeApprovalState(
      serializeApprovalState(resumed.state),
    )

    expect(second.ok && second.state.googleToolContent).toBe(true)
  })

  it('keeps an attached-only pause with Run code available', () => {
    const state = presetState({ holdsGoogleData: true })
    const serialized = serializeApprovalState(state)
    const restored = deserializeApprovalState(serialized)

    expect(serialized.googleToolContent).toBe(false)
    expect(restored.ok && restored.state.googleToolContent).toBe(false)
    expect(restored.ok && restored.state.taint.has('google')).toBe(true)
  })

  it('reads a record from before the field from its google taint, so it '
    + 'fails closed', () => {
    const counters = {
      rounds: 0,
      steps: 1,
      connectorCalls: 0,
      builtInCalls: 0,
    }
    const tainted = deserializeApprovalState({
      taint: ['google'],
      readSources: ['google'],
      toolReadSources: ['google'],
      counters,
    })
    const clean = deserializeApprovalState({
      taint: ['web'],
      readSources: [],
      toolReadSources: [],
      counters,
    })

    expect(tainted.ok && tainted.state.googleToolContent).toBe(true)
    expect(clean.ok && clean.state.googleToolContent).toBe(false)
  })

  it('refuses a stored flag that is not a boolean', () => {
    expect(deserializeApprovalState({
      taint: [],
      readSources: [],
      toolReadSources: [],
      googleToolContent: 'yes',
      counters: {
        rounds: 0,
        steps: 0,
        connectorCalls: 0,
        builtInCalls: 0,
      },
    })).toEqual({ ok: false })
  })
})

describe('createToolRoundApprovalState and Run code', () => {
  it('keeps Run code for a round whose reply only listed the picked files',
    () => {
      const state = createToolRoundApprovalState([toolPart(LIST_PICKED)])

      expect(state.taint.has('google')).toBe(true)
      expect(state.googleToolContent).toBe(false)
    })

  it('withholds Run code for a round whose reply read Gmail', () => {
    const state = createToolRoundApprovalState([toolPart(GMAIL_READ)])

    expect(state.googleToolContent).toBe(true)
  })
})
