import type { Tools } from '#shared/types/chats.d'
import type { KeyScope } from '~~/server/utils/keys/resolver'
import { createError } from 'evlog'
import {
  FREE_ACCESS_TOOL_OFF_CODE,
  OWN_KEY_TOOL_LABELS,
} from '#shared/utils/free-access'

/** The same tools without those that a key of the site does not pay for. */
export function withoutOwnKeyTools(tools: Readonly<Tools>): Tools {
  return tools.filter(tool => !OWN_KEY_TOOL_LABELS[tool])
}

/**
 * A model on a key of the site runs without the tools of its provider: each
 * has its own price, and Run code would keep files of a person in the account
 * of the site (BES-800). The resolver asks this for every key of the site, so
 * a caller cannot forget it. An organization may not let its members use own
 * keys, so the advice there names none.
 */
export function assertToolsOnSiteKey(
  scope: Pick<KeyScope, 'space'>,
  tools: Readonly<Tools>,
): void {
  const label = tools
    .map(tool => OWN_KEY_TOOL_LABELS[tool])
    .find(Boolean)

  if (!label) {
    return
  }

  const isPersonal = scope.space.type === 'personal'

  throw createError({
    message: isPersonal
      ? 'This tool needs your own key'
      : 'This tool does not work with a free model',
    status: 400,
    code: FREE_ACCESS_TOOL_OFF_CODE,
    why: `This model runs on a key of this site, which does not pay for ${
      label}.`,
    fix: isPersonal
      ? 'Turn the tool off, or use your own key for this provider.'
      : 'Turn the tool off, or choose another model.',
  })
}
