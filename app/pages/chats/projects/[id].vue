<template>
  <HistoryPageShell active-tab="projects">
    <template #title>
      {{ project?.name || 'Project' }}
    </template>
    <template #subtitle>
      <div
        v-if="project?.pinnedAt || project?.archivedAt || isShared"
        class="flex justify-center gap-2"
      >
        <span v-if="project?.pinnedAt" class="badge badge-ghost badge-sm">
          Pinned
        </span>
        <span v-if="project?.archivedAt" class="badge badge-ghost badge-sm">
          Archived
        </span>
        <span v-if="isShared" class="badge badge-ghost badge-sm">
          Shared
        </span>
      </div>
    </template>

    <template #toolbar>
      <div class="join flex justify-end">
        <NuxtLink
          :to="newChatInProjectUrl"
          class="btn btn-primary btn-sm join-item"
        >
          <Icon name="lucide:plus" size="14" />
          New chat in project
        </NuxtLink>
        <ProjectsActionsDropdown
          v-if="project"
          :project="project"
          @pin="onToggleProjectPin"
          @rename="openRenameModal"
          @archive="onToggleProjectArchive"
          @delete="onDeleteProject"
        >
          <summary
            class="btn btn-primary btn-sm btn-circle join-item hitslop before:left-0 before:translate-x-0"
            aria-label="Project actions"
          >
            <Icon name="lucide:ellipsis" size="16" />
          </summary>
        </ProjectsActionsDropdown>
      </div>
    </template>

    <ProjectsInstructionsCard
      v-model="projectInstructionsDraft"
      :is-loading="isLoadingProjectDetails"
      :is-saving="isSavingProjectInstructions"
      :has-instructions="hasProjectInstructions"
      :is-dirty="isProjectInstructionsDirty"
      :is-read-only="!canEditProject"
      :updated-at="isShared ? instructionsUpdatedAt : null"
      :updated-by-name="instructionsUpdatedByName"
      :conflict="instructionsConflict"
      @save="saveProjectInstructions"
      @take-theirs="takeTheirInstructions"
      @keep-mine="keepMyInstructions"
    />

    <ProjectsSharingCard
      v-if="project?.organizationId"
      :key="`${project.id}:${project.role}`"
      :project-id="project.id"
      :project-name="project.name"
      @changed="onSharingChanged"
      @left="onProjectLeft"
    />

    <ProjectsSkillsCard
      v-if="isProjectOwner && projectId && skillsFeature.active"
      :project-id="projectId"
    />

    <ProjectsKnowledgePanel
      v-if="projectId && project"
      :key="`${projectId}:${project.role}`"
      :project-id="projectId"
    />

    <ProjectsSharedMemoryCard
      v-if="project?.organizationId"
      :key="`shared-memory:${project.id}:${project.role}`"
      ref="sharedMemoryCardRef"
      :project-id="project.id"
      :project-name="project.name"
      :is-shared="isShared"
      :notes="myNotes"
    />

    <ProjectsMemoryCard
      :project-id="projectId"
      :card="memoryCard ?? null"
      :is-shared="isShared"
      :can-add-to-project="canAddToSharedMemory"
      :is-refreshing="isRefreshingProjectMemory"
      :is-toggling="isTogglingProjectMemory"
      :is-saving-account-memory="isSavingAccountMemory"
      :is-saving-auto-update="isSavingAutoUpdate"
      @refresh="refreshProjectMemory"
      @toggle="toggleProjectMemory"
      @update-account-memory="saveAccountMemory"
      @update-auto-update="saveAutoUpdate"
      @changed="onMemoryEntriesChanged"
      @add-to-project="addNoteToSharedMemory"
    />

    <ProjectsItemsCard
      v-if="project?.organizationId"
      :key="`items:${project.id}:${project.role}`"
      :project-id="project.id"
    />

    <ProjectsSharedChatsCard
      v-if="project?.organizationId"
      :key="`shared-chats:${project.id}`"
      :project-id="project.id"
    />

    <HistoryChatSections
      :pinned="pinned"
      :chats="chats"
      :grouped-at="groupedAt"
      :is-loading-initial="isLoadingInitial && !hasCachedData"
      :is-selection-mode="false"
      :empty-state-mode="'project'"
      :empty-action-to="newChatInProjectUrl"
      empty-action-label="New chat"
      @pin="onPin"
      @rename="openRenameChatModal"
      @delete="onDeleteChat"
      @add-to-project="openProjectPicker"
      @remove-from-project="onRemoveFromProject"
      @cancel-sharing="onCancelSharing"
    />

    <div
      v-if="hasMore"
      ref="infiniteScrollRef"
      class="flex justify-center py-4"
    >
      <span
        v-if="isLoadingMore"
        class="loading loading-spinner loading-sm"
      />
    </div>
  </HistoryPageShell>

  <HistoryRenameModal
    ref="renameModalRef"
    @submit="onRenameChatSubmit"
  />

  <ProjectsNameModal
    ref="projectNameModalRef"
    :is-submitting="isProjectModalSubmitting"
    @submit="onProjectModalSubmit"
  />

  <LazyProjectsProjectPicker
    ref="projectPickerRef"
    @submit="onProjectPickerSubmit"
  />
