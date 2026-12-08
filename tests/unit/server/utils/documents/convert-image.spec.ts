import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'

const mocks = vi.hoisted(() => ({
  reserve: vi.fn(),
  release: vi.fn(),
}))

vi.mock('~~/server/utils/files/file-governance', () => ({
  reserveGlobalTransformSlot: mocks.reserve,
  releaseGlobalTransformSlot: mocks.release,
}))

const {
  convertImageForDocument,
  fitsDocumentRenderLimits,
} = await import('~~/server/utils/documents/convert-image')

function pngBytes(width: number, height: number, length = 64): Uint8Array {
  const bytes = new Uint8Array(length)

  bytes.set([0x89, 0x50, 0x4E, 0x47, 0x0D, 0x0A, 0x1A, 0x0A])
  new DataView(bytes.buffer).setUint32(16, width)
  new DataView(bytes.buffer).setUint32(20, height)

  return bytes
}

function jpegBytes(width: number, height: number): Uint8Array {
  return new Uint8Array([
    0xFF, 0xD8, 0xFF, 0xC0, 0x00, 0x11, 0x08,
    height >> 8, height & 0xFF, width >> 8, width & 0xFF,
    0x03, 0x01, 0x22, 0x00, 0x02, 0x11, 0x01, 0x03, 0x11, 0x01,
  ])
}

function stubTransform(outputs: Array<Uint8Array | Error>) {
  const output = vi.fn()

  vi.stubGlobal('useImageTransform', () => ({
    input: () => ({
      transform: () => ({
        output: async (options: unknown) => {
          output(options)
          const next = outputs.shift()

          if (next instanceof Error) {
            throw next
          }

          return {
            response: () => ({ body: new Blob([next as Uint8Array]).stream() }),
          }
        },
      }),
    }),
  }))

  return output
}

describe('fitsDocumentRenderLimits', () => {
  it('accepts a small PNG or JPEG and refuses WebP or oversized images', () => {
    expect(fitsDocumentRenderLimits(pngBytes(800, 600), 'image/png'))
      .toBe(true)
    expect(fitsDocumentRenderLimits(jpegBytes(800, 600), 'image/jpeg'))
      .toBe(true)
    expect(fitsDocumentRenderLimits(pngBytes(800, 600), 'image/webp'))
      .toBe(false)
    expect(fitsDocumentRenderLimits(pngBytes(4032, 3024), 'image/png'))
      .toBe(false)
    expect(fitsDocumentRenderLimits(new Uint8Array([1, 2]), 'image/png'))
      .toBe(false)
  })
})

describe('convertImageForDocument', () => {
  beforeEach(() => {
    mocks.reserve.mockReset()
    mocks.release.mockReset()
    mocks.reserve.mockResolvedValue({ reserved: true, used: 1, limit: 1000 })
  })

  afterEach(() => {
    vi.unstubAllGlobals()
  })

  it('converts WebP to PNG with one pool slot', async () => {
    const output = stubTransform([pngBytes(800, 600)])
    const result = await convertImageForDocument(
      new Uint8Array([1]),
      'image/webp',
    )

    expect(result).toMatchObject({
      ok: true,
      image: { mediaType: 'image/png' },
      transforms: 1,
    })
    expect(output).toHaveBeenCalledWith({ format: 'image/png', anim: false })
    expect(mocks.reserve).toHaveBeenCalledTimes(1)
  })

  it('falls back to JPEG on a white background when the PNG is too big', async () => {
    const output = stubTransform([
      pngBytes(3000, 3000, 6 * 1024 * 1024),
      jpegBytes(3000, 3000),
    ])
    const result = await convertImageForDocument(
      new Uint8Array([1]),
      'image/webp',
    )

    expect(result).toMatchObject({
      ok: true,
      image: { mediaType: 'image/jpeg' },
      transforms: 2,
    })
    expect(output).toHaveBeenLastCalledWith({
      format: 'image/jpeg',
      quality: 85,
      background: '#FFFFFF',
      anim: false,
    })
  })

  it('keeps a JPEG source as JPEG', async () => {
    const output = stubTransform([jpegBytes(3000, 2250)])
    const result = await convertImageForDocument(
      jpegBytes(4032, 3024),
      'image/jpeg',
    )

    expect(result).toMatchObject({ ok: true, image: { mediaType: 'image/jpeg' } })
    expect(output).toHaveBeenCalledTimes(1)
  })

  it('reports an exhausted pool without calling the binding', async () => {
    const output = stubTransform([])

    mocks.reserve.mockResolvedValue({
      reserved: false,
      used: 1000,
      limit: 1000,
      reason: 'global-limit',
    })

    expect(await convertImageForDocument(new Uint8Array([1]), 'image/webp'))
      .toEqual({ ok: false, reason: 'pool-exhausted', transforms: 0 })
    expect(output).not.toHaveBeenCalled()
  })

  it('gives the slot back when the binding throws', async () => {
    stubTransform([new Error('bad image')])

    expect(await convertImageForDocument(new Uint8Array([1]), 'image/webp'))
      .toEqual({ ok: false, reason: 'failed', transforms: 0 })
    expect(mocks.release).toHaveBeenCalledTimes(1)
  })

  it('stops before the JPEG fallback when only one transform is allowed', async () => {
    const output = stubTransform([pngBytes(3000, 3000, 6 * 1024 * 1024)])

    expect(await convertImageForDocument(new Uint8Array([1]), 'image/webp', 1))
      .toEqual({ ok: false, reason: 'cap-reached', transforms: 1 })
    expect(output).toHaveBeenCalledTimes(1)
  })

  it('counts both transforms when the JPEG fallback is still too large', async () => {
    stubTransform([
      pngBytes(3000, 3000, 6 * 1024 * 1024),
      jpegBytes(5000, 4000),
    ])

    expect(await convertImageForDocument(new Uint8Array([1]), 'image/webp'))
      .toEqual({ ok: false, reason: 'too-large', transforms: 2 })
  })
})
