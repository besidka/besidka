import type { LoggerLike } from '~~/server/utils/files/logger'
import type { ProfileAvatarMediaType } from '#shared/utils/profile-avatar'
import { createError } from 'evlog'
import { and, eq, isNull } from 'drizzle-orm'
import {
  ORGANIZATION_LOGO_CHANGES_AN_HOUR,
  ORGANIZATION_LOGO_MAX_BYTES,
  ORGANIZATION_LOGO_MAX_SIDE,
} from '#shared/utils/organizations'
import { getProfileAvatarExtension } from '#shared/utils/profile-avatar'
import * as schema from '~~/server/db/schema'
import { createAuthRateLimitStorage } from '~~/server/utils/auth-rate-limit'
import {
  deleteLogoObjects,
  getOrganizationLogoKey,
} from '~~/server/utils/organizations/logo-objects'
import { readLogoSize } from '~~/server/utils/organizations/logo-size'
import { sniffProfileAvatarMediaType } from '~~/server/utils/profile-avatar/store'
import {
  stripProfileAvatarMetadata,
} from '~~/server/utils/profile-avatar/strip-metadata'

const LOGO_RATE_LIMIT_PREFIX = 'organization-logo-rate-limit'
const HOUR_IN_SECONDS = 60 * 60

export function createOrganizationLogoTooLargeError() {
  const limit = `${ORGANIZATION_LOGO_MAX_BYTES / 1024 / 1024} MB`

  return createError({
    message: `The logo is larger than ${limit}`,
    status: 413,
    why: `Organization logos are limited to ${limit}`,
    fix: 'Choose a smaller image',
  })
}

export async function enforceOrganizationLogoRateLimit(
  userId: number,
): Promise<void> {
  const { allowed } = await createAuthRateLimitStorage(
    useKV(),
    LOGO_RATE_LIMIT_PREFIX,
    { denyOnKvError: true },
  ).consume(String(userId), {
    window: HOUR_IN_SECONDS,
    max: ORGANIZATION_LOGO_CHANGES_AN_HOUR,
  })

  if (allowed) {
    return
  }

  throw createError({
    message: 'Too many logo changes. Try again later.',
    status: 429,
    why: 'Logo changes are limited to '
      + `${ORGANIZATION_LOGO_CHANGES_AN_HOUR} an hour`,
    fix: 'Wait a little, then try again',
  })
}

/**
 * Points the organization to its new logo, or to none. The write counts only
 * while the row still names the logo that was read before, so two changes at
 * the same moment never leave the row on a deleted object.
 */
async function replaceLogo(
  organization: { id: number, logo: string | null },
  logo: string | null,
): Promise<boolean> {
  const { organizations } = schema
  const rows = await useDb()
    .update(organizations)
    .set({ logo })
    .where(and(
      eq(organizations.id, organization.id),
      organization.logo === null
        ? isNull(organizations.logo)
        : eq(organizations.logo, organization.logo),
    ))
    .returning({ id: organizations.id })

  return rows.length > 0
}

function createLogoConflictError() {
  return createError({
    message: 'Somebody else just changed the logo',
    status: 409,
    fix: 'Reload the page and try again',
  })
}

/**
 * Stores a logo in the organization's own folder. It is not a file of the
 * person who uploads it, so it takes none of their storage and stays when
 * their account goes.
 */
export async function saveOrganizationLogo(
  organization: { id: number, logo: string | null },
  input: { fileData: Uint8Array, declaredType: ProfileAvatarMediaType },
  logger: LoggerLike,
): Promise<string> {
  const mediaType = sniffProfileAvatarMediaType(input.fileData)
  const fileData = mediaType === input.declaredType
    ? stripProfileAvatarMetadata(input.fileData, mediaType)
    : null

  if (!mediaType || !fileData) {
    throw createError({
      message: 'This file is not a PNG, JPEG or WebP image',
      status: 415,
      why: 'Logos can be PNG, JPEG or WebP',
      fix: 'Choose another image',
    })
  }

  const size = readLogoSize(fileData, mediaType)

  if (!size || Math.max(size.width, size.height) > ORGANIZATION_LOGO_MAX_SIDE) {
    throw createError({
      message: 'The logo has too many pixels',
      status: 413,
      why: `Logos can be up to ${ORGANIZATION_LOGO_MAX_SIDE} pixels wide and `
        + 'high',
      fix: 'Choose a smaller image',
    })
  }

  const name = `${crypto.randomUUID()}.${getProfileAvatarExtension(mediaType)}`
  const key = getOrganizationLogoKey(organization.id, name)

  await useFileStorage().put(key, fileData, {
    httpMetadata: { contentType: mediaType },
  })

  if (!await replaceLogo(organization, name)) {
    await deleteLogoObjects([key], logger)

    throw createLogoConflictError()
  }

  if (organization.logo) {
    await deleteLogoObjects(
      [getOrganizationLogoKey(organization.id, organization.logo)],
      logger,
    )
  }

  return name
}

export async function deleteOrganizationLogo(
  organization: { id: number, logo: string | null },
  logger: LoggerLike,
): Promise<void> {
  if (!organization.logo) {
    return
  }

  if (!await replaceLogo(organization, null)) {
    throw createLogoConflictError()
  }

  await deleteLogoObjects(
    [getOrganizationLogoKey(organization.id, organization.logo)],
    logger,
  )
}
