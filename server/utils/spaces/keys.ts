import type { KeyScope } from '~~/server/utils/keys/resolver'
import { createError } from 'evlog'
import {
  ORGANIZATION_HAS_NO_KEYS_CODE,
} from '#shared/utils/organization-keys'
import { listAvailableKeys } from '~~/server/utils/keys/resolver'
import { createLimitReachedError } from '~~/server/utils/keys/usage-limit'

/** A search key or a key for checks alone cannot answer a message. */
const MODEL_KEY_KINDS: readonly string[] = ['model', 'gateway']

/**
 * Stops a send in an organization without any key for a model, before a chat
 * is made. The person keeps the draft and learns who can add a key, instead
 * of the advice to add one to their own profile. It also stops a member who
 * has reached their monthly limit on every key that they could use.
 */
export async function assertSpaceHasKeys(scope: KeyScope): Promise<void> {
  if (scope.space.type === 'personal') {
    return
  }

  const keys = await listAvailableKeys({ scope })

  const modelKeys = keys.filter(key => MODEL_KEY_KINDS.includes(key.kind))

  if (modelKeys.some(key => key.reachedLimit === undefined)) {
    return
  }

  if (modelKeys[0]?.reachedLimit !== undefined) {
    throw createLimitReachedError(modelKeys[0].reachedLimit)
  }

  throw createError({
    message: 'This organization has no API keys yet',
    status: 409,
    code: ORGANIZATION_HAS_NO_KEYS_CODE,
    why: 'A chat here needs a key of the organization for a model.',
    fix: 'Ask an owner or admin of the organization to add a key, or switch '
      + 'to your personal space.',
  })
}
