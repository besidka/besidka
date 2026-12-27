import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'

const XLSX_TYPE = 'application/vnd.openxmlformats-officedocument'
  + '.spreadsheetml.sheet'
const DRIVE_ID = '1AbCdEfGhIjKlMnOpQrStUv'

const mocks = vi.hoisted(() => ({
  loggerSet: vi.fn(),
  findMany: vi.fn(),
  findFirst: vi.fn(),
  readStoredOfficeText: vi.fn(),
  applyResponseHeaders: vi.fn(),
  body: null as unknown,
  query: {} as Record<string, unknown>,
}))

vi.mock('~~/server/utils/logging/request-logger', () => ({
  useRequestLogger: () => ({ set: mocks.loggerSet }),
}))

vi.mock('~~/server/utils/http/apply-response-headers', () => ({
  applyResponseHeaders: mocks.applyResponseHeaders,
}))

vi.mock('~~/server/utils/files/office-text', async (importOriginal) => {
  const original = await importOriginal<
    typeof import('~~/server/utils/files/office-text')
  >()

  return { ...original, readStoredOfficeText: mocks.readStoredOfficeText }
})

function stubServerGlobals(session: { user: { id: string } } | null) {
  vi.stubGlobal('defineEventHandler', (handler: unknown) => handler)
  vi.stubGlobal('readBody', async () => mocks.body)
  vi.stubGlobal('getQuery', () => mocks.query)
  vi.stubGlobal('useUserSession', async () => session)
  vi.stubGlobal('useDb', () => ({
    query: {
      files: {
        findMany: mocks.findMany,
        findFirst: mocks.findFirst,
      },
    },
  }))
  vi.stubGlobal('useUnauthorizedError', () => {
    return Object.assign(new Error('Unauthorized'), { status: 401 })
  })
}

async function loadHandler(path: 'output-files.post' | 'output-text.get') {
  const module = path === 'output-files.post'
    ? await import('~~/server/api/v1/files/output-files.post')
    : await import('~~/server/api/v1/files/output-text.get')

  return module.default as unknown as (event: object) => Promise<any>
}

beforeEach(() => {
  vi.resetModules()
  mocks.loggerSet.mockReset()
  mocks.findMany.mockReset()
  mocks.findFirst.mockReset()
  mocks.readStoredOfficeText.mockReset()
  mocks.applyResponseHeaders.mockReset()
  mocks.body = null
  mocks.query = {}
})

afterEach(() => {
  vi.unstubAllGlobals()
})

describe('POST /api/v1/files/output-files', () => {
  it('reads only the signed-in user\'s own assistant files', async () => {
    stubServerGlobals({ user: { id: '7' } })
    mocks.body = { storageKeys: ['a.xlsx', 'a.xlsx', 'b.docx'] }
    mocks.findMany.mockResolvedValue([])

    const handler = await loadHandler('output-files.post')

    await handler({})

    expect(mocks.findMany).toHaveBeenCalledWith(expect.objectContaining({
      where: {
        userId: 7,
        source: 'assistant',
        storageKey: { in: ['a.xlsx', 'b.docx'] },
        RAW: expect.any(Function),
      },
    }))
  })

  it('returns the size, the text state and a saved Drive copy only',
    async () => {
      stubServerGlobals({ user: { id: '7' } })
      mocks.body = { storageKeys: ['a', 'b', 'c'] }
      mocks.findMany.mockResolvedValue([
        {
          storageKey: 'a',
          size: 2048,
          type: XLSX_TYPE,
          textStatus: 'ready',
          driveCopyId: DRIVE_ID,
        },
        {
          storageKey: 'b',
          size: 10,
          type: XLSX_TYPE,
          textStatus: null,
          driveCopyId: 'pending:claim-token',
        },
        {
          storageKey: 'c',
          size: 10,
          type: XLSX_TYPE,
          textStatus: 'failed',
          driveCopyId: 'not a drive id!',
        },
      ])

      const handler = await loadHandler('output-files.post')
      const response = await handler({})

      expect(response.files).toEqual([
        {
          storageKey: 'a',
          size: 2048,
          textState: 'ready',
          driveCopyId: DRIVE_ID,
        },
        { storageKey: 'b', size: 10, textState: 'none', driveCopyId: null },
        { storageKey: 'c', size: 10, textState: 'none', driveCopyId: null },
      ])
    })

  it('sets private, no-store before any error path', async () => {
    stubServerGlobals(null)

    const handler = await loadHandler('output-files.post')

    await expect(handler({})).rejects.toMatchObject({ status: 401 })
    expect(mocks.applyResponseHeaders).toHaveBeenCalledWith(
      {},
      { 'Cache-Control': 'private, no-store' },
    )
  })

  it('limits each user to 60 requests a minute', async () => {
    stubServerGlobals({ user: { id: '7' } })
    mocks.body = { storageKeys: ['a'] }
    mocks.findMany.mockResolvedValue([])

    const headers = { set: vi.fn() }
    const handler = await loadHandler('output-files.post')

    for (let attempt = 0; attempt < 60; attempt += 1) {
      await handler({ res: { headers } })
    }

    await expect(handler({ res: { headers } }))
      .rejects.toMatchObject({ status: 429 })
  })

  it('refuses a signed-out request and a bad body', async () => {
    stubServerGlobals(null)

    let handler = await loadHandler('output-files.post')

    await expect(handler({})).rejects.toMatchObject({ status: 401 })

    vi.resetModules()
    stubServerGlobals({ user: { id: '7' } })
    mocks.body = { storageKeys: Array.from({ length: 21 }, (_v, i) => `k${i}`) }
    handler = await loadHandler('output-files.post')

    await expect(handler({})).rejects.toMatchObject({ status: 400 })
    expect(mocks.findMany).not.toHaveBeenCalled()
  })
})

