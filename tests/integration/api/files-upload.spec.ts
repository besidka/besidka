import { beforeEach, describe, expect, it, vi } from 'vitest'
import type { FilePolicy } from '#shared/types/files.d'

vi.mock('~~/server/utils/legal/consent', () => {
  return import('../../setup/mocks/legal-consent')
})

const mocks = vi.hoisted(() => ({
  loggerSet: vi.fn(),
  getEffectiveUserFilePolicy: vi.fn(),
  getUserStorageUsageBytes: vi.fn(),
  reserveImageTransformSlots: vi.fn(),
  releaseImageTransformSlots: vi.fn(),
  invalidateStorageCache: vi.fn(),
}))

vi.mock('evlog', () => ({
  createError: (input: {
    message: string
    status?: number
    why?: string
    fix?: string
  }) => {
    const exception = new Error(input.message)

    Object.assign(exception, input)

    return exception
  },
  useLogger: () => ({
    set: mocks.loggerSet,
  }),
  log: {
    error: vi.fn(),
    warn: vi.fn(),
    info: vi.fn(),
    debug: vi.fn(),
  },
}))

vi.mock('~~/server/utils/files/file-governance', () => ({
  getEffectiveUserFilePolicy: mocks.getEffectiveUserFilePolicy,
  getUserStorageUsageBytes: mocks.getUserStorageUsageBytes,
  reserveImageTransformSlots: mocks.reserveImageTransformSlots,
  releaseImageTransformSlots: mocks.releaseImageTransformSlots,
}))

vi.mock('~~/server/api/v1/storage/index.get', () => ({
  invalidateStorageCache: mocks.invalidateStorageCache,
}))

interface DbMockOptions {
  insertResult?: {
    id: string
    storageKey: string
    name: string
    size: number
    type: string
    source: 'upload' | 'assistant'
    expiresAt: Date | null
  }
  insertError?: Error
  settings?: {
    imageUploadFormat?: string | null
    imageUploadMaxWidth?: number | null
    imageUploadQuality?: number | null
  }
}

function createDbMock(options: DbMockOptions = {}) {
  const get = options.insertError
    ? vi.fn().mockRejectedValue(options.insertError)
    : vi.fn().mockResolvedValue(options.insertResult || {
      id: 'file-1',
      storageKey: 'stored-file-key',
      name: 'file',
      size: 1,
      type: 'text/plain',
      source: 'upload',
      expiresAt: null,
    })
  const returning = vi.fn(() => ({ get }))
  const values = vi.fn(() => ({ returning }))
  const insert = vi.fn(() => ({ values }))

  const findFirst = vi.fn().mockResolvedValue(options.settings)

  return {
    db: { insert, query: { userSettings: { findFirst } } },
    spies: { insert, values, returning, get, findFirst },
  }
}

function stubImageTransform(body = 'transformed') {
  const transform = vi.fn()
  const output = vi.fn()

  vi.stubGlobal('useImageTransform', () => ({
    input: () => ({
      transform: (options: unknown) => {
        transform(options)

        return {
          output: (outputOptions: unknown) => {
            output(outputOptions)

            return {
              response: () => ({ body: new Blob([body]).stream() }),
            }
          },
        }
      },
    }),
  }))

  return { transform, output }
}

function createEvent(
  headers: Record<string, string>,
  body = 'data',
  arrayBuffer = vi.fn(),
  bodyStream: ReadableStream<Uint8Array> | null = new Blob([body]).stream(),
) {
  return {
    headers: {
      'content-length': String(new TextEncoder().encode(body).length),
      ...headers,
    },
    req: {
      arrayBuffer,
      body: bodyStream,
    },
  }
}

function createChunkedStream(chunks: Uint8Array[]) {
  let nextChunkIndex = 0

  return new ReadableStream<Uint8Array>({
    pull(controller) {
      const chunk = chunks[nextChunkIndex]

      if (!chunk) {
        controller.close()

        return
      }

      nextChunkIndex += 1
      controller.enqueue(chunk)
    },
  }, { highWaterMark: 0 })
}

