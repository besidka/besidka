import type { Tools } from '#shared/types/chats.d'
import type { OrganizationFeatureGroupKey } from '#shared/utils/organization-features'
import type { OffOfferTools } from '#shared/utils/site-offer-tools'
import type { SendFeatures } from '~~/server/utils/features/send-features'
import type { KeyScope } from '~~/server/utils/keys/resolver'
import { createError } from 'evlog'
import { isDataArtifactAttachmentPart } from '#shared/utils/artifacts'
import { FREE_ACCESS_TOOL_OFF_CODE } from '#shared/utils/free-access'
import { getOrganizationFeatureGroupKey } from '#shared/utils/organization-features'
import {
  OFFER_TOOL_KEYS,
  getOfferToolLabel,
} from '#shared/utils/site-offer-tools'
import { isDataSkillInvocationPart } from '#shared/utils/skills/runtime'

/**
 * What an offer turned off (BES-863), for a chat on a key of the site. The
 * rule: what a person asks for in the message is refused with the reason, and
 * what Besidka adds by itself is left out. See "Tools of an offer" in
 * `docs/site-keys-and-default-models.md`.
 */

type SpaceOfScope = Pick<KeyScope, 'space'>

/**
 * Tools that a provider runs and bills on top of the model, or that keep the
 * files of a person in the account of the key. Brave and Exa are not here:
 * they run on an own key of the person.
 */
const OFFER_KEY_BY_TOOL: Readonly<
  Partial<Record<Tools[number], OrganizationFeatureGroupKey>>
> = {
  web_search: 'web-search',
  image_generation: 'image-generation',
  code_execution: 'code-execution',
}

const EVERY_OFFER_TOOL: OffOfferTools = new Set(OFFER_TOOL_KEYS)

export function isProviderTool(tool: Tools[number]): boolean {
  return OFFER_KEY_BY_TOOL[tool] !== undefined
}

function isOffTool(
  tool: Tools[number],
  offOfferTools: OffOfferTools,
): boolean {
  const key = OFFER_KEY_BY_TOOL[tool]

  return key !== undefined && offOfferTools.has(key)
}

/** The same tools without those that this offer does not pay for. */
export function withoutOffOfferTools(
  tools: Readonly<Tools>,
  offOfferTools: OffOfferTools,
): Tools {
  return tools.filter(tool => !isOffTool(tool, offOfferTools))
}

/**
 * An organization may not let its members use own keys, so the advice there
 * names none.
 */
function createOfferToolOffError(
  { space }: SpaceOfScope,
  key: OrganizationFeatureGroupKey,
  { message, action }: { message?: string, action: string },
) {
  const isPersonal = space.type === 'personal'

  return createError({
    message: message ?? (isPersonal
      ? 'This tool needs your own key'
      : 'This tool does not work with a free model'),
    status: 400,
    code: FREE_ACCESS_TOOL_OFF_CODE,
    why: `This model runs on a key of this site, which does not pay for ${
      getOfferToolLabel(key)}.`,
    fix: isPersonal
      ? `${action}, or use your own key for this provider.`
      : `${action}, or choose another model.`,
  })
}

/**
 * The resolver asks this for every key of the site, so a caller cannot forget
 * it. Without the switches of the offer every tool is off.
 */
export function assertToolsOnSiteKey(
  scope: SpaceOfScope,
  tools: Readonly<Tools>,
  offOfferTools: OffOfferTools = EVERY_OFFER_TOOL,
): void {
  const offTool = tools.find(tool => isOffTool(tool, offOfferTools))

  if (offTool) {
    throw createOfferToolOffError(scope, OFFER_KEY_BY_TOOL[offTool]!, {
      action: 'Turn the tool off',
    })
  }
}

/** A skill and an artifact that the person added to this message. */
export function assertPartsOnSiteKey(
  scope: SpaceOfScope,
  parts: readonly unknown[],
  offOfferTools: OffOfferTools,
): void {
  if (offOfferTools.has('skills') && parts.some(isDataSkillInvocationPart)) {
    throw createOfferToolOffError(scope, 'skills', {
      action: 'Send the message without the skill',
    })
  }

  if (
    offOfferTools.has('artifacts')
    && parts.some(isDataArtifactAttachmentPart)
  ) {
    throw createOfferToolOffError(scope, 'artifacts', {
      action: 'Send the message without the artifact',
    })
  }
}

/** The data would go to the provider through the account of the site. */
export function assertGoogleDataOnSiteKey(
  scope: SpaceOfScope,
  offOfferTools: OffOfferTools,
): void {
  if (offOfferTools.has('google')) {
    throw createOfferToolOffError(scope, 'google', {
      message: 'A free model cannot be used in a chat with Google data',
      action: 'Start a new chat',
    })
  }
}

/** Every feature under a switch follows it. */
export function withoutOffOfferFeatures(
  features: SendFeatures,
  offOfferTools: OffOfferTools,
): SendFeatures {
  return {
    isFeatureActive: (flag) => {
      const key = getOrganizationFeatureGroupKey(flag)

      return !(key && offOfferTools.has(key)) && features.isFeatureActive(flag)
    },
  }
}
