<template>
  <UiBubble
    class="mb-4 !block bg-base-100 dark:bg-base-100/10 shadow-none"
    role="region"
    :aria-labelledby="headingId"
    data-testid="knowledge-panel"
  >
    <div class="min-w-0">
      <h2
        :id="headingId"
        class="text-sm font-semibold"
      >
        Project knowledge
      </h2>
      <p class="mt-1 text-sm opacity-70">
        {{ canEdit || isInitialLoading
          ? 'Files and notes Besidka reads in this project\'s chats.'
          : 'Files and notes Besidka reads in your chats in this project. '
            + 'People who can edit the project add them.' }}
      </p>
    </div>

    <div
      v-if="isInitialLoading"
      class="mt-4 grid gap-3"
      data-testid="knowledge-skeleton"
    >
      <div class="skeleton skeleton--default h-4 w-1/2" />
      <div class="skeleton skeleton--default h-2 w-full" />
      <div class="skeleton skeleton--default h-20 w-full" />
    </div>
    <div
      v-else-if="loadError"
      role="alert"
      class="alert alert-soft alert-error mt-4 !items-start"
      data-testid="knowledge-error"
    >
      <Icon
        name="lucide:circle-alert"
        size="20"
        class="mt-0.5 shrink-0"
      />
      <div class="grid min-w-0 flex-1 gap-1">
        <p class="break-words font-bold">
          {{ loadError.message || 'Failed to load project knowledge' }}
        </p>
        <p
          v-if="loadError.why"
          class="break-words text-sm"
        >
          {{ loadError.why }}
        </p>
      </div>
      <button
        type="button"
        class="btn btn-sm hitslop"
        data-testid="knowledge-retry"
        @click="knowledge.refresh()"
      >
        Try again
      </button>
    </div>
    <div
      v-else
      class="mt-4 grid gap-4"
    >
      <template v-if="hasItems">
        <ProjectsKnowledgeCapacityMeter
          :items="knowledge.items.value"
          :totals="knowledge.totals.value"
          :mode="knowledge.mode.value"
          :model="modelContext"
          :storage-total-bytes="storageStats?.total ?? null"
          :account-items="knowledge.accountItems.value"
          :organization-storage="knowledge.organizationStorage.value"
          :is-ready="isMounted"
        />
        <ProjectsKnowledgeModeSelector
          :model-value="knowledge.mode.value"
          :is-read-only="!canEdit"
          @select="onModeSelect"
        />
        <ProfileMemoryCacheInfo
          :knowledge-tokens="cacheTokens"
          :storage-key="projectId"
          :show-memory-index="false"
          collapsed-after-first-view
        />
      </template>

      <div
        v-if="canEdit"
        class="flex flex-wrap items-center gap-2 pointer-coarse:gap-y-4"
      >
        <ProjectsKnowledgeMenu
          label="Add files"
          menu-label="Add files"
          icon-name="lucide:plus"
          trigger-class="btn-primary"
          trigger-test-id="knowledge-add-files"
        >
          <li>
            <button
              type="button"
              :disabled="upload.isBusy.value"
              data-testid="knowledge-upload-files"
              @click="openFilePicker"
            >
              <Icon
                name="lucide:upload"
                size="16"
              />
              Upload files
            </button>
          </li>
          <li>
            <button
              type="button"
              :disabled="upload.isBusy.value"
              data-testid="knowledge-from-library"
              @click="isLibraryOpen = true"
            >
              <Icon
                name="lucide:library"
                size="16"
              />
              From my library
            </button>
          </li>
        </ProjectsKnowledgeMenu>
        <UiButton
          size="sm"
          normal-case
          mode="neutral"
          outline
          icon-name="lucide:notebook-pen"
          text="New note"
          class="hitslop"
          data-testid="knowledge-new-note"
          @click="openNewNote"
        />
        <div class="hidden sm:contents">
          <button
            type="button"
            class="
              btn btn-sm normal-case btn-ghost btn-ghost-legacy hitslop
            "
            :disabled="upload.isBusy.value"
            data-testid="knowledge-add-folder"
            @click="openFolderPicker"
          >
            <Icon
              name="lucide:folder-plus"
              size="16"
            />
            Add folder
          </button>
          <button
            v-if="canPickDirectory"
            type="button"
            class="
              btn btn-sm normal-case btn-ghost btn-ghost-legacy hitslop
            "
            :disabled="upload.isBusy.value || isReadingFolder"
            data-testid="knowledge-sync-folder"
            @click="pickSyncedFolder"
          >
            <span
              v-if="isReadingFolder"
              class="loading loading-spinner loading-xs"
            />
            <Icon
              v-else
              name="lucide:folder-sync"
              size="16"
            />
            Sync with a folder
          </button>
        </div>
        <ProjectsKnowledgeMenu
          class="sm:hidden"
          label="More"
          menu-label="More knowledge actions"
          icon-name="lucide:ellipsis"
          trigger-test-id="knowledge-more-trigger"
        >
          <li>
            <button
              type="button"
              :disabled="upload.isBusy.value"
              data-testid="knowledge-add-folder-menu"
              @click="openFolderPicker"
            >
              <Icon
                name="lucide:folder-plus"
                size="16"
              />
              Add folder
            </button>
          </li>
          <li v-if="canPickDirectory">
            <button
              type="button"
              :disabled="upload.isBusy.value || isReadingFolder"
              data-testid="knowledge-sync-folder-menu"
              @click="pickSyncedFolder"
            >
              <Icon
                name="lucide:folder-sync"
                size="16"
              />
              Sync with a folder
            </button>
          </li>
        </ProjectsKnowledgeMenu>
      </div>

      <div
        v-if="isUploadRunningInBackground"
        role="status"
        class="
          alert alert-soft alert-info flex flex-wrap items-center
          justify-between gap-2
        "
        data-testid="knowledge-upload-banner"
      >
        <span>
          Adding files: {{ upload.progress.value.done }}
          of {{ upload.progress.value.total }}
        </span>
        <button
          type="button"
          class="btn btn-sm hitslop"
          data-testid="knowledge-upload-show"
          @click="isUploadSheetOpen = true"
        >
          Show progress
        </button>
      </div>

      <div
        v-if="reading.run.value && !isReadingShown"
        role="status"
        class="
          alert alert-soft flex flex-wrap items-center justify-between gap-2
        "
        :class="reading.isWorking.value ? 'alert-info' : 'alert-warning'"
        data-testid="knowledge-reading-banner"
      >
        <span class="min-w-0 break-words">{{ readingBannerText }}</span>
        <button
          type="button"
          class="btn btn-sm hitslop"
          data-testid="knowledge-reading-show"
          @click="showReading"
        >
          {{ reading.isWorking.value ? 'Show progress' : 'Show' }}
        </button>
      </div>

      <p
        v-if="!hasItems && preparingRows.length === 0"
        class="rounded-box bg-base-200/60 px-4 py-3 text-sm opacity-70"
        data-testid="knowledge-empty"
      >
        {{ canEdit
          ? 'No knowledge yet. Add files, a folder or a note.'
          : 'No knowledge yet.' }}
      </p>
      <ProjectsKnowledgeItemList
        v-else
        :items="knowledge.items.value"
        :token-model="isMounted ? modelContext : null"
        :folder-names="folders.names.value"
        :preparing-rows="preparingRows"
        :syncable-folder-ids="syncableFolderIds"
        :syncing-folder-id="syncingFolderId"
        :removing-id="removingId"
        :pinning-id="pinningId"
        :unsent-reasons="unsentReasons"
        :is-read-only="!canEdit"
        :holds-files="holdsFiles"
        @edit="openItem"
        @remove="removeItem"
        @toggle-include="toggleAlwaysInclude"
        @sync="syncFolder"
      />
    </div>

    <input
      ref="fileInput"
      type="file"
      multiple
      class="hidden"
      tabindex="-1"
      aria-hidden="true"
      :accept="acceptAttribute"
      data-testid="knowledge-file-input"
      @change="onFilesChosen"
    >
    <input
      ref="folderInput"
      type="file"
      multiple
      webkitdirectory
      class="hidden"
      tabindex="-1"
      aria-hidden="true"
      data-testid="knowledge-folder-input"
      @change="onFolderChosen"
    >

    <LazyProjectsKnowledgeUploadSheet
      v-model:open="isUploadSheetOpen"
      :phase="upload.phase.value"
      :plan="upload.plan.value"
      :sync-summary="upload.syncSummary.value"
      :sync-result="upload.syncResult.value"
      :was-canceled="upload.wasCanceled.value"
      :entries="upload.entries.value"
      :progress="upload.progress.value"
      :error="upload.error.value"
      :can-retry-commit="upload.canRetryCommit.value"
      :cleanup-failures="upload.cleanupFailures.value"
      @start="upload.start()"
      @cancel="onUploadCancel"
      @retry="upload.retryFailed()"
      @retry-commit="upload.retryCommit()"
    />
    <LazyProjectsKnowledgeNoteEditor
      v-model:open="isNoteEditorOpen"
      :item="selectedNote"
      :is-read-only="!canEdit"
      :create-note="knowledge.createNote"
      :update-note="knowledge.updateNote"
      :allow-item="knowledge.allowItem"
      :get-item-text="knowledge.getItemText"
    />
    <LazyProjectsKnowledgeItemEditSheet
      v-model:open="isItemSheetOpen"
      :item="selectedFile"
      :tokens="selectedFileTokens"
      :model-name="modelContext.name"
      :can-send-pdf="modelContext.acceptsPdf"
      :is-read-only="!canEdit"
      :holds-files="holdsFiles"
      :patch-item="knowledge.patchItem"
      :allow-item="knowledge.allowItem"
      :reading-model="readingModel"
      :reading-run="reading.run.value"
      :get-item-text="knowledge.getItemText"
      @remove="removeItem"
      @readd="replaceItemFile"
      @read="reading.start"
      @stop-reading="reading.stop"
      @resume-reading="reading.resume"
      @pick-reading-model="pickReadingModel"
      @save-reading="reading.save"
      @discard-reading="reading.discard"
    />
    <LazyProjectsKnowledgeLibraryPicker
      v-model:open="isLibraryOpen"
      :linked-file-ids="linkedFileIds"
      :is-copied="holdsFiles"
      @select="onLibrarySelect"
    />
  </UiBubble>
