import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'

const mocks = vi.hoisted(() => {
  return {
    persistFile: vi.fn(),
    getEffectiveUserFilePolicy: vi.fn(),
    getUserStorageUsageBytes: vi.fn(),
    reserveImageTransformSlots: vi.fn(),
    releaseImageTransformSlots: vi.fn(),
    invalidateStorageCache: vi.fn(),
    enforceRateLimit: vi.fn(),
    resolveOwnedImageFiles: vi.fn(),
    requireLegalConsent: vi.fn(),
    logger: { set: vi.fn() },
  }
})

vi.mock('~~/server/api/v1/storage/index.get', () => {
  return { invalidateStorageCache: mocks.invalidateStorageCache }
})

vi.mock('~~/server/utils/files/persist-file', () => {
  return { persistFile: mocks.persistFile }
})

vi.mock('~~/server/utils/files/file-governance', () => {
  return {
    getEffectiveUserFilePolicy: mocks.getEffectiveUserFilePolicy,
    getUserStorageUsageBytes: mocks.getUserStorageUsageBytes,
    reserveImageTransformSlots: mocks.reserveImageTransformSlots,
    releaseImageTransformSlots: mocks.releaseImageTransformSlots,
  }
})

vi.mock('~~/server/utils/profile-avatar/rate-limit', () => {
  return { enforceProfileAvatarRateLimit: mocks.enforceRateLimit }
})

vi.mock('~~/server/utils/legal/consent', () => {
  return { requireLegalConsent: mocks.requireLegalConsent }
})

vi.mock('~~/server/utils/documents/images', () => {
  return { resolveOwnedImageFiles: mocks.resolveOwnedImageFiles }
})

const PNG = new Uint8Array([
  0x89, 0x50, 0x4E, 0x47, 0x0D, 0x0A, 0x1A, 0x0A,
  0, 0, 0, 0, 0x49, 0x45, 0x4E, 0x44, 0xAE, 0x42, 0x60, 0x82,
])
const JPEG = new Uint8Array([0xFF, 0xD8, 0xFF, 0xE0, 0, 0])
const WEBP = new TextEncoder().encode('RIFF\0\0\0\0WEBPVP8 ')

function toBase64(bytes: Uint8Array) {
  return btoa(String.fromCharCode(...bytes))
}

describe('sniffProfileAvatarMediaType', () => {
  it('reads PNG, JPEG and WebP signatures and refuses the rest', async () => {
    const { sniffProfileAvatarMediaType } = await import(
      '~~/server/utils/profile-avatar/store'
    )

    expect(sniffProfileAvatarMediaType(PNG)).toBe('image/png')
    expect(sniffProfileAvatarMediaType(JPEG)).toBe('image/jpeg')
    expect(sniffProfileAvatarMediaType(WEBP)).toBe('image/webp')
    expect(sniffProfileAvatarMediaType(new TextEncoder().encode('GIF89a')))
      .toBeNull()
    expect(sniffProfileAvatarMediaType(new TextEncoder().encode('<svg>')))
      .toBeNull()
    expect(sniffProfileAvatarMediaType(new Uint8Array())).toBeNull()
  })
})