</template>

<script setup lang="ts">
import { parseError } from 'evlog'
import type { MemoryEntry } from '#shared/types/memory.d'
import type { Project } from '#shared/types/projects.d'
import type { HistoryChat } from '#shared/types/history.d'
import type { ProjectAutoUpdate } from '#shared/utils/project-memory-auto-update'
import {
  PROJECT_INSTRUCTIONS_CHANGED_CODE,
  hasProjectRole,
} from '#shared/utils/project-sharing'
import type { ProjectInstructionsConflict } from '~/types/projects.d'

definePageMeta({
  auth: {
    only: 'user',
  },
})

const route = useRoute('chats-projects-id')
const nuxtApp = useNuxtApp()
const skillsFeature = useFeature('skills')
const projectId = computed(() => route.params.id)
const groupedAt = useState<string>('project-chats:grouped-at', () => {
  return new Date().toISOString()
})

const {
  project,
  pinned,
  chats,
  hasMore,
  hasCachedData,
  isLoadingInitial,
  isLoadingMore,
  prime,
  hydrateAndRefresh,
  loadMore,
  removeChat,
  renameChat,
  moveChat,
  setChatShared,
  togglePin,
  updateProject,
} = useProjectChats(projectId)

if (import.meta.server && !hasCachedData.value) {
  const requestFetch = useRequestFetch()
  const response = await requestFetch(`/api/v1/projects/${projectId.value}/chats`)

  prime(response)
}

const { followSpace, spaceId } = useSpace()

/**
 * Skills belong to the owner. Until the project is loaded, only one of the
 * personal space is surely the person's own.
 */
const isProjectOwner = computed<boolean>(() => {
  return project.value
    ? (project.value.role ?? 'owner') === 'owner'
    : !spaceId.value
})

const canEditProject = computed<boolean>(() => {
  return !project.value || hasProjectRole(project.value.role ?? 'owner', 'edit')
})

const isShared = computed<boolean>(() => Boolean(project.value?.audience))

/** The person's own notes, also in a project of somebody else (BES-824). */
const {
  data: memoryCard,
  refresh: refreshMemoryCard,
} = await useFetch(() => `/api/v1/projects/${projectId.value}/memory`)

const { isFeatureGroupOff } = useSpacePolicy()
const sharedMemoryCardRef = useTemplateRef<{
  addNote: (note: MemoryEntry) => void
  openPicker: () => void
}>('sharedMemoryCardRef')

const myNotes = computed<MemoryEntry[]>(() => {
  return (memoryCard.value?.groups ?? []).flatMap(group => group.entries)
})

