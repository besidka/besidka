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

export const RUN_CODE_REQUEST_TITLE = 'Turn on Run code'

export const RUN_CODE_REQUEST_MODE_DESCRIPTIONS: Record<
  ToolPermissionMode,
  string
> = {
  blocked: 'The model never asks. Turn on Run code yourself when you '
    + 'need it.',
  ask: 'The model asks before it turns on Run code for a message.',
  allow: 'The model turns on Run code by itself when a task needs it. '
    + 'The provider bills sandbox time on your key.',
}

export function isRunCodeRequestToolName(toolName: unknown): boolean {
  return toolName === RUN_CODE_REQUEST_TOOL_NAME
}