</template>

<script setup lang="ts">
import { parseError } from 'evlog'
import type {
  KnowledgeItem,
  KnowledgeMode,
} from '#shared/types/project-knowledge.d'
import {
  knowledgeDocumentExtensions,
  knowledgeImageExtensions,
  knowledgeTextExtensions,
} from '#shared/utils/project-knowledge-policy'
import type {
  KnowledgeLibraryFile,
  KnowledgePreparingRow,
  KnowledgeTextRoom,
} from '~/types/knowledge-ui.d'
import type {
  KnowledgeUploadPhase,
  KnowledgeUploadSource,
  ProjectKnowledgeError,
} from '~/types/project-knowledge.d'
import type { KnowledgeDirectoryEntries } from '~/utils/knowledge-folder'
import type { KnowledgePlanEntry } from '~/utils/knowledge-upload-plan'
import type { KnowledgeMeterState } from '~/utils/project-knowledge-ui'

interface PendingFolderSync {
  folderId: string
  name: string
  handle: FileSystemDirectoryHandle
  isNewFolder: boolean
}

interface DirectoryPickerWindow extends Window {
  showDirectoryPicker?: (
    options?: { mode?: 'read' | 'readwrite' },
  ) => Promise<FileSystemDirectoryHandle>
}

const props = defineProps<{
  projectId: string
}>()