const canAddToSharedMemory = computed<boolean>(() => {
  return isShared.value && canEditProject.value && !isFeatureGroupOff('memory')
})

function addNoteToSharedMemory(note: MemoryEntry) {
  sharedMemoryCardRef.value?.addNote(note)
}

/**
 * Sharing never shares the notes, so the person chooses what to add. Only
 * after the page knows that the project is shared.
 */
function offerToShareNotes() {
  if (myNotes.value.length && canAddToSharedMemory.value) {
    sharedMemoryCardRef.value?.openPicker()
  }
}

if (import.meta.client && !nuxtApp.isHydrating) {
  groupedAt.value = new Date().toISOString()
}

if (import.meta.server) {
  await followSpace(project.value?.organizationId)
} else {
  watch(() => project.value?.organizationId, (organizationId) => {
    followSpace(organizationId)
  }, { immediate: true })
}

useSeoMeta({
  title: () => project.value?.name || 'Project',
})

const infiniteScrollRef = shallowRef<HTMLElement | null>(null)

const newChatInProjectUrl = computed(() => {
  return `/chats/new?projectId=${projectId.value}`
})

interface RenameModalInstance {
  open: (chat: HistoryChat) => void
  close: () => void
}

interface ProjectNameModalInstance {
  openRename: (project: Project) => void
  close: () => void
}

interface ProjectPickerInstance {
  open: (chat: HistoryChat) => void
  close: () => void
}

type ProjectDetails = Pick<
  Project,
  'id'
  | 'name'
  | 'instructions'
  | 'instructionsVersion'
  | 'instructionsUpdatedAt'
  | 'instructionsUpdatedByName'
>

const renameModalRef = shallowRef<RenameModalInstance | null>(null)
const projectNameModalRef = shallowRef<ProjectNameModalInstance | null>(null)
const projectPickerRef = shallowRef<ProjectPickerInstance | null>(null)
const isProjectModalSubmitting = shallowRef<boolean>(false)
const isLoadingProjectDetails = shallowRef<boolean>(false)
const isSavingProjectInstructions = shallowRef<boolean>(false)
const isRefreshingProjectMemory = shallowRef<boolean>(false)
const initialProjectDetails = project.value
const isTogglingProjectMemory = shallowRef<boolean>(false)
const isSavingAccountMemory = shallowRef<boolean>(false)
const isSavingAutoUpdate = shallowRef<boolean>(false)
const projectInstructions = shallowRef<string | null>(
  initialProjectDetails?.instructions ?? null,
)
const projectInstructionsDraft = shallowRef<string>(
  initialProjectDetails?.instructions ?? '',
)
const syncedProjectDetailsId = shallowRef<string | null>(
  initialProjectDetails?.id ?? null,
)
const instructionsVersion = shallowRef<number | undefined>(
  initialProjectDetails?.instructionsVersion,
)
const instructionsUpdatedAt = shallowRef<string | null>(
  initialProjectDetails?.instructionsUpdatedAt ?? null,
)
const instructionsUpdatedByName = shallowRef<string | null>(
  initialProjectDetails?.instructionsUpdatedByName ?? null,
)
const instructionsConflict = shallowRef<ProjectInstructionsConflict | null>(
  null,
)
let syncProjectDetailsRequestId = 0

const projectMemoryStatus = computed<Project['memoryStatus']>(() => {
  return memoryCard.value?.memoryStatus
    ?? project.value?.memoryStatus
    ?? 'idle'
})

const hasProjectInstructions = computed(() => {
  return !!projectInstructions.value?.trim()
})

const isProjectInstructionsDirty = computed(() => {
  return projectInstructionsDraft.value !== (projectInstructions.value ?? '')
})

async function fetchProjectDetails(nextProjectId: string | undefined) {
  const resolvedProjectId = nextProjectId || project.value?.id

  if (!resolvedProjectId) {
    return null
  }

  return await useRequestFetch()(`/api/v1/projects/${resolvedProjectId}`)
}

