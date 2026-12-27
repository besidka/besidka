import type { SpaceId } from '~~/server/utils/spaces/filters'
import { createError } from 'evlog'

/**
 * An organization has no keys of its own until BES-762, and the personal
 * keys never work in it. The send stops before a chat is made, so the person
 * keeps the draft and gets the real reason instead of the advice to add a
 * key in their own settings.
 */
export function assertSpaceHasKeys(spaceId: SpaceId): void {
  if (spaceId === null) {
    return
  }

  throw createError({
    message: 'This organization has no API keys yet',
    status: 409,
    code: 'organization-has-no-keys',
    why: 'Your own keys work only in your personal space.',
    fix: 'Switch to your personal space to chat.',
  })
}