const MAX_PREPARING_ROWS = 8
const GITIGNORE_FILE_NAME = '.gitignore'
const PREPARING_STATUSES = ['queued', 'extracting', 'uploading-original']
const CREATED_STATUSES = ['ready', 'no-text', 'flagged']
const UNAVAILABLE_FOLDER_ERRORS = [
  'NotFoundError',
  'NotAllowedError',
  'SecurityError',
]

const headingId = useId()
const acceptAttribute = [
  ...knowledgeTextExtensions,
  ...knowledgeDocumentExtensions,
  ...knowledgeImageExtensions,
].map(extension => `.${extension}`).join(',')

const projectIdRef = toRef(props, 'projectId')
const knowledge = useProjectKnowledge(projectIdRef)
const upload = useKnowledgeUpload(projectIdRef, knowledge)
const folders = useKnowledgeFolderMemory(projectIdRef)
const modelContext = useKnowledgeModelContext()
const {
  model: readingModel,
  pick: pickReadingModel,
} = useKnowledgeReadingModel()
const reading = useKnowledgeReading({
  projectId: projectIdRef,
  model: readingModel,
  getTextRoom,
  saveText: saveReadingText,
  onSaved: onReadingSaved,
})

onBeforeRouteLeave(confirmLeaveReading)
onBeforeRouteUpdate((to, from) => {
  return to.path === from.path || confirmLeaveReading()
})