async function syncProjectDetails(nextProjectId: string | undefined) {
  const requestedProjectId = nextProjectId || project.value?.id
  const requestId = ++syncProjectDetailsRequestId
  const shouldPreserveDraft = (
    requestedProjectId !== undefined
    && requestedProjectId === syncedProjectDetailsId.value
    && isProjectInstructionsDirty.value
  )

  isLoadingProjectDetails.value = true

  try {
    const projectDetails = (
      await fetchProjectDetails(requestedProjectId)
    ) as ProjectDetails | null

    if (requestId !== syncProjectDetailsRequestId) {
      return
    }

    if (!projectDetails) {
      projectInstructions.value = null
      if (!shouldPreserveDraft) {
        projectInstructionsDraft.value = ''
      }
      syncedProjectDetailsId.value = null

      return
    }

    projectInstructions.value = projectDetails.instructions ?? null
    instructionsUpdatedAt.value = projectDetails.instructionsUpdatedAt ?? null
    instructionsUpdatedByName.value
      = projectDetails.instructionsUpdatedByName ?? null
    if (!shouldPreserveDraft) {
      projectInstructionsDraft.value = projectDetails.instructions ?? ''
      instructionsVersion.value = projectDetails.instructionsVersion
      instructionsConflict.value = null
    }
    syncedProjectDetailsId.value = projectDetails.id
  } catch (exception) {
    if (requestId !== syncProjectDetailsRequestId) {
      return
    }

    projectInstructions.value = null
    if (!shouldPreserveDraft) {
      projectInstructionsDraft.value = ''
    }

    if (import.meta.client) {
      const parsedException = parseError(exception)

      nuxtApp.runWithContext(() => {
        useErrorMessage(
          parsedException.message || 'Failed to load project instructions',
          parsedException.why,
        )
      })
    }
  } finally {
    if (requestId === syncProjectDetailsRequestId) {
      isLoadingProjectDetails.value = false
    }
  }
}

async function syncProjectDetailsAndMemory(nextProjectId: string | undefined) {
  await Promise.all([
    syncProjectDetails(nextProjectId),
    refreshMemoryCard(),
  ])
}

function hasNoProjectMemory(card: {
  total: number
  legacyMemory: string | null
}): boolean {
  return card.total === 0 && !card.legacyMemory
}

let memoryCardRequestId = 0

function isMemoryCardRequestCurrent(
  requestId: number,
  requestedProjectId: string,
): boolean {
  return requestId === memoryCardRequestId
    && requestedProjectId === projectId.value
}

async function onMemoryEntriesChanged() {
  memoryCardRequestId++

  await refreshMemoryCard()
}

async function pollMemoryCard() {
  const requestId = ++memoryCardRequestId
  const requestedProjectId = projectId.value

  try {
    const card = await $fetch(`/api/v1/projects/${requestedProjectId}/memory`)

    if (!isMemoryCardRequestCurrent(requestId, requestedProjectId)) {
      return
    }

    memoryCard.value = card
  } catch (exception) {
    void exception
  }
}

const { ensureSendConsent, handleConsentError } = useLegalConsent()

