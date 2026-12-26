import { describe, expect, it, vi } from 'vitest'
import { CHAT_SEARCH_TOOL_NAMES } from '~~/server/utils/ai/chat-search-tools'
import { MEMORY_TOOL_NAMES } from '~~/server/utils/ai/memory-tools'
import { ARTIFACT_TOOL_NAMES } from '~~/server/utils/artifacts/message-parts'
import { createChatSearchBudget } from '~~/server/utils/memory/tools/chat-search-budget'
import {
  buildConnectorApprovalEntry,
  buildGoogleApprovalEntry,
  buildMemoryApprovalEntry,
  buildNativeApprovalEntry,
} from '~~/server/utils/tool-approval/send'
import type { SendToolEntry } from '~~/server/utils/tool-approval/send'
import { createApprovalState } from '~~/server/utils/tool-approval/state'
import {
  createUntrustedContentGuard,
  marksItsOwnRuns,
  presetUntrustedContent,
  untrustedTaintOfToolResult,
} from '~~/server/utils/tool-approval/untrusted-results'
import { resolveToolLoop, withFollowUpTurn } from '~~/server/utils/ai/tool-loop'
import { DOCUMENT_PERMISSION_TOOL_NAMES } from '#shared/utils/document-tool-permissions'
import { GOOGLE_TOOL_CATALOG } from '#shared/utils/google-tool-catalog'
import { PROJECT_KNOWLEDGE_TOOL_NAMES } from '~~/server/utils/ai/knowledge-tools'
import { SKILL_TOOL_NAMES } from '#shared/utils/skills/runtime'
import { TOOL_APPROVAL_MEMORY_WRITE_TOOL_NAMES } from '#shared/utils/tool-approval-policy'

vi.mock('~~/server/utils/custom-db-types', async () => {
  const { skillPublicIdMockFactory } = await import(
    '../../../../setup/helpers/skills-public-id-mock'
  )

  return await skillPublicIdMockFactory()
})

const HASH = 'a'.repeat(64)

const NATIVE_TOOL_NAMES = [
  ...CHAT_SEARCH_TOOL_NAMES,
  ...MEMORY_TOOL_NAMES,
  ...ARTIFACT_TOOL_NAMES,
  ...DOCUMENT_PERMISSION_TOOL_NAMES,
  ...PROJECT_KNOWLEDGE_TOOL_NAMES,
  ...SKILL_TOOL_NAMES,
  'web_search',
  'web_search_preview',
  'web_search_brave',
  'web_search_exa',
  'google_search',
  'url_context',
  'code_execution',
  'save_run_code_files',
  'run_skill_scripts',
  'request_run_code',
  'generate_image',
  'tool_index__load',
  'use_connector',
  'a_tool_added_later',
]

function entryOf(toolName: string): SendToolEntry {
  return (TOOL_APPROVAL_MEMORY_WRITE_TOOL_NAMES as readonly string[])
    .includes(toolName)
    ? buildMemoryApprovalEntry(toolName, 'ask')
    : buildNativeApprovalEntry(toolName)
}

function connectorEntry(toolName: string): SendToolEntry {
  return buildConnectorApprovalEntry({
    exposedName: toolName,
    connectorId: 'conn1',
    connectorTitle: 'Linear',
    connectorHost: 'mcp.linear.example.com',
    remoteToolName: 'search',
    definitionHash: HASH,
    annotations: { readOnlyHint: true },
  })
}

function googleEntry(toolName: string): SendToolEntry {
  const entry = GOOGLE_TOOL_CATALOG.find(tool => tool.name === toolName)

  return buildGoogleApprovalEntry({
    toolName,
    kind: entry!.kind,
    definitionHash: HASH,
    summary: 'Besidka wants to use Google',
    toolApprovalsActive: true,
  })
}

/**
 * The taint the tool loop records when a step finishes with a result of the
 * tool, which is what the memory write lock reads.
 */
async function stateAfterToolLoop(toolName: string) {
  const state = createApprovalState()
  const toolLoop = resolveToolLoop(
    { search_chats: withFollowUpTurn({}) } as never,
    { guard: createUntrustedContentGuard(state) },
  )

  await toolLoop!.options.prepareStep!({
    stepNumber: 1,
    steps: [{
      content: [{ type: 'tool-result', toolName, toolCallId: 'call-1' }],
    }],
    messages: [],
  } as never)

  return state
}

describe('one classifier for untrusted tool results', () => {
  const cases: [string, SendToolEntry][] = [
    ...[...new Set(NATIVE_TOOL_NAMES)].map((toolName) => {
      return [toolName, entryOf(toolName)] as [string, SendToolEntry]
    }),
    ...GOOGLE_TOOL_CATALOG.map(({ name }) => {
      return [name, googleEntry(name)] as [string, SendToolEntry]
    }),
    ['mcp__linear__search', connectorEntry('mcp__linear__search')],
  ]

  it.each(cases)('gives %s one class in the approval policy and in the '
    + 'memory write lock', async (toolName, entry) => {
    const state = await stateAfterToolLoop(toolName)

    expect([...state.taint]).toEqual(entry.taint ? [entry.taint] : [])
    expect(createChatSearchBudget(state).untrustedResultSeen)
      .toBe(entry.taint !== null)
  })

  it('counts an unknown tool as untrusted, but never as a web search', () => {
    expect(untrustedTaintOfToolResult('a_tool_added_later')).toBe('file')
  })

  it('leaves the runs of connectors, Besidka and Google to their own '
    + 'runtimes', () => {
    expect(marksItsOwnRuns('mcp__linear__search')).toBe(true)
    expect(marksItsOwnRuns('besidka__list_chats')).toBe(true)
    expect(marksItsOwnRuns(GOOGLE_TOOL_CATALOG[0]!.name)).toBe(true)
    expect(marksItsOwnRuns('search_chats')).toBe(false)
  })
})

describe('presetUntrustedContent', () => {
  const nothing = {
    requestedTools: [],
    holdsUntrustedKnowledge: false,
    holdsArtifactContext: false,
    holdsSkillText: false,
    holdsPastChatExcerpts: false,
  }

  it.each([
    ['a requested web search', { requestedTools: ['web_search'] }, 'web'],
    ['project knowledge', { holdsUntrustedKnowledge: true }, 'knowledge'],
    ['past chats', { holdsPastChatExcerpts: true }, 'knowledge'],
    ['an artifact', { holdsArtifactContext: true }, 'file'],
    ['skill text', { holdsSkillText: true }, 'skill'],
  ] as const)('records %s', (_name, content, kind) => {
    const state = createApprovalState()

    presetUntrustedContent(state, { ...nothing, ...content })

    expect([...state.taint]).toEqual([kind])
    expect(createChatSearchBudget(state).untrustedResultSeen).toBe(true)
  })

  it('records nothing for a plain message or image generation', () => {
    const state = createApprovalState()

    presetUntrustedContent(state, {
      ...nothing,
      requestedTools: ['image_generation'],
    })

    expect(state.taint.size).toBe(0)
  })
})