const { selection } = useSelectedModelInfo()
const { data: storageStats, refresh: refreshOwnStorage } = await useLazyFetch(
  '/api/v1/storage',
  { server: false },
)
const documentVisibility = useDocumentVisibility()

/**
 * The user can make room for a paused run in another tab, for example by
 * deleting files or items there.
 */
watch(documentVisibility, (visibility) => {
  if (visibility === 'visible' && reading.run.value?.phase === 'paused') {
    knowledge.refresh()
    refreshOwnStorage()
  }
})

const fileInput = useTemplateRef<HTMLInputElement>('fileInput')
const folderInput = useTemplateRef<HTMLInputElement>('folderInput')

const isMounted = shallowRef<boolean>(false)
const canPickDirectory = shallowRef<boolean>(false)
const isUploadSheetOpen = shallowRef<boolean>(false)
const isNoteEditorOpen = shallowRef<boolean>(false)
const isItemSheetOpen = shallowRef<boolean>(false)
const isLibraryOpen = shallowRef<boolean>(false)
const isReadingFolder = shallowRef<boolean>(false)
const selectedItemId = shallowRef<string | null>(null)
const removingId = shallowRef<string | null>(null)
const pinningId = shallowRef<string | null>(null)
const syncingFolderId = shallowRef<string | null>(null)
const itemToReplace = shallowRef<KnowledgeItem | null>(null)
const replacingItemId = shallowRef<string | null>(null)
const pendingFolderSync = shallowRef<PendingFolderSync | null>(null)

const canEdit = computed<boolean>(() => knowledge.canEdit.value)

/** The project has the originals itself, for its organization. */
const holdsFiles = computed<boolean>(() => {
  return knowledge.organizationStorage.value !== null
})

const isInitialLoading = computed<boolean>(() => {
  return knowledge.pending.value && !knowledge.summary.value
})

const loadError = computed<ProjectKnowledgeError | null>(() => {
  if (!knowledge.error.value || knowledge.summary.value) {
    return null
  }

  return parseError(knowledge.error.value)
})

const hasItems = computed<boolean>(() => {
  return knowledge.items.value.length > 0
})

const selectedItem = computed<KnowledgeItem | null>(() => {
  return knowledge.items.value.find((item) => {
    return item.id === selectedItemId.value
  }) ?? null
})

const selectedNote = computed<KnowledgeItem | null>(() => {
  return selectedItem.value?.kind === 'note' ? selectedItem.value : null
})

const selectedFile = computed<KnowledgeItem | null>(() => {
  return selectedItem.value?.kind === 'file' ? selectedItem.value : null
})

const selectedFileTokens = computed<number | null>(() => {
  if (!selectedFile.value || !isMounted.value) {
    return null
  }

  return estimateKnowledgeItemTokens(selectedFile.value, modelContext.value)
})

const meterState = computed<KnowledgeMeterState | null>(() => {
  if (!isMounted.value) {
    return null
  }

  return computeKnowledgeMeter({
    totals: knowledge.totals.value,
    items: knowledge.items.value,
    mode: knowledge.mode.value,
    model: modelContext.value,
  })
})

const cacheTokens = computed<number | undefined>(() => {
  return meterState.value?.sentTokens || undefined
})