function createEndlessStream(chunkSize: number) {
  const state = { pulledChunks: 0, canceled: false }
  const stream = new ReadableStream<Uint8Array>({
    pull(controller) {
      state.pulledChunks += 1
      controller.enqueue(new Uint8Array(chunkSize))
    },
    cancel() {
      state.canceled = true
    },
  }, { highWaterMark: 0 })

  return { stream, state }
}

function createFilePolicy(overrides: Partial<FilePolicy> = {}): FilePolicy {
  return {
    tier: 'free',
    maxStorageBytes: 20 * 1024 * 1024,
    maxFilesPerMessage: 10,
    maxMessageFilesBytes: 1000 * 1024 * 1024,
    fileRetentionDays: 30,
    imageTransformLimitTotal: 0,
    imageTransformUsedTotal: 0,
    ...overrides,
  }
}

async function getHandler() {
  const module = await import('../../../server/api/v1/files/upload.put')

  return module.default
}

async function getCreateHandler() {
  const module = await import('../../../server/api/v1/files/create.post')

  return module.default
}

describe('files upload API', () => {
  beforeEach(() => {
    vi.resetModules()
    vi.clearAllMocks()

    vi.stubGlobal('defineEventHandler', (handler: any) => handler)
    vi.stubGlobal('createError', (input: any) => {
      const exception = new Error(input.statusMessage || input.message)

      Object.assign(exception, input)

      return exception
    })
    vi.stubGlobal('useUnauthorizedError', () => {
      throw (globalThis as any).createError({
        statusCode: 401,
        statusMessage: 'Unauthorized',
      })
    })
    vi.stubGlobal('useUserSession', vi.fn().mockResolvedValue({
      user: { id: '1' },
    }))
    vi.stubGlobal('getRequestHeader', (event: any, key: string) => {
      return event.headers[key.toLowerCase()]
    })
    vi.stubGlobal('useRuntimeConfig', () => ({
      public: {
        allowedFileFormats: [
          'image/png',
          'image/jpeg',
          'image/webp',
          'application/pdf',
          'text/plain',
        ],
        maxFilesPerMessage: 10,
        maxMessageFilesBytes: 1000 * 1024 * 1024,
      },
      filesHardMaxStorageBytes: 5 * 1024 * 1024 * 1024,
      filesGlobalTransformLimitMonthly: 1000,
    }))
    mocks.getEffectiveUserFilePolicy.mockResolvedValue(createFilePolicy())
    mocks.getUserStorageUsageBytes.mockResolvedValue(0)
    mocks.reserveImageTransformSlots.mockResolvedValue({
      reserved: false,
      used: 0,
      limit: 0,
      reason: 'disabled',
    })
    vi.stubGlobal('useImageTransform', vi.fn())
  })

  it('rejects unauthorized upload', async () => {
    const handler = await getHandler()

    vi.stubGlobal('useUserSession', vi.fn().mockResolvedValue(null))

    await expect(handler(createEvent({} as any) as any)).rejects.toMatchObject({
      statusCode: 401,
    })
  })

  it('rejects upload when required headers are missing', async () => {
    const handler = await getHandler()

    await expect(handler(createEvent({
      'content-type': 'text/plain',
    }) as any)).rejects.toMatchObject({
      status: 400,
      message: 'Missing required headers',
    })
  })

  it('enforces quota using real body size, not X-Filesize header', async () => {
    const handler = await getHandler()

    mocks.getEffectiveUserFilePolicy.mockResolvedValue(createFilePolicy({
      maxStorageBytes: 10,
    }))
    mocks.getUserStorageUsageBytes.mockResolvedValue(5)
    const { db } = createDbMock()
    const put = vi.fn().mockResolvedValue({ key: 'stored.txt' })

    vi.stubGlobal('useDb', () => db)
    vi.stubGlobal('useFileStorage', () => ({ put, delete: vi.fn() }))

    await expect(handler(createEvent({
      'content-type': 'text/plain',
      'x-filename': encodeURIComponent('notes.txt'),
      'x-filesize': '1',
      'content-length': '5',
    }, '123456') as any)).rejects.toMatchObject({
      status: 413,
    })
  })

  it('normalizes content-type parameters before persistence', async () => {
    const handler = await getHandler()

    const { db, spies } = createDbMock({
      insertResult: {
        id: 'file-1',
        storageKey: 'stored.txt',
        name: 'notes.txt',
        size: 4,
        type: 'text/plain',
        source: 'upload',
        expiresAt: new Date(),
      },
    })
    const put = vi.fn().mockResolvedValue({ key: 'stored.txt' })

    vi.stubGlobal('useDb', () => db)
    vi.stubGlobal('useFileStorage', () => ({
      put,
      delete: vi.fn(),
    }))

    const result = await handler(createEvent({
      'content-type': 'text/plain; charset=utf-8',
      'x-filename': encodeURIComponent('notes.txt'),
      'x-filesize': '4',
    }) as any)

    expect(result.type).toBe('text/plain')
    expect(put.mock.calls[0]?.[0]).toMatch(/\.txt$/)
    expect(put.mock.calls[0]?.[2]?.httpMetadata?.contentType)
      .toBe('text/plain')
    expect(spies.values.mock.calls[0]?.[0]?.expiresAt)
      .toBeInstanceOf(Date)
  })

  it('accepts CSV and TSV uploads, the main input of code execution', async () => {
    const handler = await getHandler()

    vi.stubGlobal('useRuntimeConfig', () => ({
      public: {
        allowedFileFormats: [
          'text/plain',
          'text/csv',
          'text/tab-separated-values',
        ],
        maxFilesPerMessage: 10,
        maxMessageFilesBytes: 1000 * 1024 * 1024,
      },
      filesHardMaxStorageBytes: 5 * 1024 * 1024 * 1024,
      filesGlobalTransformLimitMonthly: 1000,
    }))

    for (const [type, extension] of [
      ['text/csv', 'csv'],
      ['text/tab-separated-values', 'tsv'],
    ] as const) {
      const { db } = createDbMock({
        insertResult: {
          id: 'file-1',
          storageKey: `stored.${extension}`,
          name: `cities.${extension}`,
          size: 4,
          type,
          source: 'upload',
          expiresAt: new Date(),
        },
      })
      const put = vi.fn().mockResolvedValue({ key: `stored.${extension}` })

      vi.stubGlobal('useDb', () => db)
      vi.stubGlobal('useFileStorage', () => ({ put, delete: vi.fn() }))

      const result = await handler(createEvent({
        'content-type': type,
        'x-filename': encodeURIComponent(`cities.${extension}`),
        'x-filesize': '4',
      }) as any)

      expect(result.type).toBe(type)
      expect(put.mock.calls[0]?.[0]).toMatch(new RegExp(`\\.${extension}$`))
    }
  })

  it('stores vip uploads without expiry date', async () => {
    const handler = await getHandler()

    mocks.getEffectiveUserFilePolicy.mockResolvedValue(createFilePolicy({
      tier: 'vip',
      fileRetentionDays: null,
    }))
    const { db, spies } = createDbMock({
      insertResult: {
        id: 'file-1',
        storageKey: 'stored.txt',
        name: 'vip-notes.txt',
        size: 4,
        type: 'text/plain',
        source: 'upload',
        expiresAt: null,
      },
    })
    const put = vi.fn().mockResolvedValue({ key: 'stored.txt' })

    vi.stubGlobal('useDb', () => db)
    vi.stubGlobal('useFileStorage', () => ({
      put,
      delete: vi.fn(),
    }))

    await handler(createEvent({
      'content-type': 'text/plain',
      'x-filename': encodeURIComponent('vip-notes.txt'),
      'x-filesize': '4',
    }) as any)

    expect(spies.values.mock.calls[0]?.[0]?.expiresAt).toBeNull()
  })

  it('transforms image when user and global budgets are available', async () => {
    const handler = await getHandler()

    mocks.getEffectiveUserFilePolicy.mockResolvedValue(createFilePolicy({
      tier: 'vip',
      imageTransformLimitTotal: 100,
    }))

    const { db } = createDbMock({
      insertResult: {
        id: 'file-1',
        storageKey: 'stored.webp',
        name: 'img.png',
        size: 123,
        type: 'image/webp',
        source: 'upload',
        expiresAt: new Date(),
      },
    })
    const put = vi.fn().mockResolvedValue({ key: 'stored.webp' })
    const del = vi.fn().mockResolvedValue(undefined)

    vi.stubGlobal('useDb', () => db)
    vi.stubGlobal('useFileStorage', () => ({ put, delete: del }))
    mocks.reserveImageTransformSlots.mockResolvedValue({
      reserved: true,
      used: 1,
      limit: 100,
    })
    vi.stubGlobal('useImageTransform', () => ({
      input: () => ({
        transform: () => ({
          output: () => ({
            response: () => ({
              body: new Blob(['webp-data']).stream(),
            }),
          }),
        }),
      }),
    }))

    const result = await handler(createEvent({
      'content-type': 'image/png',
      'x-filename': encodeURIComponent('img.png'),
      'x-filesize': '8',
    }) as any)

    expect(result.type).toBe('image/webp')
    expect(result.source).toBe('upload')
    expect(put).toHaveBeenCalled()
    expect(put.mock.calls[0]?.[0]).toMatch(/\.webp$/)
    expect(put.mock.calls[0]?.[2]?.httpMetadata?.contentType)
      .toBe('image/webp')
  })

  it('skips transform and stores original image when budget is unavailable', async () => {
    const handler = await getHandler()

    const { db } = createDbMock({
      insertResult: {
        id: 'file-1',
        storageKey: 'stored.png',
        name: 'img.png',
        size: 123,
        type: 'image/png',
        source: 'upload',
        expiresAt: new Date(),
      },
    })
    const put = vi.fn().mockResolvedValue({ key: 'stored.png' })

    vi.stubGlobal('useDb', () => db)
    vi.stubGlobal('useFileStorage', () => ({
      put,
      delete: vi.fn(),
    }))
    mocks.reserveImageTransformSlots.mockResolvedValue({
      reserved: false,
      used: 100,
      limit: 100,
      reason: 'user-limit',
    })

    const result = await handler(createEvent({
      'content-type': 'image/png',
      'x-filename': encodeURIComponent('img.png'),
      'x-filesize': '8',
    }) as any)

    expect(result.type).toBe('image/png')
    expect(result.source).toBe('upload')
    expect(put.mock.calls[0]?.[0]).toMatch(/\.png$/)
    expect(put.mock.calls[0]?.[2]?.httpMetadata?.contentType)
      .toBe('image/png')
  })

  describe('image upload settings', () => {
    function vipPolicy() {
      return createFilePolicy({
        tier: 'vip',
        imageTransformLimitTotal: 100,
      })
    }

    function stubUploadStorage(
      settings?: DbMockOptions['settings'],
    ) {
      const { db, spies } = createDbMock({ settings })
      const put = vi.fn().mockResolvedValue({ key: 'stored' })

      vi.stubGlobal('useDb', () => db)
      vi.stubGlobal('useFileStorage', () => ({ put, delete: vi.fn() }))
      mocks.reserveImageTransformSlots.mockResolvedValue({
        reserved: true,
        used: 1,
        limit: 100,
      })

      return { put, spies }
    }

    function imageEvent(
      fileName: string,
      headers: Record<string, string> = {},
    ) {
      return createEvent({
        'content-type': 'image/jpeg',
        'x-filename': encodeURIComponent(fileName),
        'x-filesize': '8',
        ...headers,
      }) as any
    }

    it('applies the format, width and quality headers', async () => {
      const handler = await getHandler()

      mocks.getEffectiveUserFilePolicy.mockResolvedValue(vipPolicy())

      const { put, spies } = stubUploadStorage()
      const { transform, output } = stubImageTransform()

      await handler(imageEvent('shot.jpg', {
        'x-image-format': 'jpeg',
        'x-image-max-width': '2400',
        'x-image-quality': '95',
      }))

      expect(transform).toHaveBeenCalledWith({
        width: 2400,
        fit: 'scale-down',
      })
      expect(output).toHaveBeenCalledWith({
        format: 'image/jpeg',
        quality: 95,
        background: '#FFFFFF',
      })
      expect(put.mock.calls[0]?.[0]).toMatch(/\.jpg$/)
      expect(spies.values.mock.calls[0]?.[0]).toMatchObject({
        name: 'shot.jpg',
        type: 'image/jpeg',
      })
    })

    it('uses the saved settings and renames to the new extension', async () => {
      const handler = await getHandler()

      mocks.getEffectiveUserFilePolicy.mockResolvedValue(vipPolicy())

      const { put, spies } = stubUploadStorage({
        imageUploadFormat: 'png',
        imageUploadMaxWidth: 1600,
        imageUploadQuality: 40,
      })
      const { transform, output } = stubImageTransform()

      await handler(imageEvent('photo.jpeg'))

      expect(transform).toHaveBeenCalledWith({
        width: 1600,
        fit: 'scale-down',
      })
      expect(output).toHaveBeenCalledWith({ format: 'image/png' })
      expect(put.mock.calls[0]?.[0]).toMatch(/\.png$/)
      expect(spies.values.mock.calls[0]?.[0]).toMatchObject({
        name: 'photo.png',
        type: 'image/png',
      })
    })

    it('lets a header win over the saved setting', async () => {
      const handler = await getHandler()

      mocks.getEffectiveUserFilePolicy.mockResolvedValue(vipPolicy())
      stubUploadStorage({ imageUploadFormat: 'png' })

      const { output } = stubImageTransform()

      await handler(imageEvent('photo.jpg', { 'x-image-format': 'webp' }))

      expect(output).toHaveBeenCalledWith({
        format: 'image/webp',
        quality: 85,
      })
    })

    it('keeps the original without a transform slot', async () => {
      const handler = await getHandler()

      mocks.getEffectiveUserFilePolicy.mockResolvedValue(vipPolicy())

      const { put } = stubUploadStorage({ imageUploadFormat: 'original' })
      const { output } = stubImageTransform()

      await handler(imageEvent('photo.jpg'))

      expect(mocks.reserveImageTransformSlots).not.toHaveBeenCalled()
      expect(output).not.toHaveBeenCalled()
      expect(put.mock.calls[0]?.[0]).toMatch(/\.jpg$/)
    })

    it('ignores the headers without transforms in the plan', async () => {
      const handler = await getHandler()

      mocks.getEffectiveUserFilePolicy.mockResolvedValue(createFilePolicy())

      const { spies } = stubUploadStorage()
      const { output } = stubImageTransform()

      await handler(imageEvent('photo.jpg', { 'x-image-format': 'nope' }))

      expect(spies.findFirst).not.toHaveBeenCalled()
      expect(mocks.reserveImageTransformSlots).not.toHaveBeenCalled()
      expect(output).not.toHaveBeenCalled()
    })

    it('keeps the original when the result grows past the attachment limit', async () => {
      const handler = await getHandler()

      mocks.getEffectiveUserFilePolicy.mockResolvedValue(createFilePolicy({
        tier: 'vip',
        imageTransformLimitTotal: 100,
        maxMessageFilesBytes: 10,
      }))

      const { put } = stubUploadStorage({ imageUploadFormat: 'png' })

      stubImageTransform('x'.repeat(64))

      await handler(imageEvent('photo.jpg'))

      expect(mocks.releaseImageTransformSlots).toHaveBeenCalledTimes(1)
      expect(put.mock.calls[0]?.[0]).toMatch(/\.jpg$/)
    })

    it.each([
      ['x-image-format', 'gif'],
      ['x-image-max-width', '1000'],
      ['x-image-quality', '101'],
      ['x-image-quality', '5'],
    ])('answers 400 for %s: %s', async (header, value) => {
      const handler = await getHandler()

      mocks.getEffectiveUserFilePolicy.mockResolvedValue(vipPolicy())

      const { put } = stubUploadStorage()

      stubImageTransform()

      await expect(handler(imageEvent('photo.jpg', { [header]: value })))
        .rejects.toMatchObject({
          status: 400,
          message: 'Invalid image upload setting',
        })
      expect(put).not.toHaveBeenCalled()
    })
  })

  it('rolls back uploaded R2 object when DB insert fails', async () => {
    const handler = await getHandler()

    const { db } = createDbMock({
      insertError: new Error('insert failed'),
    })
    const put = vi.fn().mockResolvedValue({ key: 'stored.txt' })
    const remove = vi.fn().mockResolvedValue(undefined)

    vi.stubGlobal('useDb', () => db)
    vi.stubGlobal('useFileStorage', () => ({
      put,
      delete: remove,
    }))

    await expect(handler(createEvent({
      'content-type': 'text/plain',
      'x-filename': encodeURIComponent('note.txt'),
      'x-filesize': '4',
    }) as any)).rejects.toMatchObject({
      status: 500,
    })

    expect(remove).toHaveBeenCalledWith('stored.txt')
  })

  describe.each([
    ['upload.put', getHandler],
    ['create.post', getCreateHandler],
  ])('%s request guards', (_name, loadHandler) => {
    it('rejects 413 on oversized Content-Length without reading the body', async () => {
      const handler = await loadHandler()
      const arrayBuffer = vi.fn()

      mocks.getEffectiveUserFilePolicy.mockResolvedValue(createFilePolicy({
        maxStorageBytes: 20 * 1024 * 1024,
      }))
      mocks.getUserStorageUsageBytes.mockResolvedValue(0)

      await expect(handler(createEvent({
        'content-type': 'text/plain',
        'x-filename': encodeURIComponent('big.txt'),
        'content-length': '104857600',
      }, 'data', arrayBuffer) as any)).rejects.toMatchObject({
        status: 413,
      })

      expect(arrayBuffer).not.toHaveBeenCalled()
    })

    it('rejects 413 when Content-Length exceeds the remaining quota', async () => {
      const handler = await loadHandler()
      const arrayBuffer = vi.fn()

      mocks.getEffectiveUserFilePolicy.mockResolvedValue(createFilePolicy({
        maxStorageBytes: 100,
      }))
      mocks.getUserStorageUsageBytes.mockResolvedValue(90)

      await expect(handler(createEvent({
        'content-type': 'text/plain',
        'x-filename': encodeURIComponent('notes.txt'),
        'content-length': '11',
      }, 'data', arrayBuffer) as any)).rejects.toMatchObject({
        status: 413,
      })

      expect(arrayBuffer).not.toHaveBeenCalled()
    })

    it('rejects 413 without draining the stream when Content-Length is missing and the body exceeds the quota', async () => {
      const handler = await loadHandler()
      const arrayBuffer = vi.fn()
      const { stream, state } = createEndlessStream(4)
      const event = createEvent({
        'content-type': 'text/plain',
        'x-filename': encodeURIComponent('notes.txt'),
      }, 'data', arrayBuffer, stream)

      delete (event.headers as Record<string, string>)['content-length']
      mocks.getEffectiveUserFilePolicy.mockResolvedValue(createFilePolicy({
        maxStorageBytes: 15,
      }))
      mocks.getUserStorageUsageBytes.mockResolvedValue(5)

      await expect(handler(event as any)).rejects.toMatchObject({
        status: 413,
        message: 'Storage is full',
        why: '5 B of 15 B used',
        link: '/profile/storage',
      })

      expect(arrayBuffer).not.toHaveBeenCalled()
      expect(state.canceled).toBe(true)
      expect(state.pulledChunks).toBe(3)
    })

    it('rejects 413 when the streamed body outgrows a smaller declared Content-Length', async () => {
      const handler = await loadHandler()
      const { stream, state } = createEndlessStream(4)

      mocks.getEffectiveUserFilePolicy.mockResolvedValue(createFilePolicy({
        maxStorageBytes: 10,
      }))
      mocks.getUserStorageUsageBytes.mockResolvedValue(0)

      await expect(handler(createEvent({
        'content-type': 'text/plain',
        'x-filename': encodeURIComponent('notes.txt'),
        'content-length': '5',
      }, 'data', vi.fn(), stream) as any)).rejects.toMatchObject({
        status: 413,
      })

      expect(state.canceled).toBe(true)
    })

    it('uploads a streamed body within quota when Content-Length is missing', async () => {
      const handler = await loadHandler()
      const arrayBuffer = vi.fn()
      const { db } = createDbMock()
      const put = vi.fn().mockResolvedValue({ key: 'stored.txt' })
      const event = createEvent({
        'content-type': 'text/plain',
        'x-filename': encodeURIComponent('notes.txt'),
      }, 'data', arrayBuffer, createChunkedStream([
        new TextEncoder().encode('ab'),
        new TextEncoder().encode('cd'),
        new TextEncoder().encode('ef'),
      ]))

      delete (event.headers as Record<string, string>)['content-length']
      vi.stubGlobal('useDb', () => db)
      vi.stubGlobal('useFileStorage', () => ({ put, delete: vi.fn() }))
      mocks.getEffectiveUserFilePolicy.mockResolvedValue(createFilePolicy({
        maxStorageBytes: 6,
      }))
      mocks.getUserStorageUsageBytes.mockResolvedValue(0)

      await handler(event as any)

      expect(arrayBuffer).not.toHaveBeenCalled()
      expect(new TextDecoder().decode(put.mock.calls[0]?.[1])).toBe('abcdef')
    })

    it('rejects 400 when the request has no body', async () => {
      const handler = await loadHandler()

      await expect(handler(createEvent({
        'content-type': 'text/plain',
        'x-filename': encodeURIComponent('notes.txt'),
        'content-length': '0',
      }, '', vi.fn(), null) as any)).rejects.toMatchObject({
        status: 400,
        message: 'No file data provided',
      })
    })

    it('rejects 400 on a malformed Content-Length', async () => {
      const handler = await loadHandler()
      const arrayBuffer = vi.fn()

      await expect(handler(createEvent({
        'content-type': 'text/plain',
        'x-filename': encodeURIComponent('notes.txt'),
        'content-length': '12abc',
      }, 'data', arrayBuffer) as any)).rejects.toMatchObject({
        status: 400,
      })

      expect(arrayBuffer).not.toHaveBeenCalled()
    })

    it('rejects 400 when x-filename is longer than 255 characters', async () => {
      const handler = await loadHandler()
      const arrayBuffer = vi.fn()

      await expect(handler(createEvent({
        'content-type': 'text/plain',
        'x-filename': encodeURIComponent(`${'a'.repeat(256)}.txt`),
      }, 'data', arrayBuffer) as any)).rejects.toMatchObject({
        status: 400,
        message: 'File name is too long',
      })

      expect(arrayBuffer).not.toHaveBeenCalled()
    })

    it('rejects 400 when x-filename is malformed percent-encoding', async () => {
      const handler = await loadHandler()
      const arrayBuffer = vi.fn()

      await expect(handler(createEvent({
        'content-type': 'text/plain',
        'x-filename': '%E0%A4%A',
      }, 'data', arrayBuffer) as any)).rejects.toMatchObject({
        status: 400,
        message: 'Invalid file name',
      })

      expect(arrayBuffer).not.toHaveBeenCalled()
    })
  })
})
