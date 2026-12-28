import type { Tools } from '#shared/types/chats.d'
import { createError } from 'evlog'
import {
  FREE_ACCESS_TOOL_OFF_CODE,
  OWN_KEY_TOOL_LABELS,
} from '#shared/utils/free-access'

/**
 * A model on a key of the site runs without the tools of its provider: each
 * has its own price, and Run code would keep files of a person in the account
 * of the site (BES-800). The resolver asks this for every key of the site, so
 * a caller cannot forget it.
 */
export function assertToolsOnSiteKey(tools: Readonly<Tools>): void {
  const label = tools
    .map(tool => OWN_KEY_TOOL_LABELS[tool])
    .find(Boolean)

  if (!label) {
    return
  }

  throw createError({
    message: 'This tool needs your own key',
    status: 400,
    code: FREE_ACCESS_TOOL_OFF_CODE,
    why: `This model runs on a key of this site, which does not pay for ${
      label}.`,
    fix: 'Turn the tool off, or use your own key for this provider.',
  })
}
