import { describe, expect, it } from 'vitest'
import {
  buildProfileAvatarPath,
  getProfileAvatarStorageKey,
  isProfileAvatarMediaType,
  parseProfileAvatarPath,
} from '#shared/utils/profile-avatar'

const NAME = '0b7f2c1e-5d4a-4c3b-9a8e-1f2d3c4b5a69.webp'

describe('profile avatar paths', () => {
  it('round-trips an uploaded photo path', () => {
    const path = buildProfileAvatarPath(NAME)

    expect(path).toBe(`/api/v1/profiles/avatar/${NAME}`)
    expect(parseProfileAvatarPath(path)).toBe(NAME)
  })

  it('ignores OAuth avatars and malformed names', () => {
    expect(parseProfileAvatarPath(
      'https://avatars.githubusercontent.com/u/1',
    )).toBeNull()
    expect(parseProfileAvatarPath(null)).toBeNull()
    expect(parseProfileAvatarPath(
      '/api/v1/profiles/avatar/../../files/secret.webp',
    )).toBeNull()
    expect(parseProfileAvatarPath(
      `/api/v1/profiles/avatar/${NAME.replace('.webp', '.svg')}`,
    )).toBeNull()
  })

  it('keeps each user\'s photos under their own prefix', () => {
    expect(getProfileAvatarStorageKey(7, NAME)).toBe(`avatars/7/${NAME}`)
  })

  it('accepts only PNG, JPEG and WebP', () => {
    expect(isProfileAvatarMediaType('image/png')).toBe(true)
    expect(isProfileAvatarMediaType('image/webp')).toBe(true)
    expect(isProfileAvatarMediaType('image/gif')).toBe(false)
    expect(isProfileAvatarMediaType('image/svg+xml')).toBe(false)
  })
})
