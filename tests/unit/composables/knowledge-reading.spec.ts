import { mockNuxtImport } from '@nuxt/test-utils/runtime'
import { effectScope, shallowRef } from 'vue'
import type { EffectScope } from 'vue'
import { flushPromises } from '@vue/test-utils'
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import {
  KNOWLEDGE_CUT_PAGE_NOTE,
  KNOWLEDGE_UNREAD_PAGE_NOTE,
} from '../../../shared/utils/project-knowledge-reading'
import type {
  KnowledgeReadingModel,
  KnowledgeTextRoom,
} from '../../../app/types/knowledge-ui.d'
import { KNOWLEDGE_LIMITS } from '../../../shared/utils/project-knowledge-policy'
import { useKnowledgeReading } from '../../../app/composables/knowledge-reading'
import {
  createKnowledgeItem,
  createKnowledgeReadingModel,
  scannedPdfItem,
} from '../../setup/helpers/knowledge-ui-fixtures'

const mocks = vi.hoisted(() => ({
  fetch: vi.fn(),
  open: vi.fn(),
  close: vi.fn(),
  handleConsentError: vi.fn(),
}))

mockNuxtImport('$fetch', () => mocks.fetch)
mockNuxtImport('openKnowledgePageImages', () => mocks.open)
mockNuxtImport('useLegalConsent', () => () => ({
  handleConsentError: mocks.handleConsentError,
}))

interface ReadBody {
  modelId: string
  gatewayId: string | null
  pages: Array<{ page: number, image: string }>
}

const ITEM_URL = '/api/v1/projects/project-1/knowledge/items/scan'