async function refreshProjectMemory() {
  if (
    !project.value
    || isRefreshingProjectMemory.value
    || projectMemoryStatus.value === 'disabled'
  ) {
    return
  }

  if (!await ensureSendConsent(null)) {
    return
  }

  isRefreshingProjectMemory.value = true

  const requestId = ++memoryCardRequestId
  const requestedProjectId = projectId.value

  try {
    const response = await $fetch(
      `/api/v1/projects/${project.value.id}/memory/refresh`,
      { method: 'POST' },
    )

    if (isMemoryCardRequestCurrent(requestId, requestedProjectId)) {
      memoryCard.value = response
    }

    nuxtApp.runWithContext(() => {
      if (response.memoryStatus === 'refreshing') {
        return
      }

      if (['failed', 'unavailable'].includes(response.memoryStatus)) {
        useErrorMessage(
          'Failed to refresh project memory',
          response.memoryError ?? undefined,
        )

        return
      }

      if (response.memoryStatus === 'stale') {
        useWarningMessage(
          'Project memory partly refreshed. Press Refresh again to continue.',
        )

        return
      }

      useSuccessMessage(
        hasNoProjectMemory(response)
          ? 'Project memory refreshed, but no reusable project memory was found'
          : 'Project memory refreshed',
      )
    })
  } catch (exception) {
    const failure = describeProjectMemoryRefreshFailure(parseError(exception))

    nuxtApp.runWithContext(() => {
      if (failure.isCooldown) {
        useInfoMessage(failure.title, failure.description)

        return
      }

      useErrorMessage(failure.title, failure.description)
    })

    await refreshMemoryCard()
  } finally {
    isRefreshingProjectMemory.value = false
  }
}

async function toggleProjectMemory() {
  if (!project.value || isTogglingProjectMemory.value) {
    return
  }

  isTogglingProjectMemory.value = true

  try {
    const enabled = projectMemoryStatus.value === 'disabled'
    const requestId = ++memoryCardRequestId
    const requestedProjectId = projectId.value

    const response = await $fetch(`/api/v1/projects/${project.value.id}/memory`, {
      method: 'PATCH',
      body: { enabled },
    })

    if (isMemoryCardRequestCurrent(requestId, requestedProjectId)) {
      memoryCard.value = response
    }

    nuxtApp.runWithContext(() => {
      useSuccessMessage(
        enabled
          ? response.memoryStatus === 'ready' && hasNoProjectMemory(response)
            ? 'Project memory enabled, but no reusable project memory was found'
            : 'Project memory enabled'
          : 'Project memory disabled',
      )
    })
  } catch (exception) {
    const parsedException = parseError(exception)

    nuxtApp.runWithContext(() => {
      useErrorMessage(
        parsedException.message || 'Failed to update project memory',
        parsedException.why,
      )
    })
  } finally {
    isTogglingProjectMemory.value = false
  }
}

async function saveAccountMemory(useAccountMemory: boolean) {
  const previousCard = memoryCard.value

  if (!project.value || !previousCard || isSavingAccountMemory.value) {
    return
  }

  isSavingAccountMemory.value = true

  const requestId = ++memoryCardRequestId
  const requestedProjectId = projectId.value

  memoryCard.value = { ...previousCard, useAccountMemory }

  try {
    const response = await $fetch(`/api/v1/projects/${project.value.id}/memory`, {
      method: 'PATCH',
      body: { useAccountMemory },
    })

    if (isMemoryCardRequestCurrent(requestId, requestedProjectId)) {
      memoryCard.value = response
    }
  } catch (exception) {
    const parsedException = parseError(exception)

    if (
      isMemoryCardRequestCurrent(requestId, requestedProjectId)
      && memoryCard.value
    ) {
      memoryCard.value = {
        ...memoryCard.value,
        useAccountMemory: !useAccountMemory,
      }
    }

    nuxtApp.runWithContext(() => {
      useErrorMessage(
        parsedException.message || 'Failed to update account memory sharing',
        parsedException.why,
      )
    })
  } finally {
    isSavingAccountMemory.value = false
  }
}

async function saveAutoUpdate(autoUpdate: ProjectAutoUpdate) {
  if (!project.value || !memoryCard.value || isSavingAutoUpdate.value) {
    return
  }

  isSavingAutoUpdate.value = true

  const requestId = ++memoryCardRequestId
  const requestedProjectId = projectId.value

  try {
    const response = await $fetch(`/api/v1/projects/${project.value.id}/memory`, {
      method: 'PATCH',
      body: { autoUpdate },
    })

    if (isMemoryCardRequestCurrent(requestId, requestedProjectId)) {
      memoryCard.value = response
    }
  } catch (exception) {
    const parsedException = parseError(exception)

    nuxtApp.runWithContext(() => {
      useErrorMessage(
        parsedException.message || 'Failed to update automatic updates',
        parsedException.why,
      )
    })
  } finally {
    isSavingAutoUpdate.value = false
  }
}

