export const CHAT_TOOL_PERMISSIONS_PANEL_KEY = 'chat-tool-permissions'

export const CHAT_TOOL_PERMISSIONS_TITLE = 'Chat tool permissions'

export const CHAT_TOOL_PERMISSIONS_GROUP_IDS = [
  'memory',
  'run-code',
  'web-search',
  'documents',
] as const

export type ChatToolPermissionsGroupId
  = typeof CHAT_TOOL_PERMISSIONS_GROUP_IDS[number]

export const CHAT_TOOL_PERMISSIONS_INTRO = 'Choose what the model may do in '
  + 'your chats. A group setting changes every tool in the group; each tool '
  + 'keeps its own setting after that.'

export const CHAT_TOOL_PERMISSIONS_MEMORY_DESCRIPTION = 'Reading memory '
  + 'never asks. One setting covers your account memory and every project. '
  + 'Forgetting has no Always allow, because it cannot be undone.'

export const CHAT_TOOL_PERMISSIONS_RUN_CODE_DESCRIPTION = 'Whether Run code '
  + 'may run in your chats, and whether the model may turn it on for a '
  + 'message when a task needs it. Nothing runs or is billed until Run code '
  + 'is on.'

export const CHAT_TOOL_PERMISSIONS_WEB_SEARCH_DESCRIPTION = 'Whether the '
  + 'model may search the web after it read your memory, project knowledge, '
  + 'past chats or a connector in the same message. A search before such a '
  + 'read never asks.'

export const CHAT_TOOL_PERMISSIONS_DOCUMENTS_DESCRIPTION = 'Whether the '
  + 'model may read, create and edit documents and artifacts in your chats. '
  + 'An artifact you attach is always part of what the model sees, so '
  + 'reading has no setting for artifacts.'

export const CHAT_TOOL_PERMISSIONS_FIXED_RULES = 'Some rules always apply: '
  + 'nothing is saved to memory after Google Drive, Gmail or Calendar '
  + 'content, and the sensitive-topic check runs on every save.'
