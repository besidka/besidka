export const PROFILE_AVATAR_MEDIA_TYPES = [
  'image/png',
  'image/jpeg',
  'image/webp',
] as const

export type ProfileAvatarMediaType = typeof PROFILE_AVATAR_MEDIA_TYPES[number]

export const PROFILE_AVATAR_MAX_BYTES = 5 * 1024 * 1024

export const PROFILE_AVATAR_OUTPUT_SIZE = 512

export const PROFILE_AVATAR_CROP_HEADER = 'x-avatar-crop'

export const PROFILE_AVATAR_RATE_LIMITS = [
  { window: 60, max: 5 },
  { window: 3600, max: 20 },
] as const

export const PROFILE_AVATAR_ROUTE_PREFIX = '/api/v1/profiles/avatar/'

const PROFILE_AVATAR_EXTENSIONS: Record<ProfileAvatarMediaType, string> = {
  'image/png': 'png',
  'image/jpeg': 'jpg',
  'image/webp': 'webp',
}

const PROFILE_AVATAR_NAME_PATTERN
  = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}\.(?:png|jpg|webp)$/

export function isProfileAvatarMediaType(
  value: string,
): value is ProfileAvatarMediaType {
  return (PROFILE_AVATAR_MEDIA_TYPES as readonly string[]).includes(value)
}

export function getProfileAvatarExtension(
  mediaType: ProfileAvatarMediaType,
): string {
  return PROFILE_AVATAR_EXTENSIONS[mediaType]
}

export function isProfileAvatarName(value: string): boolean {
  return PROFILE_AVATAR_NAME_PATTERN.test(value)
}

export function buildProfileAvatarPath(name: string): string {
  return `${PROFILE_AVATAR_ROUTE_PREFIX}${name}`
}

/**
 * The object name of a photo the user uploaded, read from `users.image`.
 * Anything else (a Google or GitHub URL, an empty value) gives `null`.
 */
export function parseProfileAvatarPath(
  image: string | null | undefined,
): string | null {
  if (!image || !image.startsWith(PROFILE_AVATAR_ROUTE_PREFIX)) {
    return null
  }

  const name = image.slice(PROFILE_AVATAR_ROUTE_PREFIX.length)

  return isProfileAvatarName(name) ? name : null
}

export function getProfileAvatarStorageKey(
  userId: number,
  name: string,
): string {
  return `avatars/${userId}/${name}`
}

export function formatProfileAvatarMaxSize(): string {
  return `${PROFILE_AVATAR_MAX_BYTES / 1024 / 1024} MB`
}
