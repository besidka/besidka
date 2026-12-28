import type { RequestEvent } from 'nuxt/server'
import type { SpaceId } from '~~/server/utils/spaces/filters'
import { createError } from 'evlog'
import { getRequestHeader } from 'nuxt/server'
import { ORGANIZATIONS_FLAG } from '#shared/utils/organizations'
import { SPACE_HEADER, SPACE_UNAVAILABLE_CODE } from '#shared/utils/spaces'
import { evaluateFeatureForEvent } from '~~/server/utils/features/context'
import { isInReachableSpace } from '~~/server/utils/spaces/filters'
import { isMemberOfSpace } from '~~/server/utils/spaces/membership'

const ORGANIZATION_ID_PATTERN = /^[1-9]\d{0,14}$/

function createSpaceUnavailableError() {
  return createError({
    message: 'This space is not available',
    status: 404,
    code: SPACE_UNAVAILABLE_CODE,
    why: 'You are not a member of this organization, or it is suspended.',
    fix: 'Reload the page to go back to your personal space.',
  })
}

/**
 * The space that a list or a new chat, project or file belongs to. The
 * client names it on every request, so a second tab in another space can
 * never put a chat into the wrong one, and the membership is checked every
 * time. A request that works on an existing chat never asks this: the chat
 * knows its space.
 */
export async function resolveRequestSpace(
  event: RequestEvent,
  userId: number,
): Promise<SpaceId> {
  const value = getRequestHeader(event, SPACE_HEADER)

  return value ? await resolveNamedSpace(event, userId, value) : null
}

/** The id of an organization from the client, once the person is a member. */
export async function resolveNamedSpace(
  event: RequestEvent,
  userId: number,
  value: string,
): Promise<number> {
  if (!ORGANIZATION_ID_PATTERN.test(value)) {
    throw createSpaceUnavailableError()
  }

  const organizationId = Number(value)
  const [feature, isMember] = await Promise.all([
    evaluateFeatureForEvent(event, ORGANIZATIONS_FLAG, null),
    isMemberOfSpace(useDb(), userId, organizationId),
  ])

  if (!feature.active || !isMember) {
    throw createSpaceUnavailableError()
  }

  return organizationId
}

/**
 * The space of a request that may already have a chat: an existing chat
 * decides it, and only a chat that is not saved yet asks the header.
 */
export async function resolveChatOrRequestSpace(
  event: RequestEvent,
  userId: number,
  chatSlug: string | null | undefined,
): Promise<SpaceId> {
  if (!chatSlug) {
    return await resolveRequestSpace(event, userId)
  }

  const chat = await useDb().query.chats.findFirst({
    where: { slug: chatSlug, userId, RAW: isInReachableSpace },
    columns: { organizationId: true },
  })

  if (!chat) {
    throw createError({ message: 'Chat not found.', status: 404 })
  }

  return chat.organizationId
}