describe('GET /api/v1/files/output-text', () => {
  it('returns the extracted text of an owned Office file', async () => {
    stubServerGlobals({ user: { id: '7' } })
    mocks.query = { storageKey: 'a.xlsx' }
    mocks.findFirst.mockResolvedValue({
      id: 'file-1',
      storageKey: 'a.xlsx',
      type: XLSX_TYPE,
      textStatus: 'ready',
    })
    mocks.readStoredOfficeText.mockResolvedValue({
      text: 'Sheet1\nA1: 1',
      textBytes: 12,
      textVersion: 3,
    })

    const handler = await loadHandler('output-text.get')
    const response = await handler({})

    expect(mocks.findFirst).toHaveBeenCalledWith(expect.objectContaining({
      where: {
        userId: 7,
        source: 'assistant',
        storageKey: 'a.xlsx',
        RAW: expect.any(Function),
      },
    }))
    expect(response).toEqual({ text: 'Sheet1\nA1: 1', isTruncated: false })
    expect(mocks.readStoredOfficeText).toHaveBeenCalledWith(
      expect.objectContaining({ storageKey: 'a.xlsx', textStatus: 'ready' }),
      expect.anything(),
    )
  })

  it.each([null, 'failed', 'too_large'])(
    'never extracts a file whose text status is %s: it only reads',
    async (textStatus) => {
      stubServerGlobals({ user: { id: '7' } })
      mocks.query = { storageKey: 'a.xlsx' }
      mocks.findFirst.mockResolvedValue({
        storageKey: 'a.xlsx',
        type: XLSX_TYPE,
        textStatus,
      })

      const handler = await loadHandler('output-text.get')

      await expect(handler({})).rejects.toMatchObject({ status: 404 })
      expect(mocks.readStoredOfficeText).not.toHaveBeenCalled()
    },
  )

  it('answers 404 when the stored text is missing or too large', async () => {
    stubServerGlobals({ user: { id: '7' } })
    mocks.query = { storageKey: 'a.xlsx' }
    mocks.findFirst.mockResolvedValue({
      storageKey: 'a.xlsx',
      type: XLSX_TYPE,
      textStatus: 'ready',
    })
    mocks.readStoredOfficeText.mockResolvedValue(null)

    const handler = await loadHandler('output-text.get')

    await expect(handler({})).rejects.toMatchObject({ status: 404 })
  })

  it('limits each user to 30 previews a minute with Retry-After', async () => {
    stubServerGlobals({ user: { id: '7' } })
    mocks.query = { storageKey: 'a.xlsx' }
    mocks.findFirst.mockResolvedValue(undefined)

    const headers = { set: vi.fn() }
    const handler = await loadHandler('output-text.get')

    for (let attempt = 0; attempt < 30; attempt += 1) {
      await expect(handler({ res: { headers } }))
        .rejects.toMatchObject({ status: 404 })
    }

    await expect(handler({ res: { headers } }))
      .rejects.toMatchObject({ status: 429 })
    expect(headers.set).toHaveBeenCalledWith('Retry-After', expect.any(String))
  })

  it('sets private, no-store before any error path', async () => {
    stubServerGlobals(null)

    const handler = await loadHandler('output-text.get')

    await expect(handler({})).rejects.toMatchObject({ status: 401 })
    expect(mocks.applyResponseHeaders).toHaveBeenCalledWith(
      {},
      { 'Cache-Control': 'private, no-store' },
    )
  })

  it('answers 404 for another user\'s file or a file without text',
    async () => {
      stubServerGlobals({ user: { id: '7' } })
      mocks.query = { storageKey: 'a.xlsx' }
      mocks.findFirst.mockResolvedValue(undefined)

      let handler = await loadHandler('output-text.get')

      await expect(handler({})).rejects.toMatchObject({ status: 404 })

      vi.resetModules()
      stubServerGlobals({ user: { id: '7' } })
      mocks.findFirst.mockResolvedValue({
        id: 'file-1',
        storageKey: 'a.xlsx',
        type: XLSX_TYPE,
        textStatus: 'empty',
      })
      handler = await loadHandler('output-text.get')

      await expect(handler({})).rejects.toMatchObject({ status: 404 })
      expect(mocks.readStoredOfficeText).not.toHaveBeenCalled()
    })

  it('rejects an unknown query key', async () => {
    stubServerGlobals({ user: { id: '7' } })
    mocks.query = { storageKey: 'a.xlsx', extra: '1' }

    const handler = await loadHandler('output-text.get')

    await expect(handler({})).rejects.toMatchObject({ status: 400 })
  })
})
