import type { RequestEvent } from 'nuxt/server'
import type {
  FeatureEventResolution,
  FeatureRequestContext,
} from '~~/server/utils/features/context'
import type { OrganizationFeatureGroupKey } from '#shared/utils/organization-features'
import { createError } from 'evlog'
import {
  evaluateFeatureForEvent,
  useFeatureContext,
} from '~~/server/utils/features/context'
import type { SpaceId } from '~~/server/utils/spaces/filters'
import { getOrganizationFeatureGroupKey } from '#shared/utils/organization-features'
import {
  assertFeatureGroupAllowed,
  useOrganizationPolicy,
} from '~~/server/utils/organizations/policy'

export const FEATURE_UNAVAILABLE_WHY = 'feature_unavailable'

type FeatureEvent = Pick<RequestEvent, 'context'>

export function createFeatureUnavailableError() {
  return createError({
    message: 'Not found',
    status: 404,
    why: FEATURE_UNAVAILABLE_WHY,
  })
}

/**
 * Throws a 404 unless the caller has `flag`. The caller must also have its
 * Labs toggle on (opted in for a feature that spends their keys, not opted
 * out for any other), unless `active: false` is passed, as the toggle route
 * itself does. A 404 keeps unreleased features invisible; the client-side
 * `useFeature` check only hides UI.
 *
 * `spaceId` is the space of the work, null for the personal one (see
 * `evaluateFeatureForEvent`). A member whose organization turned the feature
 * off gets a 403 that says so.
 */
export async function requireFeature(
  event: FeatureEvent,
  flag: string,
  spaceId: SpaceId,
  options: { active?: boolean } = {},
): Promise<FeatureEventResolution> {
  const resolution = await evaluateFeatureForEvent(event, flag, spaceId)

  if (!resolution.value) {
    throw createFeatureUnavailableError()
  }

  if (options.active === false) {
    return resolution
  }

  const groupKey = getOrganizationFeatureGroupKey(flag)

  if (groupKey) {
    assertFeatureGroupAllowed(resolution.policy, groupKey)
  }

  if (!resolution.active) {
    throw createFeatureUnavailableError()
  }

  return resolution
}

/** For the part of a group that has no flag, such as project memory. */
export async function requireFeatureGroup(
  event: FeatureEvent,
  groupKey: OrganizationFeatureGroupKey,
  spaceId: SpaceId,
): Promise<void> {
  assertFeatureGroupAllowed(
    await useOrganizationPolicy(event, spaceId),
    groupKey,
  )
}

export async function requireAdmin(
  event: FeatureEvent,
): Promise<FeatureRequestContext> {
  const context = await useFeatureContext(event)

  if (context.userId === null) {
    useUnauthorizedError()
  }

  if (!context.isAdmin) {
    throw createFeatureUnavailableError()
  }

  return context
}
