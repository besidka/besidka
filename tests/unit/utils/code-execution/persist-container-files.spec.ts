import { beforeEach, describe, expect, it, vi } from 'vitest'
import { createStorageFullError } from '~~/server/utils/storage/errors'

const mocks = vi.hoisted(() => ({
  persistFile: vi.fn(),
  checkContainerDocument: vi.fn(),
}))

vi.mock('~~/server/utils/files/persist-file', () => ({
  persistFile: mocks.persistFile,
}))

vi.mock('~~/server/utils/code-execution/document-validation', () => ({
  checkContainerDocument: mocks.checkContainerDocument,
}))

const png = new Uint8Array([0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a, 0])
const pdf = new TextEncoder().encode('%PDF-1.7\n')

function createTracker() {
  return {
    trackFile: vi.fn(),
    trackContainer: vi.fn(),
    hasPending: vi.fn(),
    cleanup: vi.fn(),
  }
}

type FetchedFiles = Record<string, { name: string, bytes: Uint8Array }>

function createFetcher(files: FetchedFiles) {
  return vi.fn(async (url: string | URL | Request) => {
    const address = String(url)
    const fileId = address.split('/files/')[1]?.split('/')[0] ?? ''
    const file = files[fileId]

    if (!file) {
      return new Response(null, { status: 404 })
    }

    if (address.endsWith('/content')) {
      return new Response(file.bytes)
    }

    return new Response(JSON.stringify({
      filename: file.name,
      size_bytes: file.bytes.byteLength,
    }))
  })
}

async function run(options: {
  files: FetchedFiles
  remainingFileSlots?: number
  googleDerived?: boolean
  editedFileIds?: string[]
}) {
  const { persistContainerFiles } = await import(
    '~~/server/utils/code-execution/persist-container-files'
  )
  const tracker = createTracker()
  const result = await persistContainerFiles({
    refs: Object.keys(options.files).map((fileId) => {
      return { provider: 'anthropic' as const, fileId }
    }),
    provider: 'anthropic',
    modelId: 'claude-haiku-5-5',
    userId: 7,
    apiKey: 'user-key',
    remainingFileSlots: options.remainingFileSlots ?? 10,
    googleDerived: options.googleDerived,
    isEditedRef: (ref) => {
      return ref.provider === 'anthropic'
        && (options.editedFileIds ?? []).includes(ref.fileId)
    },
    tracker,
    logger: { set: vi.fn() },
    fetcher: createFetcher(options.files) as unknown as typeof fetch,
  })

  return { result, tracker }
}