/** Shows what is saved now next to the text of the person. */
async function showInstructionsConflict(): Promise<boolean> {
  try {
    const details = (
      await fetchProjectDetails(project.value?.id)
    ) as ProjectDetails | null

    if (!details) {
      return false
    }

    projectInstructions.value = details.instructions ?? null
    instructionsUpdatedAt.value = details.instructionsUpdatedAt ?? null
    instructionsUpdatedByName.value = details.instructionsUpdatedByName ?? null
    instructionsConflict.value = {
      instructions: details.instructions ?? null,
      version: details.instructionsVersion ?? 0,
      updatedByName: details.instructionsUpdatedByName ?? null,
    }

    return true
  } catch (exception) {
    void exception

    return false
  }
}

function takeTheirInstructions() {
  if (!instructionsConflict.value) {
    return
  }

  projectInstructionsDraft.value = instructionsConflict.value.instructions ?? ''
  instructionsVersion.value = instructionsConflict.value.version
  instructionsConflict.value = null
}

async function keepMyInstructions() {
  if (!instructionsConflict.value) {
    return
  }

  instructionsVersion.value = instructionsConflict.value.version

  if (!isProjectInstructionsDirty.value) {
    instructionsConflict.value = null

    return
  }

  await saveProjectInstructions()
}

async function onSharingChanged(isFirstSharing: boolean = false) {
  await hydrateAndRefresh()
  await syncProjectDetails(projectId.value)

  if (isFirstSharing) {
    await nextTick()
    offerToShareNotes()
  }

  await refreshNuxtData(`project-knowledge:${projectId.value}`)
}

async function onProjectLeft() {
  await navigateTo('/chats/projects')
  nuxtApp.runWithContext(() => {
    useSuccessMessage('You left the project')
  })
}

async function saveProjectInstructions() {
  if (!project.value || !isProjectInstructionsDirty.value) {
    return
  }

  isSavingProjectInstructions.value = true

  try {
    const instructions = projectInstructionsDraft.value.trim() || null

    const saved = await $fetch(
      `/api/v1/projects/${project.value.id}/instructions`,
      {
        method: 'PATCH',
        body: { instructions, version: instructionsVersion.value },
      },
    )

    projectInstructions.value = instructions
    projectInstructionsDraft.value = instructions ?? ''
    instructionsVersion.value = saved?.instructionsVersion
    instructionsConflict.value = null

    if (isShared.value) {
      syncProjectDetails(projectId.value)
    }

    nuxtApp.runWithContext(() => {
      useSuccessMessage(
        instructions
          ? 'Project instructions saved'
          : 'Project instructions cleared',
      )
    })
  } catch (exception) {
    if (await handleConsentError(exception)) {
      return
    }

    const parsedException = parseError(exception)

    if (
      parsedException.code === PROJECT_INSTRUCTIONS_CHANGED_CODE
      && await showInstructionsConflict()
    ) {
      return
    }

    nuxtApp.runWithContext(() => {
      useErrorMessage(
        parsedException.message || 'Failed to save project instructions',
        parsedException.why,
      )
    })
  } finally {
    isSavingProjectInstructions.value = false
  }
}

if (import.meta.server) {
  await syncProjectDetails(projectId.value)
}

onMounted(() => {
  hydrateAndRefresh()
  syncProjectDetails(projectId.value)
})

nuxtApp.hook('projects:context-updated', ({ projectIds }) => {
  if (!projectId.value || !projectIds.includes(projectId.value)) {
    return
  }

  syncProjectDetailsAndMemory(projectId.value)
})

