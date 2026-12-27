import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import { encodePublicId } from '~~/server/utils/custom-db-types'

const mocks = vi.hoisted(() => ({
  convert: vi.fn(),
  logger: { set: vi.fn() },
}))

vi.mock('~~/server/utils/documents/convert-image', async (importOriginal) => {
  const original = await importOriginal<
    typeof import('~~/server/utils/documents/convert-image')
  >()

  return { ...original, convertImageForDocument: mocks.convert }
})

vi.mock('~~/server/utils/files/logger', () => ({
  resolveServerLogger: () => mocks.logger,
}))

const {
  DOCUMENT_IMAGE_TRANSFORMS_PER_DAY,
  DOCUMENT_IMAGE_TRANSFORMS_PER_MONTH,
  loadDocumentImageAssets,
  resolveOwnedImageFiles,
} = await import('~~/server/utils/documents/images')

const USER_ID = 7

interface Row {
  id: string
  storageKey: string
  type: string
  size: number
  externalSource: string | null
  googleDerivedAt: Date | null
}

function pngBytes(width: number, height: number): Uint8Array {
  const bytes = new Uint8Array(64)

  bytes.set([0x89, 0x50, 0x4E, 0x47, 0x0D, 0x0A, 0x1A, 0x0A])
  new DataView(bytes.buffer).setUint32(16, width)
  new DataView(bytes.buffer).setUint32(20, height)

  return bytes
}

function createRow(index: number, type: string, size = 64): Row {
  return {
    id: encodePublicId(index),
    storageKey: `key-${index}`,
    type,
    size,
    externalSource: null,
    googleDerivedAt: null,
  }
}

function createDb(rows: Row[]) {
  return {
    select: () => ({
      from: () => ({
        where: async () => rows,
      }),
    }),
  } as unknown as Parameters<typeof loadDocumentImageAssets>[0]
}

function stubStorage(objects: Record<string, Uint8Array>) {
  vi.stubGlobal('useFileStorage', () => ({
    get: vi.fn(async (key: string) => {
      const bytes = objects[key]

      return bytes
        ? { arrayBuffer: async () => bytes.slice().buffer }
        : null
    }),
  }))
}

function stubKv(initial: Record<string, string> = {}) {
  const store = new Map(Object.entries(initial))
  const kv = {
    store,
    get: vi.fn(async (key: string) => store.get(key) ?? null),
    put: vi.fn(async (key: string, value: string) => {
      store.set(key, value)
    }),
  }

  vi.stubGlobal('useKV', () => kv)

  return kv
}

function counterKey(): string {
  const day = new Date().toISOString().slice(0, 10)

  return `documents-image-transforms:${USER_ID}:${day}`
}

function monthCounterKey(): string {
  const month = new Date().toISOString().slice(0, 7)

  return `documents-image-transforms:${USER_ID}:${month}`
}

describe('resolveOwnedImageFiles', () => {
  it('accepts PNG, JPEG and WebP files and reports the rest missing', async () => {
    const rows = [
      createRow(1, 'image/png'),
      createRow(2, 'image/webp'),
      createRow(3, 'application/pdf'),
    ]
    const resolved = await resolveOwnedImageFiles(
      createDb(rows),
      USER_ID,
      rows.map(row => row.id),
      { spaceId: null },
    )

    expect(resolved.files.map(file => file.type))
      .toEqual(['image/png', 'image/webp'])
    expect(resolved.missingIds).toEqual([rows[2]!.id])
  })
})