describe('persistContainerFiles', () => {
  beforeEach(() => {
    vi.clearAllMocks()
    mocks.persistFile.mockImplementation(async (input) => {
      return {
        id: `row-${input.fileName}`,
        storageKey: `key-${input.fileName}`,
        size: input.fileData.byteLength,
      }
    })
    mocks.checkContainerDocument.mockImplementation(async (input) => {
      return { ok: true, bytes: input.bytes, provenance: 'ai' }
    })
  })

  it('saves an allowed image as a private assistant file with provenance and the generated marker', async () => {
    const { result, tracker } = await run({
      files: { file_1: { name: 'chart.png', bytes: png } },
    })

    expect(result.skipped).toEqual([])
    expect(result.saved).toEqual([{
      fileId: 'row-chart.png',
      url: '/files/key-chart.png?generated=1',
      filename: 'chart.png',
      mediaType: 'image/png',
      bytes: expect.any(Number),
    }])
    expect(mocks.persistFile).toHaveBeenCalledWith(expect.objectContaining({
      userId: 7,
      fileName: 'chart.png',
      mediaType: 'image/png',
      source: 'assistant',
      originProvider: 'anthropic',
      originModel: 'claude-haiku-5-5',
    }))
    expect(tracker.trackFile).toHaveBeenCalledWith('file_1')
    expect(mocks.persistFile).toHaveBeenCalledWith(expect.objectContaining({
      googleDerivedAt: null,
    }))
  })

  it('saves a file Gemini returned inline without any request', async () => {
    const { persistContainerFiles } = await import(
      '~~/server/utils/code-execution/persist-container-files'
    )
    const fetcher = vi.fn()
    const tracker = createTracker()
    const result = await persistContainerFiles({
      refs: [{
        provider: 'google',
        fileId: 'call:0',
        filename: 'dice.png',
        base64: Buffer.from(png).toString('base64'),
      }, {
        provider: 'google',
        fileId: 'call:1',
        filename: 'fake.png',
        base64: Buffer.from('not an image').toString('base64'),
      }, {
        provider: 'google',
        fileId: 'call:2',
        filename: 'broken.csv',
        base64: '%%%',
      }],
      provider: 'google',
      modelId: 'gemini-3.8-flash',
      userId: 7,
      apiKey: 'user-key',
      remainingFileSlots: 10,
      tracker,
      logger: { set: vi.fn() },
      fetcher: fetcher as unknown as typeof fetch,
    })

    expect(result.saved).toEqual([expect.objectContaining({
      filename: 'dice.png',
      url: '/files/key-dice.png?generated=1',
      mediaType: 'image/png',
    })])
    expect(result.skipped).toEqual([
      { filename: 'broken.csv', reason: 'download-failed' },
      { filename: 'fake.png', reason: 'type-not-allowed' },
    ])
    expect(mocks.persistFile).toHaveBeenCalledWith(expect.objectContaining({
      originProvider: 'google',
      originModel: 'gemini-3.8-flash',
    }))
    expect(fetcher).not.toHaveBeenCalled()
    expect(tracker.trackFile).not.toHaveBeenCalled()
    expect(tracker.trackContainer).not.toHaveBeenCalled()
  })

  it('marks only the images a run made from the user\'s images as edited', async () => {
    const { result } = await run({
      files: {
        file_1: { name: 'crop.png', bytes: png },
        file_2: { name: 'report.pdf', bytes: pdf },
        file_3: { name: 'chart.png', bytes: png },
      },
      editedFileIds: ['file_1', 'file_2'],
    })

    expect(result.saved.map(file => file.url)).toEqual([
      '/files/key-report.pdf?generated=1',
      '/files/key-crop.png?generated=1&edited=1',
      '/files/key-chart.png?generated=1',
    ])
  })

  it('marks a file saved in a send that holds Google data', async () => {
    await run({
      files: { file_1: { name: 'chart.png', bytes: png } },
      googleDerived: true,
    })

    expect(mocks.persistFile).toHaveBeenCalledWith(expect.objectContaining({
      googleDerivedAt: expect.any(Date),
    }))
  })

  it('skips a disallowed type, a type that lies about its bytes, and a download that fails', async () => {
    const { result } = await run({
      files: {
        file_svg: { name: 'logo.svg', bytes: new TextEncoder().encode('<svg/>') },
        file_fake: { name: 'fake.png', bytes: pdf },
        file_ok: { name: 'chart.png', bytes: png },
      },
    })

    expect(result.saved.map(file => file.filename)).toEqual(['chart.png'])
    expect(result.skipped).toEqual([
      { filename: 'fake.png', reason: 'type-not-allowed' },
      { filename: 'logo.svg', reason: 'type-not-allowed' },
    ])
    expect(mocks.persistFile).toHaveBeenCalledTimes(1)
  })

  it('runs PDF and Office files through the document validation seam and skips a rejected one', async () => {
    mocks.checkContainerDocument.mockResolvedValueOnce({
      ok: false,
      code: 'pdf_action',
    })

    const { result } = await run({
      files: { file_pdf: { name: 'report.pdf', bytes: pdf } },
    })

    expect(mocks.checkContainerDocument).toHaveBeenCalledWith({
      format: 'pdf',
      bytes: pdf,
      model: 'claude-haiku-5-5',
    })
    expect(result.saved).toEqual([])
    expect(result.skipped).toEqual([
      { filename: 'report.pdf', reason: 'validation-failed' },
    ])
    expect(mocks.persistFile).not.toHaveBeenCalled()
  })

  it('stores the stamped bytes and counts a file whose provenance could not be added', async () => {
    const stamped = new TextEncoder().encode('%PDF-1.7\nstamped')

    mocks.checkContainerDocument.mockResolvedValueOnce({
      ok: true,
      bytes: stamped,
      provenance: 'missing',
    })

    const { result } = await run({
      files: { file_pdf: { name: 'report.pdf', bytes: pdf } },
    })

    expect(result.provenanceMissing).toBe(1)
    expect(mocks.persistFile.mock.calls[0]?.[0].fileData).toBe(stamped)
  })

  it('stores PDF and Office files as assistant files, which the output card routes read', async () => {
    mocks.checkContainerDocument.mockResolvedValue({
      ok: true,
      bytes: pdf,
      provenance: 'present',
    })

    await run({
      files: { file_pdf: { name: 'report.pdf', bytes: pdf } },
    })

    expect(mocks.persistFile).toHaveBeenCalledWith(expect.objectContaining({
      fileName: 'report.pdf',
      mediaType: 'application/pdf',
      source: 'assistant',
      originProvider: 'anthropic',
    }))
  })

  it('stops at the file limit and says so', async () => {
    const { result } = await run({
      files: {
        file_a: { name: 'a.png', bytes: png },
        file_b: { name: 'b.png', bytes: png },
      },
      remainingFileSlots: 1,
    })

    expect(result.saved.map(file => file.filename)).toEqual(['a.png'])
    expect(result.skipped).toEqual([
      { filename: 'b.png', reason: 'limit-reached' },
    ])
  })

  it('saves documents first, then data, then images, when the limit is hit', async () => {
    const { result } = await run({
      files: {
        file_1: { name: 'crop_1.png', bytes: png },
        file_2: { name: 'crop_2.png', bytes: png },
        file_3: { name: 'table.csv', bytes: new TextEncoder().encode('a,b') },
        file_4: { name: 'manual.pdf', bytes: pdf },
      },
      remainingFileSlots: 3,
    })

    expect(result.saved.map(file => file.filename)).toEqual([
      'manual.pdf',
      'table.csv',
      'crop_1.png',
    ])
    expect(result.skipped).toEqual([
      { filename: 'crop_2.png', reason: 'limit-reached' },
    ])
  })

  it('still keeps a document after an earlier step used every file slot', async () => {
    const { result } = await run({
      files: {
        file_1: { name: 'crop_1.png', bytes: png },
        file_2: { name: 'manual.pdf', bytes: pdf },
      },
      remainingFileSlots: 0,
    })

    expect(result.saved.map(file => file.filename)).toEqual(['manual.pdf'])
    expect(result.skipped).toEqual([
      { filename: 'crop_1.png', reason: 'limit-reached' },
    ])
  })

  it('stops keeping documents past the extra document slots', async () => {
    const { result } = await run({
      files: { file_1: { name: 'manual.pdf', bytes: pdf } },
      remainingFileSlots: -5,
    })

    expect(result.saved).toEqual([])
    expect(result.skipped).toEqual([
      { filename: 'manual.pdf', reason: 'limit-reached' },
    ])
  })

  it('keeps only the newest file of a name the run wrote twice', async () => {
    const newer = new Uint8Array([...png, 1, 2, 3])
    const { result } = await run({
      files: {
        file_old: { name: 'chart.png', bytes: png },
        file_other: { name: 'notes.md', bytes: new TextEncoder().encode('#') },
        file_new: { name: 'Chart.png', bytes: newer },
      },
    })

    expect(result.saved.map(file => file.filename)).toEqual([
      'notes.md',
      'Chart.png',
    ])
    expect(result.saved[1]?.bytes).toBe(newer.byteLength)
    expect(result.skipped).toEqual([])
  })

  it('stops at the reply byte budget and names the file', async () => {
    const { persistContainerFiles } = await import(
      '~~/server/utils/code-execution/persist-container-files'
    )
    const files: FetchedFiles = {
      file_a: { name: 'a.png', bytes: png },
      file_b: { name: 'b.png', bytes: png },
    }
    const result = await persistContainerFiles({
      refs: Object.keys(files).map((fileId) => {
        return { provider: 'anthropic' as const, fileId }
      }),
      provider: 'anthropic',
      modelId: 'm',
      userId: 1,
      apiKey: 'k',
      remainingFileSlots: 10,
      remainingBytes: png.byteLength + 1,
      tracker: createTracker(),
      logger: { set: vi.fn() },
      fetcher: createFetcher(files) as unknown as typeof fetch,
    })

    expect(result.saved.map(file => file.filename)).toEqual(['a.png'])
    expect(result.skipped).toEqual([
      { filename: 'b.png', reason: 'reply-too-large' },
    ])
  })

  it('asks Anthropic for each file\'s name only once', async () => {
    const files: FetchedFiles = {
      file_a: { name: 'a.png', bytes: png },
      file_b: { name: 'b.png', bytes: png },
    }
    const fetcher = createFetcher(files)
    const { persistContainerFiles } = await import(
      '~~/server/utils/code-execution/persist-container-files'
    )

    await persistContainerFiles({
      refs: Object.keys(files).map((fileId) => {
        return { provider: 'anthropic' as const, fileId }
      }),
      provider: 'anthropic',
      modelId: 'm',
      userId: 1,
      apiKey: 'k',
      remainingFileSlots: 10,
      tracker: createTracker(),
      logger: { set: vi.fn() },
      fetcher: fetcher as unknown as typeof fetch,
    })

    const metadataCalls = fetcher.mock.calls.filter(([url]) => {
      return !String(url).endsWith('/content')
    })

    expect(metadataCalls).toHaveLength(2)
  })

  it('reports a storage failure per file and keeps going', async () => {
    mocks.persistFile
      .mockRejectedValueOnce(createStorageFullError({
        usedBytes: 20,
        totalBytes: 20,
      }))
      .mockResolvedValueOnce({ id: 'row-b', storageKey: 'key-b', size: 9 })

    const { result } = await run({
      files: {
        file_a: { name: 'a.png', bytes: png },
        file_b: { name: 'b.png', bytes: png },
      },
    })

    expect(result.skipped).toEqual([
      { filename: 'a.png', reason: 'storage-failed' },
    ])
    expect(result.saved.map(file => file.filename)).toEqual(['b.png'])
  })

  it('keeps the files already stored when a later file throws unexpectedly', async () => {
    mocks.checkContainerDocument.mockRejectedValueOnce(new Error('boom'))

    const { result } = await run({
      files: {
        file_a: { name: 'a.png', bytes: png },
        file_b: { name: 'b.pdf', bytes: pdf },
        file_c: { name: 'c.png', bytes: png },
      },
    })

    expect(result.saved.map(file => file.filename)).toEqual([
      'a.png',
      'c.png',
    ])
    expect(result.skipped).toEqual([
      { filename: 'b.pdf', reason: 'validation-failed' },
    ])
  })

  it('downloads one file at a time', async () => {
    let active = 0
    let peak = 0
    const fetcher = vi.fn(async (url: string | URL | Request) => {
      active += 1
      peak = Math.max(peak, active)
      await new Promise(resolve => setTimeout(resolve, 2))
      active -= 1

      return String(url).endsWith('/content')
        ? new Response(png)
        : new Response(JSON.stringify({
          filename: `${String(url).split('/files/')[1]}.png`,
          size_bytes: 9,
        }))
    })
    const { persistContainerFiles } = await import(
      '~~/server/utils/code-execution/persist-container-files'
    )

    await persistContainerFiles({
      refs: ['file_a', 'file_b', 'file_c'].map((fileId) => {
        return { provider: 'anthropic' as const, fileId }
      }),
      provider: 'anthropic',
      modelId: 'm',
      userId: 1,
      apiKey: 'k',
      remainingFileSlots: 10,
      tracker: createTracker(),
      logger: { set: vi.fn() },
      fetcher: fetcher as unknown as typeof fetch,
    })

    expect(peak).toBe(1)
  })
})