const unsentReasons = computed<Record<string, string>>(() => {
  const unsentItems = meterState.value?.unsentItems ?? []

  return Object.fromEntries(unsentItems.map((item) => {
    return [
      item.id,
      describeKnowledgeUnsentReason(item.reason, modelContext.value.name),
    ]
  }))
})

const preparingRows = computed<KnowledgePreparingRow[]>(() => {
  if (upload.phase.value !== 'running') {
    return []
  }

  return upload.entries.value
    .filter(entry => PREPARING_STATUSES.includes(entry.status))
    .slice(0, MAX_PREPARING_ROWS)
    .map((entry) => {
      return { key: entry.key, name: entry.relativePath ?? entry.name }
    })
})

const isUploadRunningInBackground = computed<boolean>(() => {
  return upload.phase.value === 'running' && !isUploadSheetOpen.value
})

const isReadingShown = computed<boolean>(() => {
  return isItemSheetOpen.value
    && selectedItemId.value === reading.run.value?.itemId
})

const readingBannerText = computed<string>(() => {
  const run = reading.run.value

  if (!run) {
    return ''
  }

  if (run.phase === 'paused') {
    return `${run.itemName} is not finished yet`
  }

  return run.kind === 'image' || run.totalPages === null
    ? `Reading ${run.itemName}`
    : `Reading ${run.itemName}: ${run.readPages} of ${run.totalPages} pages`
})

const linkedFileIds = computed<string[]>(() => {
  return knowledge.items.value.flatMap((item) => {
    return item.fileId ? [item.fileId] : []
  })
})

const syncableFolderIds = computed<string[]>(() => {
  const folderId = folders.syncedFolderId.value

  if (!canPickDirectory.value || !folderId) {
    return []
  }

  const hasFolder = knowledge.items.value.some((item) => {
    return item.folderId === folderId
  })

  return hasFolder ? [folderId] : []
})

function generateFolderId(): string {
  return crypto.randomUUID().replaceAll('-', '')
}

function reportFailure(title: string, parsed: ProjectKnowledgeError) {
  useErrorMessage(
    parsed.message || title,
    describeKnowledgeFailureDetails(parsed),
  )
}

async function startUpload(
  sources: KnowledgeUploadSource[],
  options: { folderId?: string, gitignoreText?: string } = {},
) {
  isUploadSheetOpen.value = true

  await upload.prepare(sources, options)
}

function openFilePicker() {
  itemToReplace.value = null
  fileInput.value?.click()
}

function openFolderPicker() {
  folderInput.value?.click()
}

function replaceItemFile(item: KnowledgeItem) {
  isItemSheetOpen.value = false
  itemToReplace.value = item
  fileInput.value?.click()
}

function openNewNote() {
  selectedItemId.value = null
  isNoteEditorOpen.value = true
}

function openItem(item: KnowledgeItem) {
  selectedItemId.value = item.id

  if (item.kind === 'note') {
    isNoteEditorOpen.value = true

    return
  }

  isItemSheetOpen.value = true
}

function showReading() {
  selectedItemId.value = reading.run.value?.itemId ?? null
  isItemSheetOpen.value = selectedItemId.value !== null
}

async function confirmLeaveReading(): Promise<boolean> {
  const run = reading.run.value

  if (!run) {
    return true
  }

  const result = await useConfirm({
    text: 'Leave without saving?',
    subtitle: `The model is not done with ${run.itemName}. The pages it `
      + 'read are lost when you leave, and reading them again costs again.',
    alert: true,
    actions: ['Leave'],
    labelDecline: 'Stay',
  })

  return Boolean(result)
}

async function refreshStorage() {
  await (holdsFiles.value ? knowledge.refresh() : refreshOwnStorage())
}

function getTextRoom(itemId: string): KnowledgeTextRoom {
  const organizationStorage = knowledge.organizationStorage.value

  return getKnowledgeTextRoom({
    itemId,
    items: knowledge.items.value,
    projectTextBytes: knowledge.totals.value.textBytes,
    storage: organizationStorage
      ? {
        used: organizationStorage.usedBytes,
        total: organizationStorage.totalBytes,
      }
      : storageStats.value ?? null,
  })
}

async function saveReadingText(itemId: string, text: string) {
  const outcome = await knowledge.saveReadText(itemId, text)

  if (!outcome.ok) {
    refreshStorage()
  }

  return outcome
}

