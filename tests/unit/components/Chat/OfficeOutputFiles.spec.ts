import { mockNuxtImport, mountSuspended } from '@nuxt/test-utils/runtime'
import { enableAutoUnmount, flushPromises } from '@vue/test-utils'
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import type { UIMessage } from 'ai'
import { DOCUMENT_MEDIA_TYPES } from '#shared/utils/documents'
import OfficeOutputFiles from '../../../../app/components/Chat/OfficeOutputFiles.vue'
import OfficeOutputFile from '../../../../app/components/Chat/OfficeOutputFile.vue'
import { OFFICE_OUTPUT_META_STATE_KEY } from '../../../../app/composables/office-output-files'
import { useSidePanel } from '../../../../app/composables/side-panel'

enableAutoUnmount(afterEach)

const DRIVE_ID = '1AbCdEfGhIjKlMnOpQrStUv'

const mocks = vi.hoisted(() => ({
  fetch: vi.fn(),
  markSaved: vi.fn(),
  saved: {} as Record<string, { link: string, driveFileId: string }>,
}))

mockNuxtImport('$fetch', () => {
  return mocks.fetch
})

mockNuxtImport('useGoogleDriveSave', async () => {
  const { computed } = await import('vue')

  return () => ({
    isAvailable: computed(() => true),
    getSaved: (storageKey: string) => mocks.saved[storageKey] ?? null,
    save: vi.fn(),
    markSaved: (storageKey: string, driveFileId: string) => {
      mocks.markSaved(storageKey, driveFileId)
      mocks.saved[storageKey] = {
        link: `https://drive.google.com/open?id=${driveFileId}`,
        driveFileId,
      }
    },
  })
})

function filePart(filename: string, mediaType: string, key: string) {
  return {
    type: 'file',
    url: `/files/${key}?generated=1`,
    filename,
    mediaType,
  }
}

function messageOf(parts: unknown[]): UIMessage {
  return { id: 'm1', role: 'assistant', parts } as unknown as UIMessage
}

const workbook = filePart('budget.xlsx', DOCUMENT_MEDIA_TYPES.xlsx, 'k-budget')
const chart = filePart('chart.png', 'image/png', 'k-chart')

beforeEach(() => {
  mocks.fetch.mockReset()
  mocks.markSaved.mockReset()
  mocks.saved = {}
  useState(OFFICE_OUTPUT_META_STATE_KEY).value = {}
  useSidePanel().close()
})

describe('Chat/OfficeOutputFiles', () => {
  it('renders one card per Office file after the text, none for images',
    async () => {
      mocks.fetch.mockResolvedValue({ files: [] })

      const wrapper = await mountSuspended(OfficeOutputFiles, {
        props: { message: messageOf([{ type: 'text', text: 'Done' }, workbook, chart]) },
      })

      expect(wrapper.findAll('[data-testid="office-output-card"]'))
        .toHaveLength(1)
      expect(wrapper.get('[data-testid="office-output-card-title"]').text())
        .toBe('budget.xlsx')
      expect(wrapper.get('[data-testid="office-output-card-format"]').text())
        .toBe('XLSX')
      expect(wrapper.get('[data-testid="office-output-card"]')
        .attributes('id')).toBe('office-output-m1-1')
    })

  it('gives a file the model then saved to Drive no second card', async () => {
    mocks.fetch.mockResolvedValue({ files: [] })

    const wrapper = await mountSuspended(OfficeOutputFiles, {
      props: {
        message: messageOf([
          workbook,
          {
            type: 'tool-google__drive_save_file',
            toolCallId: 'call-save',
            state: 'output-available',
            input: { file_id: 'file-1' },
            output: { saved: true },
          },
        ]),
      },
    })

    expect(wrapper.findAll('[data-testid="office-output-card"]'))
      .toHaveLength(1)
  })

  it('renders nothing for a reply without Office files', async () => {
    const wrapper = await mountSuspended(OfficeOutputFiles, {
      props: { message: messageOf([chart]) },
    })

    expect(wrapper.find('[data-testid="office-output-files"]').exists())
      .toBe(false)
    expect(mocks.fetch).not.toHaveBeenCalled()
  })

  it('reads the meta once the reply stops streaming and opens the Drive copy',
    async () => {
      mocks.fetch.mockResolvedValue({
        files: [{
          storageKey: 'k-budget',
          size: 2048,
          textState: 'ready',
          driveCopyId: DRIVE_ID,
        }],
      })

      const wrapper = await mountSuspended(OfficeOutputFiles, {
        props: { message: messageOf([workbook]), isStreaming: true },
      })

      await flushPromises()
      expect(mocks.fetch).not.toHaveBeenCalled()

      await wrapper.setProps({ isStreaming: false })
      await flushPromises()

      expect(mocks.fetch).toHaveBeenCalledWith('/api/v1/files/output-files', {
        method: 'POST',
        body: { storageKeys: ['k-budget'] },
      })
      expect(mocks.markSaved).toHaveBeenCalledWith('k-budget', DRIVE_ID)
      expect(wrapper.get('[data-testid="office-output-card-meta"]').text())
        .toBe('2.0 KB')
      expect(wrapper.find('[data-testid="office-output-card-preview"]')
        .exists()).toBe(true)
    })
})