describe('useKnowledgeReading', () => {
  const projectId = shallowRef<string>('project-1')
  const model = shallowRef<KnowledgeReadingModel>(createKnowledgeReadingModel())
  const room = shallowRef<KnowledgeTextRoom>({ bytes: 0, limit: 'project' })
  const saveText = vi.fn()
  const onSaved = vi.fn()
  let scope: EffectScope
  let reading: ReturnType<typeof useKnowledgeReading>
  let readPages: (body: ReadBody) => unknown

  function readBodies(): ReadBody[] {
    return mocks.fetch.mock.calls
      .filter(([url]) => url === `${ITEM_URL}/read`)
      .map(([, options]) => options.body)
  }

  function openWith(totalPages: number) {
    mocks.open.mockResolvedValue({
      totalPages,
      renderPage: async (page: number) => `image-${page}`,
      close: mocks.close,
    })
  }

  beforeEach(() => {
    vi.clearAllMocks()
    projectId.value = 'project-1'
    model.value = createKnowledgeReadingModel()
    room.value = { bytes: 100_000, limit: 'project' }
    openWith(5)
    mocks.close.mockResolvedValue(undefined)
    mocks.handleConsentError.mockResolvedValue(false)
    readPages = (body) => {
      return {
        pages: body.pages.map(({ page }) => {
          return { page, text: `Text ${page}`, isCut: false }
        }),
        costUsd: 0.01,
      }
    }
    mocks.fetch.mockImplementation(async (url: string, options: any) => {
      options.signal?.throwIfAborted()

      return url.endsWith('/original')
        ? new Blob(['%PDF'])
        : await readPages(options.body)
    })
    saveText.mockResolvedValue({ ok: true, result: scannedPdfItem })
    scope = effectScope()
    reading = scope.run(() => {
      return useKnowledgeReading({
        projectId,
        model,
        getTextRoom: () => room.value,
        saveText,
        onSaved,
      })
    })!
  })

  afterEach(() => {
    scope.stop()
  })

  it('reads every page in groups of four and saves the text', async () => {
    await reading.start(scannedPdfItem)

    expect(readBodies()).toEqual([
      {
        modelId: 'vision-model',
        gatewayId: null,
        pages: [1, 2, 3, 4].map(page => ({ page, image: `image-${page}` })),
      },
      {
        modelId: 'vision-model',
        gatewayId: null,
        pages: [{ page: 5, image: 'image-5' }],
      },
    ])
    expect(saveText).toHaveBeenCalledExactlyOnceWith(
      'scan',
      [1, 2, 3, 4, 5]
        .map(page => `## Page ${page}\n\nText ${page}`)
        .join('\n\n'),
    )
    expect(onSaved).toHaveBeenCalledWith(scannedPdfItem)
    expect(reading.run.value).toBeNull()
    expect(mocks.close).toHaveBeenCalledOnce()
  })

  it('does nothing for a file with its own text', async () => {
    await reading.start(createKnowledgeItem())

    expect(reading.run.value).toBeNull()
    expect(mocks.fetch).not.toHaveBeenCalled()
  })

  it('pauses on a page that failed and asks only for it again', async () => {
    readPages = body => ({
      pages: body.pages.map(({ page }) => {
        return { page, text: page === 2 ? null : `Text ${page}`, isCut: false }
      }),
      costUsd: 0.01,
    })

    await reading.start(scannedPdfItem)

    expect(reading.run.value).toMatchObject({
      phase: 'paused',
      readPages: 4,
      totalPages: 5,
      hasText: true,
      costUsd: 0.02,
      error: null,
    })
    expect(saveText).not.toHaveBeenCalled()

    readPages = () => ({
      pages: [{ page: 2, text: 'Second try', isCut: false }],
      costUsd: 0.01,
    })
    model.value = createKnowledgeReadingModel({
      modelId: 'vendor/vision',
      gatewayId: 'openrouter',
    })

    await reading.resume()

    expect(readBodies().at(-1)).toEqual({
      modelId: 'vendor/vision',
      gatewayId: 'openrouter',
      pages: [{ page: 2, image: 'image-2' }],
    })
    expect(saveText.mock.calls[0]![1]).toContain('## Page 2\n\nSecond try')
    expect(mocks.open).toHaveBeenCalledOnce()
  })

  it('keeps the pages that were read when a request fails', async () => {
    let requests = 0
    const readAll = readPages

    readPages = (body) => {
      requests += 1

      if (requests === 2) {
        throw Object.assign(new Error('Failed'), {
          data: { message: 'The model request failed' },
        })
      }

      return readAll(body)
    }

    await reading.start(scannedPdfItem)

    expect(reading.run.value).toMatchObject({ phase: 'paused', readPages: 4 })
    expect(reading.run.value?.error).not.toBeNull()
    expect(mocks.handleConsentError).toHaveBeenCalledOnce()

    await reading.save()

    expect(saveText.mock.calls[0]![1])
      .toContain(`## Page 5\n\n${KNOWLEDGE_UNREAD_PAGE_NOTE}`)
    expect(reading.run.value).toBeNull()
  })

  it('waits for the pages on their way when it stops', async () => {
    let release: () => void = () => {}
    const readAll = readPages

    readPages = async (body) => {
      await new Promise<void>((resolve) => {
        release = resolve
      })

      return readAll(body)
    }

    const started = reading.start(scannedPdfItem)

    await flushPromises()
    expect(reading.isWorking.value).toBe(true)

    reading.stop()
    expect(reading.run.value).toMatchObject({
      phase: 'reading',
      isStopping: true,
    })

    release()
    await started

    expect(reading.run.value).toMatchObject({
      phase: 'paused',
      readPages: 4,
      costUsd: 0.01,
      error: null,
    })

    readPages = readAll
    await reading.resume()

    expect(readBodies().at(-1)?.pages.map(({ page }) => page)).toEqual([5])
    expect(saveText).toHaveBeenCalledOnce()
  })

  it('stops at once while the file opens', async () => {
    mocks.fetch.mockImplementation((_url: string, options: any) => {
      return new Promise((_resolve, reject) => {
        options.signal.addEventListener('abort', () => {
          reject(options.signal.reason)
        })
      })
    })

    const started = reading.start(scannedPdfItem)

    await flushPromises()
    reading.stop()
    await started

    expect(reading.run.value).toMatchObject({ phase: 'paused', error: null })
    expect(readBodies()).toEqual([])
  })

  it('keeps one model from the start to the end of a run', async () => {
    const readAll = readPages

    readPages = (body) => {
      model.value = createKnowledgeReadingModel({ modelId: 'other' })

      return readAll(body)
    }

    await reading.start(scannedPdfItem)

    expect(readBodies().map(body => body.modelId))
      .toEqual(['vision-model', 'vision-model'])
  })

  describe('room for the text', () => {
    const letters = 1000
    const longText = 'ї'.repeat(letters)

    beforeEach(() => {
      openWith(40)
      readPages = body => ({
        pages: body.pages.map(({ page }) => {
          return { page, text: longText, isCut: false }
        }),
        costUsd: 0.01,
      })
    })

    it('pauses before a request that would not fit and saves the rest',
      async () => {
        room.value = { bytes: 20_000, limit: 'project' }

        await reading.start(scannedPdfItem)

        const readCount = readBodies().flatMap(body => body.pages).length

        expect(readCount).toBeLessThan(11)
        expect(reading.run.value).toMatchObject({
          phase: 'paused',
          readPages: readCount,
          savablePages: readCount,
          fullLimit: 'project',
          error: null,
        })
        expect(saveText).not.toHaveBeenCalled()

        await reading.save()

        const saved = saveText.mock.calls[0]![1] as string

        expect(new TextEncoder().encode(saved).length)
          .toBeLessThanOrEqual(20_000)
        expect(saved).toContain(`## Page ${readCount}\n\n${longText}`)
        expect(saved).toContain(`## Page 40\n\n${KNOWLEDGE_UNREAD_PAGE_NOTE}`)
      })

    it('never reads more than one item can hold', async () => {
      const pageLetters = 600_000

      room.value = {
        bytes: KNOWLEDGE_LIMITS.maxItemTextBytes,
        limit: 'project',
      }
      readPages = body => ({
        pages: body.pages.map(({ page }) => {
          return {
            page,
            text: page === 1 ? 'я'.repeat(pageLetters) : 'Short',
            isCut: false,
          }
        }),
        costUsd: 0.01,
      })

      await reading.start(scannedPdfItem)
      expect(saveText).toHaveBeenCalledOnce()
      expect(new TextEncoder().encode(saveText.mock.calls[0]![1]).length)
        .toBeLessThanOrEqual(KNOWLEDGE_LIMITS.maxItemTextBytes)
    })

    it('leaves out the last pages when an answer was longer than expected',
      async () => {
        room.value = { bytes: 13_000, limit: 'storage' }
        readPages = body => ({
          pages: body.pages.map(({ page }) => {
            return { page, text: 'a'.repeat(5000), isCut: false }
          }),
          costUsd: 0.01,
        })

        await reading.start(scannedPdfItem)

        expect(reading.run.value).toMatchObject({
          readPages: 3,
          savablePages: 2,
          fullLimit: 'storage',
        })

        await reading.save()

        expect(saveText.mock.calls[0]![1])
          .toContain(`## Page 3\n\n${KNOWLEDGE_UNREAD_PAGE_NOTE}`)
      })

    it('sends nothing when the project is full, and goes on with new room',
      async () => {
        room.value = { bytes: 0, limit: 'project' }

        await reading.start(scannedPdfItem)

        expect(readBodies()).toEqual([])
        expect(reading.run.value).toMatchObject({
          phase: 'paused',
          readPages: 0,
          fullLimit: 'project',
        })

        room.value = { bytes: 200_000, limit: 'project' }

        expect(reading.run.value?.fullLimit).toBeNull()

        await reading.resume()

        expect(saveText).toHaveBeenCalledOnce()
      })
  })

  it('says so when a page is longer than the answer of the model',
    async () => {
      openWith(1)
      readPages = () => ({
        pages: [{ page: 1, text: 'Start', isCut: true }],
        costUsd: null,
      })

      await reading.start(scannedPdfItem)

      expect(saveText).toHaveBeenCalledWith(
        'scan',
        `## Page 1\n\nStart\n\n${KNOWLEDGE_CUT_PAGE_NOTE}`,
      )
    })

  it('does not save a file without any text', async () => {
    openWith(1)
    readPages = () => ({
      pages: [{ page: 1, text: '', isCut: false }],
      costUsd: 0.01,
    })

    await reading.start(scannedPdfItem)

    expect(saveText).not.toHaveBeenCalled()
    expect(reading.run.value).toMatchObject({
      phase: 'paused',
      hasText: false,
      error: { message: 'The model found no text in this file' },
    })
  })

  it('keeps the text when it cannot be saved', async () => {
    saveText.mockResolvedValueOnce({
      ok: false,
      parsed: { message: 'Storage is full' },
    })

    await reading.start(scannedPdfItem)

    expect(reading.run.value).toMatchObject({
      phase: 'paused',
      readPages: 5,
      error: { message: 'Storage is full' },
    })

    await reading.save()

    expect(saveText).toHaveBeenCalledTimes(2)
    expect(readBodies()).toHaveLength(2)
    expect(reading.run.value).toBeNull()
  })

  it('runs one file at a time', async () => {
    readPages = () => {
      throw new Error('no')
    }

    await reading.start(scannedPdfItem)
    await reading.start({ ...scannedPdfItem, id: 'other' })

    expect(reading.run.value?.itemId).toBe('scan')

    reading.discard()

    expect(reading.run.value).toBeNull()
    expect(mocks.close).toHaveBeenCalledOnce()
  })

  it('drops a run when the project changes', async () => {
    readPages = () => {
      throw new Error('no')
    }

    await reading.start(scannedPdfItem)
    projectId.value = 'project-2'
    await flushPromises()

    expect(reading.run.value).toBeNull()
  })
})
