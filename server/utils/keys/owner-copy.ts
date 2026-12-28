import type {
  KeyOwner,
  KeyScope,
  UsableKeyProviderId,
} from '~~/server/utils/keys/resolver'
import { createError } from 'evlog'
import { ORGANIZATION_KEY_MISSING_CODE } from '#shared/utils/organization-keys'
import {
  findKeyOwnerType,
  listAvailableKeys,
} from '~~/server/utils/keys/resolver'

/**
 * The words of an error about a key (BES-762). A member of an organization
 * can neither see nor change its keys, so "your key" and a link to their own
 * keys would send them to the wrong place.
 */

export type KeyOwnerType = KeyOwner['type']

export interface KeyErrorCopy {
  message: string
  why?: string
  fix?: string
}

type ErrorInput = Exclude<Parameters<typeof createError>[0], string>

export const ASK_KEY_MANAGER_TO_CHECK = 'Ask an owner or admin of the '
  + 'organization to check this key and its billing, or choose another model.'
const ASK_KEY_MANAGER_TO_ADD = 'Ask an owner or admin of the organization to '
  + 'add it, or choose another model.'

/** Answers a provider can put a masked key into, such as "sk-ab***yz". */
const KEY_FRAGMENT_PATTERN
  = /\S*\*{3,}\S*|\b(?:sk|xai|gsk|pk|rk|csk)-[\w*-]{4,}|\bAIza[\w-]{8,}/g

export function removeKeyFragments(text: string): string {
  return text.replace(KEY_FRAGMENT_PATTERN, '[hidden]')
}

function nameOrganization(text: string): string {
  return removeKeyFragments(text)
    .replace(/\bYour (?:own )?/g, 'The organization\'s ')
    .replace(/\byour (?:own )?/g, 'the organization\'s ')
}

/** The same problem, told to somebody who cannot change the key. */
export function toOrganizationKeyCopy(copy: KeyErrorCopy): KeyErrorCopy {
  return {
    message: nameOrganization(copy.message),
    ...(copy.why ? { why: nameOrganization(copy.why) } : {}),
    fix: ASK_KEY_MANAGER_TO_CHECK,
  }
}

/**
 * The account of the provider belongs to the site, so nobody learns why it was
 * refused, only what they can do (BES-800).
 */
export const SITE_KEY_ERROR_COPY = {
  message: 'Free access to this model does not work right now',
  why: 'This model runs on a key of this site, and the provider did not '
    + 'accept the request.',
  fix: 'Try again later, choose another model, or use your own key for this '
    + 'provider.',
} as const satisfies KeyErrorCopy

/**
 * Names that a provider puts into an error about an account, such as
 * "organization org-AbC123", "projects/my-app" or an account id.
 */
const ACCOUNT_DETAIL_PATTERN
  = /\b(?:org|proj|acct|team|user|wrkspc)[-_]\w{4,}|\bprojects?(?:\/|[ _]number[: ]+|\s+(?=\d{6}))[\w-]+|\b[0-9a-f]{32}\b|[\w.+-]+@[\w-]+\.[\w.-]+/gi

export function removeAccountDetails(text: string): string {
  return removeKeyFragments(text).replace(ACCOUNT_DETAIL_PATTERN, '[hidden]')
}

/** What to do about a key that does not work, in the space of the request. */
export function getKeyCheckAdvice(scope: KeyScope): string {
  return scope.space.type === 'organization'
    ? ASK_KEY_MANAGER_TO_CHECK
    : 'Check the key in Profile → API keys or try another model.'
}

/** An error about a key that the provider refused, limited or cannot bill. */
export function createKeyError(owner: KeyOwnerType, error: ErrorInput) {
  if (owner === 'site') {
    return createError({ ...error, ...SITE_KEY_ERROR_COPY, link: undefined })
  }

  return createError(owner === 'organization'
    ? { ...error, ...toOrganizationKeyCopy(error), link: undefined }
    : error)
}

/**
 * An error about a key that is not saved. `error` is what a person reads in
 * their own space, `needed` the provider or the feature that lacks a key.
 */
export function createMissingKeyError(
  scope: KeyScope,
  needed: string | { feature: string },
  error: ErrorInput,
) {
  if (scope.space.type !== 'organization') {
    return createError(error)
  }

  return createError({
    code: ORGANIZATION_KEY_MISSING_CODE,
    ...error,
    message: `${typeof needed === 'string' ? needed : needed.feature} does `
      + 'not work in this organization',
    why: typeof needed === 'string'
      ? `The organization has no ${needed} key.`
      : 'The organization has no key for it.',
    fix: ASK_KEY_MANAGER_TO_ADD,
    link: undefined,
  })
}

/** Such an error never came from a provider, so its words must stay. */
export function isOrganizationKeyMissing(
  error: unknown,
): error is KeyErrorCopy & { status: number } {
  return error instanceof Error
    && 'code' in error
    && error.code === ORGANIZATION_KEY_MISSING_CODE
}

async function readKeyOwnerTypeWithSite(
  scope: KeyScope,
  provider: UsableKeyProviderId,
  modelId: string | undefined,
): Promise<KeyOwnerType> {
  const fallback = scope.space.type === 'personal' ? 'user' : 'organization'

  try {
    return await findKeyOwnerType({ scope, provider, modelId }) ?? fallback
  } catch {
    return fallback
  }
}

/**
 * Who owns the key that this request used, for the words of an error only.
 * The personal space needs no read, unless the site may pay: then `modelId`
 * decides. Without an answer it is the organization, whose words never send a
 * member to a key they cannot see.
 */
export async function readKeyOwnerType(
  scope: KeyScope,
  provider: UsableKeyProviderId,
  modelId?: string,
): Promise<KeyOwnerType> {
  const pinnedOwner = scope.ownerByProvider?.[provider]

  if (pinnedOwner) {
    return pinnedOwner
  }

  if (scope.siteService) {
    return await readKeyOwnerTypeWithSite(scope, provider, modelId)
  }

  if (scope.space.type === 'personal') {
    return 'user'
  }

  try {
    const [key] = await listAvailableKeys({ scope, providers: [provider] })

    return key?.ownerType ?? 'organization'
  } catch {
    return 'organization'
  }
}
