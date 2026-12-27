import type {
  KeyOwner,
  KeyScope,
  UsableKeyProviderId,
} from '~~/server/utils/keys/resolver'
import { createError } from 'evlog'
import { ORGANIZATION_KEY_MISSING_CODE } from '#shared/utils/organization-keys'
import { listAvailableKeys } from '~~/server/utils/keys/resolver'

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

/** What to do about a key that does not work, in the space of the request. */
export function getKeyCheckAdvice(scope: KeyScope): string {
  return scope.space.type === 'organization'
    ? ASK_KEY_MANAGER_TO_CHECK
    : 'Check the key in Profile → API keys or try another model.'
}

/** An error about a key that the provider refused, limited or cannot bill. */
export function createKeyError(owner: KeyOwnerType, error: ErrorInput) {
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

/**
 * Who owns the key that this request used, for the words of an error only.
 * The personal space needs no read. Without an answer it is the
 * organization, whose words never send a member to a key they cannot see.
 */
export async function readKeyOwnerType(
  scope: KeyScope,
  provider: UsableKeyProviderId,
): Promise<KeyOwnerType> {
  const pinnedOwner = scope.ownerByProvider?.[provider]

  if (pinnedOwner) {
    return pinnedOwner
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
