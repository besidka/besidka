import { parseError } from 'evlog'
import type { DocumentPreviewTarget } from '~/composables/document-preview'

const ALREADY_DELETED_STATUS = 404

/**
 * Deletes one version of a document from its preview: the version's file
 * goes for good, the other versions keep their files and numbers. The panel
 * moves to the newest version left, the cards and the Documents page read the
 * document again. A file that is gone already (404) counts as deleted.
 */
export function useDocumentVersionDelete() {
  const nuxtApp = useNuxtApp()
  const preview = useDocumentPreview()

  const isDeletingVersion = shallowRef<boolean>(false)

  async function requestDelete(
    fileId: string,
    revision: number,
  ): Promise<boolean> {
    try {
      await $fetch(`/api/v1/files/${encodeURIComponent(fileId)}`, {
        method: 'DELETE',
      })

      useSuccessMessage(`Version ${revision} deleted`)

      return true
    } catch (exception) {
      const parsedException = parseError(exception)

      if (parsedException.status === ALREADY_DELETED_STATUS) {
        return true
      }

      useErrorMessage(
        parsedException.message || 'Failed to delete the version',
        parsedException.why,
      )

      return false
    }
  }

  async function deleteDocumentVersion(input: {
    documentId: string
    fileId: string
    revision: number
    next: DocumentPreviewTarget
  }): Promise<boolean> {
    if (isDeletingVersion.value) {
      return false
    }

    isDeletingVersion.value = true

    let isDeleted: boolean

    try {
      isDeleted = await requestDelete(input.fileId, input.revision)
    } finally {
      isDeletingVersion.value = false
    }

    if (!isDeleted) {
      return false
    }

    if (preview.isShowing(input.documentId)) {
      preview.open(input.next)
    }

    await nuxtApp.callHook('files:deleted', [input.fileId])
    await nuxtApp.callHook('documents:version-deleted')
    await nuxtApp.callHook('chat:context-changed')

    return true
  }

  return { isDeletingVersion, deleteDocumentVersion }
}