watch(projectMemoryStatus, (nextStatus, _previousStatus, onCleanup) => {
  if (!import.meta.client || nextStatus !== 'refreshing' || !project.value) {
    return
  }

  const intervalId = window.setInterval(() => {
    if (isRefreshingProjectMemory.value) {
      return
    }

    pollMemoryCard()
  }, 1500)

  onCleanup(() => {
    window.clearInterval(intervalId)
  })
})

watch(projectId, () => {
  groupedAt.value = new Date().toISOString()
  syncProjectDetails(projectId.value)
})

useIntersectionObserver(
  infiniteScrollRef,
  ([entry]) => {
    if (entry?.isIntersecting && hasMore.value && !isLoadingMore.value) {
      loadMore()
    }
  },
  { threshold: 0.1 },
)

function openRenameChatModal(chat: HistoryChat) {
  renameModalRef.value?.open(chat)
}

function openRenameModal() {
  if (!project.value) {
    return
  }

  projectNameModalRef.value?.openRename(project.value)
}

function openProjectPicker(chat: HistoryChat) {
  projectPickerRef.value?.open(chat)
}

async function onRenameChatSubmit(chatId: string, slug: string, title: string) {
  try {
    await $fetch(`/api/v1/chats/${slug}/rename`, {
      method: 'PATCH',
      body: { title },
    })

    renameChat(chatId, title)

    nuxtApp.runWithContext(() => {
      useSuccessMessage('Chat renamed')
    })
  } catch (exception) {
    const parsedException = parseError(exception)

    nuxtApp.runWithContext(() => {
      useErrorMessage(
        parsedException.message || 'Failed to rename chat',
        parsedException.why,
      )
    })
  }

  renameModalRef.value?.close()
}

async function onDeleteChat(chatId: string, slug: string) {
  const result = await useConfirm({
    text: 'Are you sure you want to delete this chat?',
    alert: true,
    actions: ['Delete'],
  })

  if (!result) return

  try {
    await $fetch(`/api/v1/chats/${slug}`, {
      method: 'DELETE',
    })

    removeChat(chatId)
    await syncProjectDetailsAndMemory(projectId.value)

    nuxtApp.runWithContext(() => {
      useSuccessMessage('Chat deleted')
    })
  } catch (exception) {
    const parsedException = parseError(exception)

    nuxtApp.runWithContext(() => {
      useErrorMessage(
        parsedException.message || 'Failed to delete chat',
        parsedException.why,
      )
    })
  }
}

async function onCancelSharing(chatId: string) {
  try {
    await $fetch('/api/v1/chats/shared/revoke', {
      method: 'POST',
      body: { chatIds: [chatId] },
    })

    setChatShared(chatId, false)

    nuxtApp.runWithContext(() => {
      useSuccessMessage('Sharing canceled')
    })
  } catch (exception) {
    const parsedException = parseError(exception)

    nuxtApp.runWithContext(() => {
      useErrorMessage(
        parsedException.message || 'Failed to cancel sharing',
        parsedException.why,
      )
    })
  }
}

async function onProjectPickerSubmit(payload: {
  chatId: string
  slug: string
  projectId: string | null
  projectName: string | null
}) {
  try {
    await $fetch(`/api/v1/chats/${payload.slug}/project`, {
      method: 'PATCH',
      body: { projectId: payload.projectId },
    })

    moveChat(payload.chatId, payload.projectId)
    await syncProjectDetailsAndMemory(projectId.value)

    nuxtApp.runWithContext(() => {
      useSuccessMessage(
        payload.projectId
          ? 'Moved to project. Future messages will use this project context.'
          : 'Removed from project. Future messages will not use project context.',
      )
    })
  } catch (exception) {
    const parsedException = parseError(exception)

    nuxtApp.runWithContext(() => {
      useErrorMessage(
        parsedException.message || 'Failed to move chat',
        parsedException.why,
      )
    })
  }
}

