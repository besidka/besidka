import type { ChatErrorPayload } from '#shared/types/chat-errors.d'
import type { ResearchKeyOwners } from '#shared/types/research.d'
import type {
  AvailableKey,
  KeyScope,
  UsableKeyProviderId,
} from '~~/server/utils/keys/resolver'
import type { KeyOwnerType } from '~~/server/utils/keys/owner-copy'
import type { ResearchJobRow } from '~~/server/utils/research/custom/job'
import { createError, EvlogError } from 'evlog'
import { ORGANIZATION_KEY_MISSING_CODE } from '#shared/utils/organization-keys'
import { providerMeta } from '#shared/utils/provider-meta'
import { normalizeChatError } from '~~/server/utils/chats/errors'
import {
  listKeyProviders,
  pinKeyScope,
  spaceKeyScope,
  withoutKeyLimit,
} from '~~/server/utils/keys/resolver'

/**
 * A run stays on the keys it started on (BES-793): it never moves from the
 * key of the organization to the member's own one, or the other way round.
 */

type DbClient = ReturnType<typeof useDb>

/** The part of a job that says which keys it may use. */
export type ResearchKeyJob = Pick<
  ResearchJobRow,
  'userId' | 'organizationId' | 'keyOwners'
>

export function toResearchKeyOwners(
  keys: readonly Pick<AvailableKey, 'provider' | 'ownerType'>[],
): ResearchKeyOwners {
  return Object.fromEntries(keys.map(({ ownerType, provider }) => {
    return [provider, ownerType]
  }))
}

/**
 * The keys of a job. One from before BES-793 follows the space only. A run
 * that has started goes on when the member reaches their monthly limit.
 */
export function researchKeyScope(job: ResearchKeyJob): KeyScope {
  return pinKeyScope(
    withoutKeyLimit(
      spaceKeyScope(job.userId, job.organizationId, 'research'),
    ),
    job.keyOwners,
  )
}

function findKeyMeta(provider: UsableKeyProviderId) {
  return Object.values(providerMeta).find((meta) => {
    return meta.keyProviderId === provider
  })
}

function describeGoneKey(job: ResearchKeyJob, provider: UsableKeyProviderId) {
  const label = findKeyMeta(provider)?.label ?? provider

  if (job.keyOwners?.[provider] === 'organization') {
    return {
      code: ORGANIZATION_KEY_MISSING_CODE,
      message: `The organization's ${label} key is gone.`,
      why: 'An owner or admin deleted it after the research started.',
      fix: 'Ask an owner or admin of the organization to add a key, then '
        + 'start the research again.',
    }
  }

  if (job.organizationId !== null) {
    return {
      code: 'provider-auth',
      message: `Your own ${label} key can no longer be used here.`,
      why: 'After the research started, the key was deleted or the '
        + 'organization stopped allowing members\' own keys.',
      fix: 'Start the research again to see which keys work now.',
    }
  }

  return {
    code: 'provider-auth',
    message: `Your ${label} key is gone.`,
    why: 'The key was deleted after the research started.',
    fix: 'Add the key at /profile/keys, then start the research again.',
  }
}

/** Says whose key is missing. For a job that knows its owners only. */
export function createResearchKeyGoneError(
  job: ResearchKeyJob,
  provider: UsableKeyProviderId,
) {
  return createError({
    status: 401,
    ...describeGoneKey(job, provider),
    internal: { goneKeyOwner: job.keyOwners?.[provider] },
  })
}

/**
 * The owner of the key that such an error is about, `null` for any other
 * error. The search can use a key of another owner than the model.
 */
export function readGoneKeyOwner(error: unknown): KeyOwnerType | null {
  const owner = EvlogError.isEvlogError(error)
    ? error.internal?.goneKeyOwner
    : null

  return owner === 'organization' || owner === 'user' ? owner : null
}

export function toResearchKeyGonePayload(
  job: ResearchKeyJob,
  provider: UsableKeyProviderId,
): ChatErrorPayload {
  return normalizeChatError({
    error: createResearchKeyGoneError(job, provider),
    providerId: findKeyMeta(provider)?.id as ChatErrorPayload['providerId'],
  })
}

/** The first of these keys that the job started on and that is gone. */
export async function findGoneResearchKey(
  db: DbClient,
  job: ResearchKeyJob,
  providers: UsableKeyProviderId[],
): Promise<UsableKeyProviderId | null> {
  if (!job.keyOwners) {
    return null
  }

  const saved = await listKeyProviders({
    db,
    scope: researchKeyScope(job),
    providers,
  })

  return providers.find(provider => !saved.has(provider)) ?? null
}