function onReadingSaved(item: KnowledgeItem) {
  refreshStorage()

  if (item.extractStatus === 'flagged') {
    useInfoMessage(
      'Text saved, review it',
      `${getKnowledgeItemName(item)} may hold a prompt injection. Besidka `
      + 'leaves it out of your chats until you allow it.',
    )

    return
  }

  useInfoMessage(
    'Text saved',
    `Your chats can now use the text of ${getKnowledgeItemName(item)}.`,
  )
}

async function onFilesChosen(event: Event) {
  const input = event.target as HTMLInputElement
  const files = Array.from(input.files ?? [])

  input.value = ''

  if (files.length === 0) {
    return
  }

  const replacement = itemToReplace.value

  itemToReplace.value = null

  if (replacement && upload.isBusy.value) {
    useInfoMessage(
      'Please wait',
      'Another upload is still running. Try replacing the file again '
      + 'when it finishes.',
    )

    return
  }

  replacingItemId.value = replacement?.id ?? null

  await startUpload(files.map((file) => {
    return { file, relativePath: null }
  }))
}

async function readGitignoreText(
  entries: KnowledgePlanEntry[],
): Promise<string> {
  const gitignoreEntry = entries.find((entry) => {
    return entry.relativePath === GITIGNORE_FILE_NAME
  })

  return gitignoreEntry ? await gitignoreEntry.file.text() : ''
}

async function onFolderChosen(event: Event) {
  const input = event.target as HTMLInputElement
  const files = Array.from(input.files ?? [])

  input.value = ''

  if (files.length === 0) {
    return
  }

  const { rootName, entries } = entriesFromFileList(files)
  const folderId = generateFolderId()

  folders.remember(folderId, rootName ?? 'Folder')

  await startUpload(entries, {
    folderId,
    gitignoreText: await readGitignoreText(entries),
  })
}

function hasFolderItems(folderId: string): boolean {
  return knowledge.items.value.some(item => item.folderId === folderId)
}

function findReusableFolderId(rootName: string): string | null {
  const syncedFolderId = folders.syncedFolderId.value
  const candidateIds = Object.keys(folders.names.value).filter((folderId) => {
    return folders.names.value[folderId] === rootName
      && hasFolderItems(folderId)
  })

  if (syncedFolderId && candidateIds.includes(syncedFolderId)) {
    return syncedFolderId
  }

  return candidateIds[0] ?? null
}

function isFolderUnavailable(exception: unknown): boolean {
  return exception instanceof DOMException
    && UNAVAILABLE_FOLDER_ERRORS.includes(exception.name)
}

async function runFolderSync(
  folderId: string,
  folderRead: Pick<
    KnowledgeDirectoryEntries,
    'entries' | 'gitignoreText' | 'truncated'
  >,
) {
  const existing = knowledge.items.value.flatMap((item) => {
    if (item.folderId !== folderId || !item.relativePath) {
      return []
    }

    return [{
      id: item.id,
      relativePath: item.relativePath,
      contentHash: item.contentHash ?? '',
      folderId: item.folderId,
    }]
  })

  isUploadSheetOpen.value = true

  await upload.syncFolder({
    folderId,
    incoming: folderRead.entries,
    existing,
    walkedPaths: collectWalkedPaths(folderRead.entries),
    truncated: folderRead.truncated,
    gitignoreText: folderRead.gitignoreText,
  })
}

async function pickSyncedFolder() {
  const directoryWindow = window as DirectoryPickerWindow

  if (!directoryWindow.showDirectoryPicker) {
    return
  }

  isReadingFolder.value = true

  try {
    const handle = await directoryWindow.showDirectoryPicker({ mode: 'read' })
    const folderRead = await readDirectoryHandleEntries(handle)
    const reusableFolderId = findReusableFolderId(folderRead.rootName)

    isReadingFolder.value = false

    if (reusableFolderId) {
      pendingFolderSync.value = {
        folderId: reusableFolderId,
        name: folderRead.rootName,
        handle,
        isNewFolder: false,
      }

      await runFolderSync(reusableFolderId, folderRead)

      return
    }

    const folderId = generateFolderId()

    pendingFolderSync.value = {
      folderId,
      name: folderRead.rootName,
      handle,
      isNewFolder: true,
    }

    await startUpload(folderRead.entries, {
      folderId,
      gitignoreText: folderRead.gitignoreText,
    })
  } catch (exception) {
    if (exception instanceof DOMException && exception.name === 'AbortError') {
      return
    }

    reportFailure('Failed to read the folder', parseError(exception))
  } finally {
    isReadingFolder.value = false
  }
}