describe('loadDocumentImageAssets', () => {
  beforeEach(() => {
    mocks.convert.mockReset()
    mocks.logger.set.mockClear()
  })

  afterEach(() => {
    vi.unstubAllGlobals()
  })

  it('passes a small PNG through without a conversion', async () => {
    const row = createRow(1, 'image/png')

    stubStorage({ 'key-1': pngBytes(800, 600) })
    const kv = stubKv()

    const result = await loadDocumentImageAssets(
      createDb([row]),
      USER_ID,
      [row.id],
      { spaceId: null },
    )

    expect(result).toMatchObject({
      ok: true,
      assets: [{ fileId: row.id, mediaType: 'image/png' }],
    })
    expect(mocks.convert).not.toHaveBeenCalled()
    expect(kv.get).not.toHaveBeenCalled()
  })

  it('converts a WebP and counts it once in KV', async () => {
    const row = createRow(1, 'image/webp')
    const converted = pngBytes(800, 600)

    stubStorage({ 'key-1': new Uint8Array([1, 2, 3]) })
    const kv = stubKv()

    mocks.convert.mockResolvedValue({
      ok: true,
      image: { bytes: converted, mediaType: 'image/png' },
      transforms: 1,
    })

    const result = await loadDocumentImageAssets(
      createDb([row]),
      USER_ID,
      [row.id],
      { spaceId: null },
    )

    expect(result).toEqual({
      ok: true,
      assets: [{ fileId: row.id, mediaType: 'image/png', bytes: converted }],
    })
    expect(mocks.convert).toHaveBeenCalledWith(
      new Uint8Array([1, 2, 3]),
      'image/webp',
      2,
    )
    expect(kv.put).toHaveBeenCalledTimes(2)
    expect(kv.store.get(counterKey())).toBe('1')
    expect(kv.store.get(monthCounterKey())).toBe('1')
  })

  it('allows only the transforms left today', async () => {
    const row = createRow(1, 'image/webp')

    stubStorage({ 'key-1': new Uint8Array([1]) })
    stubKv({ [counterKey()]: String(DOCUMENT_IMAGE_TRANSFORMS_PER_DAY - 1) })
    mocks.convert.mockResolvedValue({
      ok: false,
      reason: 'cap-reached',
      transforms: 1,
    })

    await loadDocumentImageAssets(createDb([row]), USER_ID, [row.id], {
      spaceId: null,
    })

    expect(mocks.convert).toHaveBeenCalledWith(
      expect.any(Uint8Array),
      'image/webp',
      1,
    )
  })

  it('converts a PNG over the pixel limit', async () => {
    const row = createRow(1, 'image/png')

    stubStorage({ 'key-1': pngBytes(4032, 3024) })
    stubKv()
    mocks.convert.mockResolvedValue({
      ok: true,
      image: { bytes: pngBytes(3000, 2250), mediaType: 'image/jpeg' },
      transforms: 1,
    })

    const result = await loadDocumentImageAssets(
      createDb([row]),
      USER_ID,
      [row.id],
      { spaceId: null },
    )

    expect(result.ok).toBe(true)
    expect(mocks.convert).toHaveBeenCalledTimes(1)
  })

  it('fails as image_conversion_unavailable once the daily cap is spent', async () => {
    const row = createRow(1, 'image/webp')

    stubStorage({ 'key-1': new Uint8Array([1]) })
    stubKv({ [counterKey()]: String(DOCUMENT_IMAGE_TRANSFORMS_PER_DAY) })

    const result = await loadDocumentImageAssets(
      createDb([row]),
      USER_ID,
      [row.id],
      { spaceId: null },
    )

    expect(result).toEqual({
      ok: false,
      code: 'image_conversion_unavailable',
    })
    expect(mocks.convert).not.toHaveBeenCalled()
  })

  it('fails once the monthly cap is spent', async () => {
    const row = createRow(1, 'image/webp')

    stubStorage({ 'key-1': new Uint8Array([1]) })
    stubKv({
      [monthCounterKey()]: String(DOCUMENT_IMAGE_TRANSFORMS_PER_MONTH),
    })

    const result = await loadDocumentImageAssets(
      createDb([row]),
      USER_ID,
      [row.id],
      { spaceId: null },
    )

    expect(result).toEqual({
      ok: false,
      code: 'image_conversion_unavailable',
    })
    expect(mocks.convert).not.toHaveBeenCalled()
  })

  it('fails as image_conversion_unavailable when a conversion fails', async () => {
    const rows = [createRow(1, 'image/webp'), createRow(2, 'image/webp')]

    stubStorage({ 'key-1': new Uint8Array([1]), 'key-2': new Uint8Array([2]) })
    const kv = stubKv()

    mocks.convert
      .mockResolvedValueOnce({
        ok: true,
        image: { bytes: pngBytes(10, 10), mediaType: 'image/png' },
        transforms: 1,
      })
      .mockResolvedValueOnce({
        ok: false,
        reason: 'too-large',
        transforms: 2,
      })

    const result = await loadDocumentImageAssets(
      createDb(rows),
      USER_ID,
      rows.map(row => row.id),
      { spaceId: null },
    )

    expect(result).toEqual({
      ok: false,
      code: 'image_conversion_unavailable',
    })
    expect(kv.store.get(counterKey())).toBe('3')
    expect(kv.store.get(monthCounterKey())).toBe('3')
  })

  it('rejects a source over 20 MB before any read', async () => {
    const row = createRow(1, 'image/webp', 21 * 1024 * 1024)
    const get = vi.fn()

    vi.stubGlobal('useFileStorage', () => ({ get }))

    const result = await loadDocumentImageAssets(
      createDb([row]),
      USER_ID,
      [row.id],
      { spaceId: null },
    )

    expect(result).toEqual({ ok: false, code: 'asset_invalid' })
    expect(get).not.toHaveBeenCalled()
  })

  it('rejects an id that is not an owned image', async () => {
    const result = await loadDocumentImageAssets(
      createDb([]),
      USER_ID,
      [encodePublicId(9)],
      { spaceId: null },
    )

    expect(result).toEqual({ ok: false, code: 'asset_invalid' })
  })
})