describe('useOfficeOutputFileMeta across turns', () => {
  it('asks again after every turn until the file has a Drive copy',
    async () => {
      mocks.fetch.mockResolvedValueOnce({
        files: [{
          storageKey: 'k-budget',
          size: 10,
          textState: 'ready',
          driveCopyId: null,
        }],
      })
      mocks.fetch.mockResolvedValueOnce({
        files: [{
          storageKey: 'k-budget',
          size: 10,
          textState: 'ready',
          driveCopyId: DRIVE_ID,
        }],
      })

      const wrapper = await mountSuspended(OfficeOutputFiles, {
        props: { message: messageOf([workbook]), isStreaming: false },
      })

      await flushPromises()

      for (const isStreaming of [true, false, true, false]) {
        await wrapper.setProps({ isStreaming })
        await flushPromises()
      }

      expect(mocks.fetch).toHaveBeenCalledTimes(2)
      expect(mocks.markSaved).toHaveBeenCalledWith('k-budget', DRIVE_ID)
    })
})

describe('Chat/OfficeOutputFile', () => {
  const file = {
    partIndex: 0,
    anchorId: 'office-output-m1-0',
    filename: 'budget.xlsx',
    format: 'xlsx' as const,
    links: {
      storageKey: 'k-budget',
      openUrl: '/files/k-budget',
      downloadUrl: '/files/k-budget?download=1',
    },
  }

  it('offers Download and Save to Google Drive, and no Preview without text',
    async () => {
      const wrapper = await mountSuspended(OfficeOutputFile, {
        props: {
          file,
          meta: {
            storageKey: 'k-budget',
            size: 10,
            textState: 'none',
            driveCopyId: null,
          },
        },
      })

      expect(wrapper.get('[data-testid="office-output-card-download"]')
        .attributes('href')).toBe('/files/k-budget?download=1')
      expect(wrapper.find('[data-testid="save-to-google-drive"]').exists())
        .toBe(true)
      expect(wrapper.find('[data-testid="office-output-card-preview"]')
        .exists()).toBe(false)
    })

  it('switches to "Open in Google Sheets" once the file has a Drive copy',
    async () => {
      mocks.saved['k-budget'] = {
        link: `https://drive.google.com/open?id=${DRIVE_ID}`,
        driveFileId: DRIVE_ID,
      }

      const wrapper = await mountSuspended(OfficeOutputFile, {
        props: { file },
      })

      expect(wrapper.find('[data-testid="save-to-google-drive"]').exists())
        .toBe(false)
      expect(wrapper.get('[data-testid="save-to-google-drive-open"]').text())
        .toBe('Open in Google Sheets')
    })

  it('opens the text preview in the side panel', async () => {
    const wrapper = await mountSuspended(OfficeOutputFile, {
      props: {
        file,
        meta: {
          storageKey: 'k-budget',
          size: 10,
          textState: 'pending',
          driveCopyId: null,
        },
      },
    })

    await wrapper.get('[data-testid="office-output-card-preview"]')
      .trigger('click')

    expect(useSidePanel().viewKey.value).toBe('office-output:k-budget')
  })
})