describe('storeProfileAvatarBytes checks', () => {
  beforeEach(() => {
    vi.resetModules()
    Object.values(mocks).forEach((mock) => {
      if (typeof mock === 'function') {
        mock.mockReset()
      }
    })
    mocks.getEffectiveUserFilePolicy.mockResolvedValue({
      tier: 'free',
      maxStorageBytes: 1_000_000,
      maxFilesPerMessage: 10,
      fileRetentionDays: 30,
    })
    mocks.getUserStorageUsageBytes.mockResolvedValue(0)
  })

  afterEach(() => {
    vi.unstubAllGlobals()
  })

  it('refuses an empty file', async () => {
    const { storeProfileAvatarBytes } = await import(
      '~~/server/utils/profile-avatar/store'
    )

    await expect(storeProfileAvatarBytes({
      userId: 1,
      fileName: 'a.png',
      fileData: new Uint8Array(),
      logger: mocks.logger,
    })).rejects.toMatchObject({ status: 400 })
    expect(mocks.persistFile).not.toHaveBeenCalled()
  })

  it('refuses a file over 5 MB with a friendly message', async () => {
    const { storeProfileAvatarBytes } = await import(
      '~~/server/utils/profile-avatar/store'
    )
    const bytes = new Uint8Array(5 * 1024 * 1024 + 1)

    bytes.set(PNG)

    await expect(storeProfileAvatarBytes({
      userId: 1,
      fileName: 'a.png',
      fileData: bytes,
      logger: mocks.logger,
    })).rejects.toMatchObject({ status: 413 })
    expect(mocks.persistFile).not.toHaveBeenCalled()
  })

  it('refuses bytes that are not PNG, JPEG or WebP', async () => {
    const { storeProfileAvatarBytes } = await import(
      '~~/server/utils/profile-avatar/store'
    )

    await expect(storeProfileAvatarBytes({
      userId: 1,
      fileName: 'a.svg',
      fileData: new TextEncoder().encode('<svg onload="x()"/>'),
      logger: mocks.logger,
    })).rejects.toMatchObject({ status: 415 })
    expect(mocks.persistFile).not.toHaveBeenCalled()
  })

  it('refuses bytes that do not match the declared type', async () => {
    const { storeProfileAvatarBytes } = await import(
      '~~/server/utils/profile-avatar/store'
    )

    await expect(storeProfileAvatarBytes({
      userId: 1,
      fileName: 'a.png',
      fileData: JPEG,
      declaredType: 'image/png',
      logger: mocks.logger,
    })).rejects.toMatchObject({ status: 415 })
  })

  it('refuses an image whose structure is broken', async () => {
    const { storeProfileAvatarBytes } = await import(
      '~~/server/utils/profile-avatar/store'
    )

    await expect(storeProfileAvatarBytes({
      userId: 1,
      fileName: 'a.jpg',
      fileData: new Uint8Array([0xFF, 0xD8, 0xFF, 0xE1, 0x40, 0x00]),
      logger: mocks.logger,
    })).rejects.toMatchObject({
      status: 415,
      message: 'This image could not be read',
    })
    expect(mocks.persistFile).not.toHaveBeenCalled()
  })

  it('refuses a photo that does not fit the storage left', async () => {
    mocks.getUserStorageUsageBytes.mockResolvedValue(999_999)

    const { storeProfileAvatarBytes } = await import(
      '~~/server/utils/profile-avatar/store'
    )

    await expect(storeProfileAvatarBytes({
      userId: 1,
      fileName: 'a.png',
      fileData: PNG,
      logger: mocks.logger,
    })).rejects.toMatchObject({ status: 413, message: 'Storage is full' })
    expect(mocks.persistFile).not.toHaveBeenCalled()
  })
})

describe('setProfilePhotoFromTool input', () => {
  beforeEach(() => {
    vi.resetModules()
    mocks.enforceRateLimit.mockReset()
    mocks.resolveOwnedImageFiles.mockReset()
    mocks.persistFile.mockReset()
    mocks.requireLegalConsent.mockReset()
  })

  it('needs the legal consent before the rate limit, like the PUT route', async () => {
    mocks.requireLegalConsent.mockRejectedValue(
      Object.assign(new Error('Consent required'), { status: 403 }),
    )

    const { setProfilePhotoFromTool } = await import(
      '~~/server/utils/profile-avatar/tool-input'
    )
    const db = { marker: true } as never

    await expect(setProfilePhotoFromTool({
      db,
      userId: 3,
      fileId: 'f1',
      logger: mocks.logger,
    })).rejects.toMatchObject({ status: 403 })
    expect(mocks.requireLegalConsent).toHaveBeenCalledWith(3, db)
    expect(mocks.enforceRateLimit).not.toHaveBeenCalled()
    expect(mocks.resolveOwnedImageFiles).not.toHaveBeenCalled()
  })

  it('needs exactly one of fileId or imageBase64', async () => {
    const { setProfilePhotoFromTool } = await import(
      '~~/server/utils/profile-avatar/tool-input'
    )
    const base = { db: {} as never, userId: 1, logger: mocks.logger }

    await expect(setProfilePhotoFromTool(base))
      .rejects.toMatchObject({ status: 400 })
    await expect(setProfilePhotoFromTool({
      ...base,
      fileId: 'f1',
      imageBase64: toBase64(PNG),
    })).rejects.toMatchObject({ status: 400 })
    expect(mocks.enforceRateLimit).not.toHaveBeenCalled()
  })

  it('applies the rate limit before reading anything', async () => {
    mocks.enforceRateLimit.mockRejectedValue(
      Object.assign(new Error('Too many photo changes'), { status: 429 }),
    )

    const { setProfilePhotoFromTool } = await import(
      '~~/server/utils/profile-avatar/tool-input'
    )

    await expect(setProfilePhotoFromTool({
      db: {} as never,
      userId: 1,
      fileId: 'f1',
      logger: mocks.logger,
    })).rejects.toMatchObject({ status: 429 })
    expect(mocks.resolveOwnedImageFiles).not.toHaveBeenCalled()
  })

  it('refuses invalid base64', async () => {
    const { setProfilePhotoFromTool } = await import(
      '~~/server/utils/profile-avatar/tool-input'
    )

    await expect(setProfilePhotoFromTool({
      db: {} as never,
      userId: 1,
      imageBase64: 'not base64!',
      logger: mocks.logger,
    })).rejects.toMatchObject({ status: 400 })
  })

  it('reads only the user own files, never Google content', async () => {
    mocks.resolveOwnedImageFiles.mockResolvedValue({ files: [] })

    const { setProfilePhotoFromTool } = await import(
      '~~/server/utils/profile-avatar/tool-input'
    )

    await expect(setProfilePhotoFromTool({
      db: {} as never,
      userId: 7,
      fileId: 'f1',
      logger: mocks.logger,
    })).rejects.toMatchObject({ status: 404 })
    expect(mocks.resolveOwnedImageFiles).toHaveBeenCalledWith(
      {},
      7,
      ['f1'],
      { ownFilesOnly: true },
    )
  })
})

