import { isBesidkaChatToolName } from '#shared/utils/besidka-tool-permissions'
import {
  CODE_EXECUTION_TOOL_NAME,
  SAVE_RUN_CODE_FILES_TOOL_NAME,
} from '#shared/utils/code-execution'
import { CONNECTOR_TOOL_NAME_PREFIX } from '#shared/utils/connectors-policy'
import {
  DOCUMENT_READ_TOOL_NAME,
  VIEW_IMAGES_TOOL_NAME,
} from '#shared/utils/documents'
import {
  googleToolReturnsContent,
  isGoogleToolName,
} from '#shared/utils/google-tool-approvals'
import { isWebSearchTool } from '#shared/utils/message-metadata'
import { isRunCodeRequestToolName } from '#shared/utils/run-code-request'
import { isSkillToolName } from '#shared/utils/skills/runtime'
import { SKILL_SCRIPTS_GATE_TOOL_NAME } from '#shared/utils/skills/scripts'
import { TOOL_APPROVAL_BESIDKA_READ_SOURCE } from '#shared/utils/tool-approval-policy'
import type { ToolApprovalTaintKind } from '#shared/utils/tool-approval-policy'
import { isToolIndexLoadToolName } from '#shared/utils/tool-index'
import { isChatSearchToolName } from '~~/server/utils/ai/chat-search-tools'
import { isProjectKnowledgeToolName } from '~~/server/utils/ai/knowledge-tools'
import { isMemoryToolName } from '~~/server/utils/ai/memory-tools'
import { isArtifactToolName } from '~~/server/utils/artifacts/message-parts'
import { isDocumentToolName } from '~~/server/utils/documents/message-parts'
import { recordRead, recordTaint } from '~~/server/utils/tool-approval/state'
import type { ApprovalState } from '~~/server/utils/tool-approval/state'

const PROVIDER_READ_TOOL_NAMES: ReadonlySet<string> = new Set([
  'web_search_preview',
  'web_search',
  'google_search',
  'url_context',
])

const IMAGE_GENERATION_TOOL_NAME = 'generate_image'

const SANDBOX_TOOL_NAMES: ReadonlySet<string> = new Set([
  CODE_EXECUTION_TOOL_NAME,
  SAVE_RUN_CODE_FILES_TOOL_NAME,
  SKILL_SCRIPTS_GATE_TOOL_NAME,
])

/**
 * Marks that untrusted content of one kind reached the model in this send.
 * The tool loop and the runtimes of skills, connectors and Besidka tools call
 * it, so the memory write lock and the approval policy read one record.
 */
export interface UntrustedContentGuard {
  markUntrusted: (kind: ToolApprovalTaintKind) => void
}

export function createUntrustedContentGuard(
  state: ApprovalState,
): UntrustedContentGuard {
  return {
    markUntrusted: (kind) => {
      recordTaint(state, kind)
    },
  }
}

export function isConnectorToolName(toolName: string): boolean {
  return toolName.startsWith(CONNECTOR_TOOL_NAME_PREFIX)
}

export function isWebReadToolName(toolName: string): boolean {
  return isWebSearchTool(toolName) || PROVIDER_READ_TOOL_NAMES.has(toolName)
}

/**
 * Whether a tool runs in a runtime that marks its own call as untrusted when
 * the call really starts, so an error before that point (an input that does
 * not match the schema) brought nothing in and must not count.
 */
export function marksItsOwnRuns(toolName: string): boolean {
  return isConnectorToolName(toolName)
    || isBesidkaChatToolName(toolName)
    || isGoogleToolName(toolName)
}

/**
 * The one classifier of tool results: the kind of untrusted content a result
 * of this tool puts in front of the model, or null when Besidka wrote the
 * whole result itself (BES-556). The approval entries take their `taint` from
 * it and the tool loop marks finished results with it, so the memory write
 * lock and the approval policy can never disagree about a tool.
 *
 * Null: the memory tools (the user's own saved entries), the artifact and
 * document writes (what the model just wrote), Google tools that return no
 * content, the Run code request, the tool index loaders (opening a connector
 * is marked where it opens) and image generation. The Run code sandbox and
 * its files, and any tool this list does not know, count as `file`: an
 * unclassified tool locks memory until it is classified here.
 */
export function untrustedTaintOfToolResult(
  toolName: string,
): ToolApprovalTaintKind | null {
  if (isConnectorToolName(toolName)) {
    return 'connector'
  }

  if (isBesidkaChatToolName(toolName)) {
    return 'besidka'
  }

  if (isGoogleToolName(toolName)) {
    return googleToolReturnsContent(toolName) ? 'google' : null
  }

  if (isWebReadToolName(toolName)) {
    return 'web'
  }

  if (
    isChatSearchToolName(toolName)
    || isProjectKnowledgeToolName(toolName)
    || toolName === DOCUMENT_READ_TOOL_NAME
    || toolName === VIEW_IMAGES_TOOL_NAME
  ) {
    return 'knowledge'
  }

  if (isSkillToolName(toolName)) {
    return 'skill'
  }

  if (SANDBOX_TOOL_NAMES.has(toolName)) {
    return 'file'
  }

  if (
    isMemoryToolName(toolName)
    || isArtifactToolName(toolName)
    || isDocumentToolName(toolName)
    || isRunCodeRequestToolName(toolName)
    || isToolIndexLoadToolName(toolName)
    || toolName === IMAGE_GENERATION_TOOL_NAME
  ) {
    return null
  }

  return 'file'
}

export interface PresetUntrustedContent {
  requestedTools: readonly unknown[]
  holdsUntrustedKnowledge: boolean
  holdsArtifactContext: boolean
  holdsSkillText: boolean
  holdsPastChatExcerpts: boolean
}

/**
 * Records, before the first model step, the untrusted content every send
 * brings itself, with tool approvals on or off: any requested web search
 * (keyed off the requested tools, never off which tool definitions got
 * registered, because native provider and gateway search can run inside the
 * same step as a write or return no tool part at all), project knowledge or
 * past-chat excerpts already in the prompt, artifact content and skill text.
 * It locks `memory_write` and `memory_forget`; the read tools stay available.
 */
export function presetUntrustedContent(
  state: ApprovalState,
  send: PresetUntrustedContent,
): void {
  if (send.requestedTools.some(isWebSearchTool)) {
    recordTaint(state, 'web')
  }

  if (send.holdsUntrustedKnowledge || send.holdsPastChatExcerpts) {
    recordTaint(state, 'knowledge')
    recordRead(state, TOOL_APPROVAL_BESIDKA_READ_SOURCE)
  }

  if (send.holdsArtifactContext) {
    recordTaint(state, 'file')
  }

  if (send.holdsSkillText) {
    recordTaint(state, 'skill')
  }
}
