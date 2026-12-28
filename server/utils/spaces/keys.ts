import type { AvailableKey, KeyScope } from '~~/server/utils/keys/resolver'
import { createError } from 'evlog'
import {
  ORGANIZATION_HAS_NO_KEYS_CODE,
} from '#shared/utils/organization-keys'
import { ORGANIZATION_MODEL_OFF_CODE } from '#shared/utils/organization-features'
import {
  hasSiteKeyInSpace,
  listAvailableKeys,
  withHiddenProviders,
} from '~~/server/utils/keys/resolver'
import { createLimitReachedError } from '~~/server/utils/keys/usage-limit'

type DbClient = ReturnType<typeof useDb>

/** A search key or a key for checks alone cannot answer a message. */
const MODEL_KEY_KINDS: readonly string[] = ['model', 'gateway']

function isModelKey(key: AvailableKey): boolean {
  return MODEL_KEY_KINDS.includes(key.kind)
}

/**
 * Whether the organization has keys for a model and turned the provider of
 * each one off (BES-848). Then another key does not help, and an admin has to
 * turn a provider on. `available` are the keys that `scope` can use.
 */
export async function areModelKeysOff(input: {
  scope: KeyScope
  available: AvailableKey[]
  db?: DbClient
}): Promise<boolean> {
  const { available, db, scope } = input

  if (available.some(isModelKey)) {
    return false
  }

  const saved = await listAvailableKeys({
    db,
    scope: withHiddenProviders(scope),
  })

  return saved.some(isModelKey)
}

/**
 * Stops a send in an organization without any key for a model, before a chat
 * is made. The person keeps the draft and learns who can add a key, instead
 * of the advice to add one to their own profile. It also stops a member who
 * has reached their monthly limit on every key that they could use. A scope of
 * `withSiteKeys` also passes when the site pays for a model here.
 */
export async function assertSpaceHasKeys(scope: KeyScope): Promise<void> {
  if (scope.space.type === 'personal') {
    return
  }

  const keys = await listAvailableKeys({ scope })

  const modelKeys = keys.filter(isModelKey)

  if (modelKeys.some(key => key.reachedLimit === undefined)) {
    return
  }

  if (await hasSiteKeyInSpace({ scope })) {
    return
  }

  if (modelKeys[0]?.reachedLimit !== undefined) {
    throw createLimitReachedError(modelKeys[0].reachedLimit)
  }

  if (await areModelKeysOff({ scope, available: keys })) {
    throw createError({
      message: 'This organization has no models that you can use',
      status: 409,
      code: ORGANIZATION_MODEL_OFF_CODE,
      why: 'Every provider that has a key here is turned off.',
      fix: 'Ask an owner or admin of the organization to turn one on, or '
        + 'switch to your personal space.',
    })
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