describe('saveProfileAvatar', () => {
  afterEach(() => {
    vi.unstubAllGlobals()
  })

  it('keeps the photo that users.image points to after overlapping uploads', async () => {
    const { buildProfileAvatarPath, getProfileAvatarStorageKey } = await import(
      '#shared/utils/profile-avatar'
    )
    const winner = '00000000-0000-4000-8000-000000000002.png'
    const rows = [
      {
        id: 'new',
        storageKey: getProfileAvatarStorageKey(
          1,
          '00000000-0000-4000-8000-000000000001.png',
        ),
      },
      { id: 'winner', storageKey: getProfileAvatarStorageKey(1, winner) },
      { id: 'old', storageKey: getProfileAvatarStorageKey(1, 'old.png') },
    ]
    const storageDelete = vi.fn()
    const deleteWhere = vi.fn(() => ({ run: vi.fn() }))

    mocks.persistFile.mockResolvedValue({ ...rows[0], size: 10 })
    vi.stubGlobal('useServerAuth', () => ({
      $context: Promise.resolve({
        internalAdapter: { updateUser: vi.fn() },
      }),
    }))
    vi.stubGlobal('useFileStorage', () => ({ delete: storageDelete }))
    vi.stubGlobal('useDb', () => ({
      select: () => ({
        from: () => ({
          where: () => ({
            get: async () => ({ image: buildProfileAvatarPath(winner) }),
            all: async () => rows,
          }),
        }),
      }),
      delete: () => ({ where: deleteWhere }),
    }))

    const { saveProfileAvatar } = await import(
      '~~/server/utils/profile-avatar/store'
    )

    await saveProfileAvatar({
      userId: 1,
      policy: {} as never,
      totalFilesSize: 0,
      fileName: 'a.png',
      fileData: PNG,
      mediaType: 'image/png',
      quotaSizeBytes: PNG.byteLength,
      cropped: false,
      logger: mocks.logger,
    })

    const deletedKeys = storageDelete.mock.calls[0]![0] as string[]

    expect(deletedKeys).toContain(rows[0]!.storageKey)
    expect(deletedKeys).toContain(rows[2]!.storageKey)
    expect(deletedKeys).not.toContain(rows[1]!.storageKey)
  })
})

describe('deleteProfileAvatar', () => {
  beforeEach(() => {
    vi.resetModules()
    mocks.invalidateStorageCache.mockReset()
  })

  afterEach(() => {
    vi.unstubAllGlobals()
  })

  function stubDelete(storageDelete: ReturnType<typeof vi.fn>) {
    const updateUser = vi.fn()
    const deleteWhere = vi.fn(() => ({ run: vi.fn() }))

    vi.stubGlobal('useServerAuth', () => ({
      $context: Promise.resolve({ internalAdapter: { updateUser } }),
    }))
    vi.stubGlobal('useFileStorage', () => ({ delete: storageDelete }))
    vi.stubGlobal('useDb', () => ({
      select: () => ({
        from: () => ({
          where: () => ({
            all: async () => [
              { id: 'photo', storageKey: 'avatars/1/photo.png' },
            ],
          }),
        }),
      }),
      delete: () => ({ where: deleteWhere }),
    }))

    return { updateUser, deleteWhere }
  }

  it('changes nothing and asks to retry when R2 keeps failing', async () => {
    const storageDelete = vi.fn().mockRejectedValue(new Error('R2 down'))
    const { updateUser, deleteWhere } = stubDelete(storageDelete)
    const { deleteProfileAvatar } = await import(
      '~~/server/utils/profile-avatar/store'
    )

    await expect(deleteProfileAvatar(1, mocks.logger))
      .rejects.toMatchObject({ status: 503 })
    expect(storageDelete).toHaveBeenCalledTimes(2)
    expect(deleteWhere).not.toHaveBeenCalled()
    expect(updateUser).not.toHaveBeenCalled()
  })

  it('deletes the rows and clears the image after one R2 retry', async () => {
    const storageDelete = vi.fn()
      .mockRejectedValueOnce(new Error('R2 blip'))
      .mockResolvedValueOnce(undefined)
    const { updateUser, deleteWhere } = stubDelete(storageDelete)
    const { deleteProfileAvatar } = await import(
      '~~/server/utils/profile-avatar/store'
    )

    await deleteProfileAvatar(1, mocks.logger)

    expect(storageDelete).toHaveBeenCalledTimes(2)
    expect(deleteWhere).toHaveBeenCalledTimes(1)
    expect(updateUser).toHaveBeenCalledWith('1', { image: null })
    expect(mocks.invalidateStorageCache).toHaveBeenCalledWith(1)
  })
})