async function syncFolder(folderId: string) {
  syncingFolderId.value = folderId

  try {
    const handle = await loadKnowledgeDirectoryHandle(props.projectId)

    if (!handle) {
      await folders.forgetSync()
      useInfoMessage(
        'Choose the folder again',
        'Besidka no longer has access to it. Use "Sync with a folder".',
      )

      return
    }

    await runFolderSync(folderId, await readDirectoryHandleEntries(handle))
  } catch (exception) {
    if (isFolderUnavailable(exception)) {
      await folders.forgetSync()
      useInfoMessage(
        'Choose the folder again',
        'Besidka could not open it. It may have moved or been deleted. '
        + 'Use "Sync with a folder".',
      )

      return
    }

    reportFailure('Failed to sync the folder', parseError(exception))
  } finally {
    syncingFolderId.value = null
  }
}

async function onLibrarySelect(files: KnowledgeLibraryFile[]) {
  const selectableFiles = files.filter((file, index) => {
    return files.findIndex(other => other.id === file.id) === index
      && !linkedFileIds.value.includes(file.id)
  })
  const skippedCount = files.length - selectableFiles.length

  if (skippedCount > 0) {
    const isSingle = skippedCount === 1

    useInfoMessage(
      'Already in this project',
      `${skippedCount} selected ${isSingle ? 'file was' : 'files were'} `
      + `already added, so ${isSingle ? 'it was' : 'they were'} skipped.`,
    )
  }

  const sources: KnowledgeUploadSource[] = []

  for (const file of selectableFiles) {
    try {
      const blob = await $fetch<Blob>(
        `/files/${encodeURIComponent(file.storageKey)}`,
        { responseType: 'blob' },
      )

      sources.push({
        file: new File([blob], file.name, { type: file.type }),
        relativePath: null,
        fileId: file.id,
      })
    } catch (exception) {
      reportFailure(`Could not read ${file.name}`, parseError(exception))
    }
  }

  if (sources.length === 0) {
    return
  }

  await startUpload(sources)
}

async function onModeSelect(mode: KnowledgeMode) {
  const outcome = await knowledge.setMode(mode)

  if (!outcome.ok) {
    reportFailure('Failed to change the mode', outcome.parsed)
  }
}

async function removeItem(item: KnowledgeItem) {
  removingId.value = item.id

  const outcome = await knowledge.removeItem(item.id)

  removingId.value = null

  const isOnlyCopy = isKnowledgeItemOnlyCopy(item, holdsFiles.value)
  const itemNoun = item.kind === 'note' ? 'note' : 'file'

  if (!outcome.ok) {
    reportFailure(
      `Failed to ${isOnlyCopy ? 'delete' : 'remove'} the ${itemNoun}`,
      outcome.parsed,
    )

    return
  }

  if (reading.run.value?.itemId === item.id) {
    reading.discard()
  }

  if (selectedItemId.value === item.id) {
    isItemSheetOpen.value = false
    isNoteEditorOpen.value = false
  }

  useInfoMessage(
    isOnlyCopy ? 'Deleted' : 'Removed',
    isOnlyCopy
      ? `${itemNoun === 'note' ? 'Note' : 'File'} deleted.`
      : 'File removed from this project.',
  )
  refreshStorage()
}

