import type { ToolPermissionMode } from '#shared/utils/tool-approval-policy'

/**
 * The tool a model calls to ask for Run code when the user has the feature
 * but left it off for this message (BES-527). Approving it turns Run code on
 * for the rest of the reply; nothing runs in a sandbox until then.
 */
export const RUN_CODE_REQUEST_TOOL_NAME = 'request_run_code'

export const RUN_CODE_REQUEST_TOOL_PART_TYPE
  = `tool-${RUN_CODE_REQUEST_TOOL_NAME}` as const

export const RUN_CODE_REQUEST_DEFAULT_MODE: ToolPermissionMode = 'ask'

export const RUN_CODE_REQUEST_REASON_MAX_LENGTH = 300

export const RUN_CODE_REQUEST_PERMISSION_WRITES_PER_MINUTE = 30

export const RUN_CODE_REQUEST_TITLE = 'Use Run code'

export const RUN_CODE_BLOCKED_HINT = 'Run code is blocked in Chat tool '
  + 'permissions'

/**
 * One mode setting covers all of Run code in chats (BES-639), with the same
 * Blocked, Needs approval and Always allow labels as every other tool
 * permission.
 */
export const RUN_CODE_REQUEST_MODE_DESCRIPTIONS: Record<
  ToolPermissionMode,
  string
> = {
  blocked: 'Blocked: Run code never runs in your chats, also when you turn '
    + 'it on in the + menu.',
  ask: 'Needs approval: the model asks before it turns on Run code for a '
    + 'message, and nothing runs or is billed until you allow it. When you '
    + 'turn it on in the + menu, it runs without asking.',
  allow: 'Always allow: the model turns on Run code by itself when a task '
    + 'needs it. Nothing is billed until then. Not available once Google '
    + 'Drive, Gmail or Calendar content is in the chat.',
}

export function isRunCodeRequestToolName(toolName: unknown): boolean {
  return toolName === RUN_CODE_REQUEST_TOOL_NAME
}
