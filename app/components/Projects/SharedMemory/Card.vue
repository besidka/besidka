<template>
  <UiBubble
    v-if="isVisible"
    class="mb-4 !block bg-base-100 dark:bg-base-100/10 shadow-none"
    role="region"
    :aria-labelledby="headingId"
    data-testid="shared-memory-card"
  >
    <div class="min-w-0">
      <h2
        :id="headingId"
        class="text-sm font-semibold"
      >
        Project memory
      </h2>
      <p
        class="mt-1 text-sm opacity-70"
        data-testid="shared-memory-hint"
      >
        {{ hint }}
      </p>
    </div>

    <div
      v-if="!sharedMemory && status !== 'error'"
      class="mt-4 grid gap-3"
      data-testid="shared-memory-skeleton"
    >
      <div class="skeleton skeleton--default h-12 w-full" />
    </div>
    <div
      v-else-if="!sharedMemory"
      role="alert"
      class="mt-4 flex flex-wrap items-center justify-between gap-3 text-sm"
    >
      The project memory did not load.
      <button
        type="button"
        class="btn btn-sm hitslop"
        @click="refresh()"
      >
        Try again
      </button>
    </div>
    <div
      v-else
      class="mt-4 grid gap-4"
    >
      <p
        v-if="!sharedMemory.entries.length"
        class="rounded-box bg-base-200/60 px-4 py-3 text-sm opacity-70"
        data-testid="shared-memory-empty"
      >
        Nothing here yet.
      </p>
      <template v-else>
        <p
          class="text-xs text-base-content/70"
          data-testid="shared-memory-usage"
        >
          {{ usageText }}
        </p>
        <ul
          class="grid gap-2"
          data-testid="shared-memory-entries"
        >
          <ProjectsSharedMemoryRow
            v-for="entry in sharedMemory.entries"
            :key="entry.id"
            :entry="entry"
            :can-edit="sharedMemory.canEdit && !sharedMemory.isOff"
            :is-pending="isPending"
            @edit="openEditor(entry)"
            @delete="onDelete(entry)"
          />
        </ul>
      </template>
      <div
        v-if="canAdd"
        class="flex flex-wrap items-center justify-end gap-3"
      >
        <button
          v-if="notes.length"
          type="button"
          class="btn btn-ghost btn-ghost-legacy btn-sm hitslop max-sm:btn-block"
          data-testid="shared-memory-add-notes"
          @click="openPicker"
        >
          Add from my notes
        </button>
        <button
          type="button"
          class="btn btn-primary btn-sm hitslop max-sm:btn-block"
          data-testid="shared-memory-add"
          @click="openEditor(null)"
        >
          Add memory
        </button>
      </div>
    </div>

    <LazyProjectsSharedMemoryEditor
      v-model:open="isEditorOpen"
      :project-id="projectId"
      :project-name="projectName"
      :entry="editedEntry"
      :initial-values="initialValues"
    />
    <LazyProjectsSharedMemoryPicker
      v-model:open="isPickerOpen"
      :project-id="projectId"
      :project-name="projectName"
      :notes="notes"
    />
  </UiBubble>
</template>

<script setup lang="ts">
import type { MemoryEntry } from '#shared/types/memory.d'
import type { SharedMemoryEntry } from '#shared/types/project-shared-memory.d'
import type { SharedMemoryInput } from '#shared/utils/project-shared-memory'
import { SHARED_MEMORY_LIMITS } from '#shared/utils/project-shared-memory'

const props = defineProps<{
  projectId: string
  projectName: string
  /** The project is shared now. */
  isShared: boolean
  /** The person's own notes in this project. */
  notes: MemoryEntry[]
}>()

const headingId = useId()
const isEditorOpen = shallowRef<boolean>(false)
const isPickerOpen = shallowRef<boolean>(false)
const editedEntry = shallowRef<SharedMemoryEntry | null>(null)
const initialValues = shallowRef<SharedMemoryInput | null>(null)
const {
  sharedMemory,
  status,
  isPending,
  refresh,
  deleteEntry,
} = useProjectSharedMemory(() => props.projectId)

/** After the sharing stops, what was added stays here for the owner. */
const isVisible = computed<boolean>(() => {
  return props.isShared || Boolean(sharedMemory.value?.entries.length)
})

const canAdd = computed<boolean>(() => {
  return Boolean(sharedMemory.value?.canAdd && !sharedMemory.value.isOff)
})

const hint = computed<string>(() => {
  if (sharedMemory.value?.isOff) {
    const text = 'Memory is turned off in this organization. Chats do not '
      + 'use these entries, and nothing can be added.'
    const canDeleteAny = sharedMemory.value.entries.some((entry) => {
      return entry.canDelete
    })

    return canDeleteAny ? `${text} You can still delete them.` : text
  }

  return props.isShared
    ? 'What everybody in this project should know. All chats in the project '
    + 'use it. People add it by hand, and nothing gets here from a chat by '
    + 'itself.'
    : 'What people added while the project was shared. Your chats in the '
      + 'project use it.'
})

const usageText = computed<string>(() => {
  const count = sharedMemory.value?.entries.length ?? 0
  const usedChars = sharedMemory.value?.usedChars ?? 0
  const { maxEntries, maxTotalChars } = SHARED_MEMORY_LIMITS

  return `${count} of ${maxEntries} entries, `
    + `${usedChars.toLocaleString('en-US')} of `
    + `${maxTotalChars.toLocaleString('en-US')} characters`
})

function openEditor(
  entry: SharedMemoryEntry | null,
  values: SharedMemoryInput | null = null,
) {
  editedEntry.value = entry
  initialValues.value = values
  isEditorOpen.value = true
}

function openPicker() {
  isPickerOpen.value = true
}

async function onDelete(entry: SharedMemoryEntry) {
  const error = await deleteEntry(entry.id)

  if (error) {
    useErrorMessage(error.message || 'The entry was not deleted', error.why)
    await refresh()

    return
  }

  useSuccessMessage('Deleted from project memory')
}

watch(() => props.isShared, () => {
  refresh()
})

defineExpose({
  addNote: (note: MemoryEntry) => {
    openEditor(null, { title: note.title, body: note.body })
  },
  openPicker,
})
</script>
