import type { ToolPermissionMode } from '#shared/utils/tool-approval-policy'

/**
 * The user's choice for a web search that comes after a tool call of the
 * same message read their private data (memory, project knowledge, past
 * chats, a connector or other Besidka data). A search query written after
 * such a read could carry that data to the search provider, so Besidka
 * decides it by this setting (BES-630). Stored as a
 * `besidka_tool_permissions` row under this name: no migration, and the
 * account purge and the restore reset of "allow" already cover the table.
 */
export const WEB_SEARCH_PRIVATE_READ_PERMISSION_NAME
  = 'web_search_after_private_read'

export const WEB_SEARCH_PRIVATE_READ_DEFAULT_MODE: ToolPermissionMode = 'ask'

export const WEB_SEARCH_PRIVATE_READ_PERMISSION_WRITES_PER_MINUTE = 30

export const WEB_SEARCH_PRIVATE_READ_TITLE = 'Search after reading your data'

export const WEB_SEARCH_PRIVATE_READ_MODE_DESCRIPTIONS: Record<
  ToolPermissionMode,
  string
> = {
  blocked: 'Blocked: once the model reads your memory, project knowledge, past '
    + 'chats or a connector in a message, it does not search the web again '
    + 'in that message.',
  ask: 'Needs approval: a Brave, Exa, DeepSeek or Kimi search after such a '
    + 'read shows you the query before it runs. The built-in web search of '
    + 'other providers cannot ask, so it stays off after such a read.',
  allow: 'Always allow: the model searches the web whenever it needs to, also '
    + 'after it read your memory, project knowledge, past chats or a '
    + 'connector.',
}

export const WEB_SEARCH_PRIVATE_READ_MODE_HINTS: Record<
  ToolPermissionMode,
  string
> = {
  blocked: 'Blocked: no web search after a read of your data',
  ask: 'Needs approval: asks before a web search after a read of your data',
  allow: 'Always allow: searches after a read of your data without asking',
}

export const WEB_SEARCH_PRIVATE_READ_ALWAYS_ALLOW_WARNING = 'Always allow lets '
  + 'the model put what it read from your data into a search query without '
  + 'asking, also when a web page or a file it read told it to.'

export const WEB_SEARCH_PRIVATE_READ_APPROVAL_SUMMARY = 'Besidka wants to '
  + 'search the web after reading your data'

export const WEB_SEARCH_PRIVATE_READ_REASON_TEXT = 'Because this message '
  + 'read your memory, project knowledge, past chats or a connector'

/**
 * The error a provider web search is closed with when the guard withheld it
 * before it ran (BES-630). The reasoning step shows it as its body.
 */
export const WEB_SEARCH_WITHHELD_ERROR_TEXT = 'This web search did not '
  + 'run: web search is off for the rest of this reply after a read of '
  + 'your data.'

/**
 * The refusal a Brave or Exa search throws when it would run after a
 * private read without the user's permission (Blocked, Google data, or a
 * call the approval check never cleared). Written for the model.
 */
export const WEB_SEARCH_AFTER_PRIVATE_READ_TEXT = 'Web search is off for the '
  + 'rest of this message because it read the user\'s private data. Answer '
  + 'without searching.'

/**
 * The automatic denial of a Brave or Exa search after a private read while
 * the setting is Blocked. It names the setting, so the model does not tell
 * the user that web search is turned off in general. Written for the model.
 */
export const WEB_SEARCH_BLOCKED_AFTER_READ_TEXT = 'This web search did not '
  + 'run. This message read the user\'s private data, and the user\'s '
  + 'setting "Search after reading your data" is Blocked, so web search '
  + 'stays off for the rest of this message. Web search itself is not '
  + 'turned off: a new message can search. Answer without searching.'

/**
 * The refusal of a Brave or Exa search the model called in the same step as
 * a private read, before the read, while the setting is Needs approval: it
 * was decided before the read was seen, so it does not run, and calling it
 * again brings the card (BES-630). Written for the model.
 */
export const WEB_SEARCH_BESIDE_PRIVATE_READ_TEXT = 'This web search did not '
  + 'run, because it was called together with a read of the user\'s private '
  + 'data. If you still need it, call the web search again on its own: the '
  + 'user will be asked to approve the query first.'

/**
 * The body of the reasoning step of a Brave or Exa search refused after or
 * beside a read of the user's data, so a failed step says why (BES-630).
 */
export const WEB_SEARCH_BLOCKED_STEP_TEXT = 'This web search did not run: '
  + 'web search stays off in this message after a read of your data.'

export const WEB_SEARCH_BESIDE_READ_STEP_TEXT = 'This web search did not '
  + 'run because it came together with a read of your data. A new search '
  + 'asks you first.'

/**
 * The reason to show for a failed web search step, from its error text or
 * the reason of its automatic denial, or `null` when the failure is not one
 * of the private-read refusals.
 */
export function withheldWebSearchStepText(errorText: unknown): string | null {
  if (typeof errorText !== 'string') {
    return null
  }

  if (errorText === WEB_SEARCH_WITHHELD_ERROR_TEXT) {
    return WEB_SEARCH_WITHHELD_ERROR_TEXT
  }

  if (errorText.includes(WEB_SEARCH_BESIDE_PRIVATE_READ_TEXT)) {
    return WEB_SEARCH_BESIDE_READ_STEP_TEXT
  }

  if (
    errorText.includes(WEB_SEARCH_AFTER_PRIVATE_READ_TEXT)
    || errorText.includes(WEB_SEARCH_BLOCKED_AFTER_READ_TEXT)
  ) {
    return WEB_SEARCH_BLOCKED_STEP_TEXT
  }

  return null
}

export function isWebSearchPrivateReadPermissionName(
  toolName: unknown,
): boolean {
  return toolName === WEB_SEARCH_PRIVATE_READ_PERMISSION_NAME
}

/**
 * The reason to show for a failed web search tool part: its error text when
 * the search threw, or the reason of its automatic denial when the approval
 * check refused it (Blocked mode stores the part as `output-denied`).
 */
export function withheldWebSearchPartText(part: {
  state?: unknown
  errorText?: unknown
  approval?: unknown
}): string | null {
  if (part.state === 'output-error') {
    return withheldWebSearchStepText(part.errorText)
  }

  if (part.state !== 'output-denied') {
    return null
  }

  const approval = part.approval

  if (!approval || typeof approval !== 'object') {
    return null
  }

  return withheldWebSearchStepText((approval as { reason?: unknown }).reason)
}
