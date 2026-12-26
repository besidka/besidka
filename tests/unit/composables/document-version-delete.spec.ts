import { mockNuxtImport } from '@nuxt/test-utils/runtime'
import { beforeEach, describe, expect, it, vi } from 'vitest'
import { useDocumentVersionDelete } from '../../../app/composables/document-version-delete'

const mocks = vi.hoisted(() => ({
  fetch: vi.fn(),
  open: vi.fn(),
  isShowing: vi.fn(() => true),
  success: vi.fn(),
  error: vi.fn(),
}))

mockNuxtImport('$fetch', () => mocks.fetch)
mockNuxtImport('useSuccessMessage', () => mocks.success)
mockNuxtImport('useErrorMessage', () => mocks.error)
mockNuxtImport('useDocumentPreview', () => {
  return () => ({ open: mocks.open, isShowing: mocks.isShowing })
})

const next = {
  documentId: 'doc_1',
  format: 'docx' as const,
  title: 'Plan',
}
const input = { documentId: 'doc_2', fileId: 'file 2', revision: 2, next }

describe('useDocumentVersionDelete', () => {
  const filesDeleted = vi.fn()
  const versionDeleted = vi.fn()

  beforeEach(() => {
    vi.resetAllMocks()
    mocks.isShowing.mockReturnValue(true)
    useNuxtApp().hook('files:deleted', filesDeleted)
    useNuxtApp().hook('documents:version-deleted', versionDeleted)
  })

  it('deletes only this version and opens the newest one left', async () => {
    mocks.fetch.mockResolvedValue(undefined)

    await expect(useDocumentVersionDelete().deleteDocumentVersion(input))
      .resolves.toBe(true)

    expect(mocks.fetch).toHaveBeenCalledWith('/api/v1/files/file%202', {
      method: 'DELETE',
    })
    expect(mocks.success).toHaveBeenCalledWith('Version 2 deleted')
    expect(mocks.open).toHaveBeenCalledWith(next)
    expect(filesDeleted).toHaveBeenCalledWith(['file 2'])
    expect(versionDeleted).toHaveBeenCalled()
  })

  it('leaves the panel alone when it shows something else by then',
    async () => {
      mocks.fetch.mockResolvedValue(undefined)
      mocks.isShowing.mockReturnValue(false)

      await useDocumentVersionDelete().deleteDocumentVersion(input)

      expect(mocks.open).not.toHaveBeenCalled()
      expect(filesDeleted).toHaveBeenCalled()
    })

  it('treats a file that is gone already as deleted', async () => {
    mocks.fetch.mockRejectedValue(Object.assign(new Error('Gone'), {
      status: 404,
      data: { message: 'File not found' },
    }))

    await expect(useDocumentVersionDelete().deleteDocumentVersion(input))
      .resolves.toBe(true)
    expect(mocks.open).toHaveBeenCalledWith(next)
  })

  it('shows the error and keeps the version open when it fails', async () => {
    mocks.fetch.mockRejectedValue(Object.assign(new Error('Conflict'), {
      status: 409,
      data: { message: 'Failed to delete file from storage.' },
    }))

    await expect(useDocumentVersionDelete().deleteDocumentVersion(input))
      .resolves.toBe(false)
    expect(mocks.error).toHaveBeenCalled()
    expect(mocks.open).not.toHaveBeenCalled()
    expect(filesDeleted).not.toHaveBeenCalled()
  })
})