async function toggleAlwaysInclude(item: KnowledgeItem) {
  const pinned = !item.pinned

  pinningId.value = item.id

  const outcome = await knowledge.patchItem(item.id, { pinned })

  pinningId.value = null

  if (!outcome.ok) {
    reportFailure('Failed to change the item', outcome.parsed)

    return
  }

  if (!pinned) {
    useInfoMessage(
      'No longer always included',
      'It follows the setting of the project again.',
    )

    return
  }

  const unsentReason = unsentReasons.value[item.id]

  if (unsentReason) {
    useInfoMessage('Always included, but not sent now', unsentReason)

    return
  }

  useInfoMessage(
    'Always included',
    'Every message in this project now carries its full content.',
  )
}

function onUploadCancel() {
  if (upload.phase.value === 'running') {
    upload.cancel()

    return
  }

  isUploadSheetOpen.value = false
  upload.reset()
}

function describeFinishedUpload(): string {
  const entries = upload.entries.value
  const added = entries.filter((entry) => {
    return CREATED_STATUSES.includes(entry.status)
  }).length
  const failed = entries.filter(entry => entry.status === 'failed').length
  const addedText = `${added} ${added === 1 ? 'file' : 'files'} added`

  return failed > 0 ? `${addedText}, ${failed} failed.` : `${addedText}.`
}

async function settleReplacement(phase: KnowledgeUploadPhase) {
  const previousItemId = replacingItemId.value

  if (!previousItemId) {
    return
  }

  const statuses = upload.entries.value.map(entry => entry.status)
  const isReplacementCreated = statuses.some((status) => {
    return CREATED_STATUSES.includes(status)
  })

  if (isReplacementCreated) {
    replacingItemId.value = null

    const previousItem = knowledge.items.value.find((item) => {
      return item.id === previousItemId
    })

    if (!previousItem) {
      return
    }

    const outcome = await knowledge.removeItem(previousItemId)

    if (!outcome.ok) {
      reportFailure(
        `Failed to ${
          isKnowledgeItemOnlyCopy(previousItem, holdsFiles.value)
            ? 'delete'
            : 'remove'
        } the previous file`,
        outcome.parsed,
      )
    }

    return
  }

  if (statuses.includes('skipped-duplicate')) {
    replacingItemId.value = null
    useInfoMessage(
      'Already added',
      'The new file is already in this project, so the previous one was kept.',
    )

    return
  }

  if (phase === 'done') {
    replacingItemId.value = null
  }
}

async function persistFolderSync(phase: KnowledgeUploadPhase) {
  const pending = pendingFolderSync.value

  if (!pending || phase !== 'done' || upload.wasCanceled.value) {
    return
  }

  const hasCreatedEntries = upload.entries.value.some((entry) => {
    return CREATED_STATUSES.includes(entry.status)
  })

  if (pending.isNewFolder && !hasCreatedEntries) {
    return
  }

  pendingFolderSync.value = null

  await saveKnowledgeDirectoryHandle(props.projectId, pending.handle)
  folders.remember(pending.folderId, pending.name, { isSynced: true })
}

watch(() => upload.phase.value, async (phase, previousPhase) => {
  if (phase === 'idle') {
    replacingItemId.value = null
    pendingFolderSync.value = null

    return
  }

  const isFinishedRun = previousPhase === 'running'
    || (previousPhase === 'error' && phase === 'done')

  if (!isFinishedRun || (phase !== 'done' && phase !== 'error')) {
    return
  }

  await settleReplacement(phase)
  await persistFolderSync(phase)
  refreshStorage()

  if (isUploadSheetOpen.value) {
    return
  }

  if (phase === 'error' && upload.error.value) {
    useErrorMessage(
      upload.error.value.message,
      describeKnowledgeFailureDetails(upload.error.value),
    )
  } else {
    useInfoMessage('Knowledge updated', describeFinishedUpload())
  }

  upload.reset()
})

watch(isUploadSheetOpen, (isOpen) => {
  if (isOpen || upload.phase.value === 'running') {
    return
  }

  upload.reset()
})

watch(isNoteEditorOpen, (isOpen) => {
  if (!isOpen) {
    refreshStorage()
  }
})

watchPostEffect(() => {
  const current = selection.value

  if (!isMounted.value || current.source !== 'gateway') {
    return
  }

  hydrateGatewayCatalog(current.gatewayId)
})

onMounted(() => {
  canPickDirectory.value = supportsDirectoryPicker()
  isMounted.value = true
})
</script>