async function onRemoveFromProject(chatId: string, slug: string) {
  try {
    await $fetch(`/api/v1/chats/${slug}/project`, {
      method: 'PATCH',
      body: { projectId: null },
    })

    removeChat(chatId)
    await syncProjectDetailsAndMemory(projectId.value)

    nuxtApp.runWithContext(() => {
      useSuccessMessage(
        'Removed from project. Future messages will not use project context.',
      )
    })
  } catch (exception) {
    const parsedException = parseError(exception)

    nuxtApp.runWithContext(() => {
      useErrorMessage(
        parsedException.message || 'Failed to remove from project',
        parsedException.why,
      )
    })
  }
}

async function onPin(chatId: string, shouldPin: boolean) {
  try {
    const response = await $fetch('/api/v1/chats/history/pin', {
      method: 'POST',
      body: { chatId, pinned: shouldPin },
    })

    togglePin(chatId, response.pinnedAt)
  } catch (exception) {
    const parsedException = parseError(exception)

    nuxtApp.runWithContext(() => {
      useErrorMessage(
        parsedException.message || 'Failed to toggle pin',
        parsedException.why,
      )
    })
  }
}

async function onProjectModalSubmit(payload: {
  mode: 'create' | 'rename'
  projectId?: string
  name: string
}) {
  if (payload.mode !== 'rename' || !payload.projectId || !project.value) {
    return
  }

  isProjectModalSubmitting.value = true

  try {
    await $fetch(`/api/v1/projects/${payload.projectId}/name`, {
      method: 'PATCH',
      body: { name: payload.name },
    })

    updateProject({
      ...project.value,
      name: payload.name,
    })

    nuxtApp.runWithContext(() => {
      useSuccessMessage('Project renamed')
    })

    projectNameModalRef.value?.close()
  } catch (exception) {
    const parsedException = parseError(exception)

    nuxtApp.runWithContext(() => {
      useErrorMessage(
        parsedException.message || 'Failed to rename project',
        parsedException.why,
      )
    })
  } finally {
    isProjectModalSubmitting.value = false
  }
}

async function onToggleProjectPin() {
  if (!project.value) {
    return
  }

  try {
    const response = await $fetch(`/api/v1/projects/${project.value.id}/pin`, {
      method: 'POST',
      body: { pinned: !project.value.pinnedAt },
    })

    updateProject({
      ...project.value,
      pinnedAt: response.pinnedAt,
    })
  } catch (exception) {
    const parsedException = parseError(exception)

    nuxtApp.runWithContext(() => {
      useErrorMessage(
        parsedException.message || 'Failed to toggle pin',
        parsedException.why,
      )
    })
  }
}

async function onToggleProjectArchive() {
  if (!project.value) {
    return
  }

  try {
    const response = await $fetch(`/api/v1/projects/${project.value.id}/archive`, {
      method: 'POST',
      body: { archived: !project.value.archivedAt },
    })

    updateProject({
      ...project.value,
      archivedAt: response.archivedAt,
    })

    nuxtApp.runWithContext(() => {
      useSuccessMessage(
        response.archivedAt
          ? 'Project archived'
          : 'Project restored',
      )
    })
  } catch (exception) {
    const parsedException = parseError(exception)

    nuxtApp.runWithContext(() => {
      useErrorMessage(
        parsedException.message || 'Failed to archive project',
        parsedException.why,
      )
    })
  }
}

async function onDeleteProject() {
  if (!project.value) {
    return
  }

  const result = await useConfirm({
    text: 'Delete this project? Chats inside will not be deleted.',
    alert: true,
    actions: ['Delete'],
  })

  if (!result) {
    return
  }

  try {
    await $fetch(`/api/v1/projects/${project.value.id}`, {
      method: 'DELETE',
    })

    navigateTo('/chats/projects')
  } catch (exception) {
    const parsedException = parseError(exception)

    nuxtApp.runWithContext(() => {
      useErrorMessage(
        parsedException.message || 'Failed to delete project',
        parsedException.why,
      )
    })
  }
}
</script>
