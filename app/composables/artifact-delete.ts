import { parseError } from 'evlog'
import { isArtifactVersionDeletedCode } from '~/composables/artifacts'

export const ARTIFACT_DELETE_CONSEQUENCES
  = 'All versions are deleted, active share links stop working and viewers\' '
    + 'saved progress is removed. The chat message keeps a "deleted artifact" '
    + 'placeholder. This cannot be undone.'

const DELETE_ACTION = 'Delete'
const ALREADY_DELETED_STATUS = 404

export function describePinnedLinks(count: number): string {
  return count === 1
    ? 'A public link is pinned to this version and stops working.'
    : `${count} public links are pinned to this version and stop working.`
}

export function reportArtifactDeleteResult(
  deletedCount: number,
  heldCount: number,
) {
  if (deletedCount) {
    useSuccessMessage(
      deletedCount === 1
        ? 'Artifact deleted'
        : `${deletedCount} artifacts deleted`,
    )
  }

  if (heldCount) {
    useWarningMessage(
      heldCount === 1
        ? 'One artifact could not be deleted'
        : `${heldCount} artifacts could not be deleted`,
      'They are on hold after a report and stay until the hold ends.',
    )
  }
}

/**
 * Deletes the artifact open in the side panel through the same bulk route as
 * History → Artifacts and MCP `delete_artifacts`, then closes the panel when
 * it still shows that artifact, marks every card of it as deleted and tells
 * the chat context and the library list to drop it. An artifact that is gone
 * already (404) counts as deleted.
 *
 * Both actions start from a menu row with the 5-second countdown, so a dialog
 * opens only when there is something new to read: public links that stop
 * working or saved progress that goes too.
 */
export function useArtifactDelete() {
  const nuxtApp = useNuxtApp()
  const panel = useArtifactPanel()

  const isDeleting = shallowRef<boolean>(false)

  async function requestDelete(artifactId: string): Promise<boolean> {
    try {
      const response = await $fetch('/api/v1/artifacts/delete/bulk', {
        method: 'POST',
        body: { ids: [artifactId] },
      })

      reportArtifactDeleteResult(
        response.deletedIds.length,
        response.heldIds.length,
      )

      return response.deletedIds.includes(artifactId)
    } catch (exception) {
      const parsedException = parseError(exception)

      if (parsedException.status === ALREADY_DELETED_STATUS) {
        return true
      }

      useErrorMessage(
        parsedException.message || 'Failed to delete the artifact',
        parsedException.why,
      )

      return false
    }
  }

  async function requestVersionDelete(
    artifactId: string,
    version: number,
  ): Promise<{ currentVersion: number | null } | null> {
    try {
      const response = await $fetch(
        `/api/v1/artifacts/${artifactId}/versions/${version}`,
        { method: 'DELETE' },
      )

      useSuccessMessage(`Version ${version} deleted`)

      return { currentVersion: response.currentVersion }
    } catch (exception) {
      const parsedException = parseError(exception)

      if (isArtifactVersionDeletedCode(parsedException.code)) {
        return { currentVersion: null }
      }

      useErrorMessage(
        parsedException.message || 'Failed to delete the version',
        parsedException.why,
      )

      return null
    }
  }

  /**
   * Deletes one version and keeps the artifact. The panel moves to the
   * version that is current now, and cards of the deleted version say so.
   */
  async function deleteVersion(input: {
    artifactId: string
    version: number
    title: string
    fallbackVersion: number | null
    pinnedLinkCount: number
  }): Promise<boolean> {
    if (isDeleting.value) {
      return false
    }

    isDeleting.value = true

    const { artifactId, version } = input
    let result: { currentVersion: number | null } | null

    try {
      if (input.pinnedLinkCount > 0) {
        const confirmation = await useConfirm({
          text: `Delete version ${version} of "${input.title}"?`,
          subtitle: `${describePinnedLinks(input.pinnedLinkCount)} `
            + 'This cannot be undone.',
          alert: true,
          actions: [DELETE_ACTION],
        })

        if (!confirmation) {
          return false
        }
      }

      result = await requestVersionDelete(artifactId, version)
    } finally {
      isDeleting.value = false
    }

    if (!result) {
      return false
    }

    const currentVersion = result.currentVersion ?? input.fallbackVersion

    panel.markVersionsDeleted(artifactId, [version], currentVersion)

    if (
      currentVersion !== null
      && panel.state.value?.artifactId === artifactId
      && panel.state.value.version === version
    ) {
      panel.selectVersion(currentVersion)
    }

    await nuxtApp.callHook('chat:context-changed')
    await nuxtApp.callHook('artifacts:version-deleted', artifactId)

    return true
  }

  async function deleteArtifact(input: {
    artifactId: string
    title: string
    needsDialog: boolean
  }): Promise<boolean> {
    if (isDeleting.value) {
      return false
    }

    isDeleting.value = true

    try {
      const confirmation = !input.needsDialog || await useConfirm({
        text: `Delete "${input.title}"?`,
        subtitle: ARTIFACT_DELETE_CONSEQUENCES,
        alert: true,
        actions: [DELETE_ACTION],
      })

      if (!confirmation || !await requestDelete(input.artifactId)) {
        return false
      }
    } finally {
      isDeleting.value = false
    }

    if (panel.state.value?.artifactId === input.artifactId) {
      panel.close()
    }

    panel.markDeleted([input.artifactId])

    await nuxtApp.callHook('chat:context-changed')
    await nuxtApp.callHook('artifacts:deleted', [input.artifactId])

    return true
  }

  return { isDeleting, deleteArtifact, deleteVersion }
}
