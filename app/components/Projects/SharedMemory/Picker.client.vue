<template>
  <Teleport to="body">
    <dialog
      ref="modal"
      class="js-shared-memory-picker modal modal-bottom sm:modal-middle"
      :aria-labelledby="headingId"
      data-testid="shared-memory-picker"
      @close="onModalClosed"
    >
      <div class="modal-box flex max-h-[90dvh] max-w-2xl flex-col">
        <div class="mb-4 flex shrink-0 items-start justify-between gap-3">
          <h3
            :id="headingId"
            class="min-w-0 break-words text-xl font-bold"
          >
            Add your notes to project memory
          </h3>
          <form method="dialog">
            <button
              class="btn btn-sm btn-circle btn-ghost hitslop"
              aria-label="Close"
              data-testid="shared-memory-picker-close"
            >
              <Icon
                name="lucide:x"
                size="16"
              />
            </button>
          </form>
        </div>
        <p class="mb-4 shrink-0 text-sm text-base-content/70">
          Besidka wrote these notes from your chats, and only you see them.
          Everybody in {{ projectName }} sees a copy of what you choose here.
        </p>
        <div class="flex min-h-0 flex-1 flex-col overflow-hidden rounded-box border border-base-content/10">
          <ul class="scroll-list grid min-h-0 flex-1 gap-1">
            <li
              v-for="note in notes"
              :key="note.id"
            >
              <label
                class="flex items-start gap-3 rounded-box p-3"
                :class="isShared(note)
                  ? 'opacity-60'
                  : 'cursor-pointer hover:bg-base-200/60'"
              >
                <input
                  v-model="chosenIds"
                  type="checkbox"
                  class="checkbox checkbox-sm mt-0.5 shrink-0"
                  :value="note.id"
                  :disabled="isPending || isShared(note)"
                  :data-testid="`shared-memory-picker-note-${note.id}`"
                >
                <span class="grid min-w-0 gap-1">
                  <span class="text-sm font-bold wrap-anywhere">
                    {{ note.title }}
                  </span>
                  <span
                    class="whitespace-pre-wrap text-sm wrap-anywhere"
                  >{{ note.body.trim() }}</span>
                  <span
                    v-if="isShared(note)"
                    class="text-xs"
                  >
                    Already in project memory
                  </span>
                </span>
              </label>
            </li>
          </ul>
        </div>
        <ProjectsSharedMemoryError
          v-if="saveError"
          class="mt-4 shrink-0"
          :error="saveError"
        />
        <div class="mt-4 flex shrink-0 justify-end gap-3">
          <UiButton
            mode="neutral"
            ghost
            size="sm"
            text="Keep them private"
            normal-case
            class="hitslop"
            :disabled="isPending"
            data-testid="shared-memory-picker-skip"
            @click="open = false"
          />
          <UiButton
            size="sm"
            normal-case
            class="hitslop"
            :text="addText"
            :disabled="isPending || !chosenIds.length"
            data-testid="shared-memory-picker-add"
            @click="addChosen"
          />
        </div>
      </div>
      <form
        method="dialog"
        class="modal-backdrop"
      >
        <button>Close</button>
      </form>
    </dialog>
  </Teleport>
</template>

<script setup lang="ts">
import type { MemoryEntry } from '#shared/types/memory.d'
import type { SharedMemoryError } from '~/composables/project-shared-memory'

const props = defineProps<{
  projectId: string
  projectName: string
  /** The person's own notes in this project. */
  notes: MemoryEntry[]
}>()

const open = defineModel<boolean>('open', { default: false })

const headingId = useId()
const modal = useTemplateRef<HTMLDialogElement>('modal')
const chosenIds = ref<string[]>([])
const saveError = shallowRef<SharedMemoryError | null>(null)
const { sharedMemory, isPending, addEntries } = useProjectSharedMemory(
  () => props.projectId,
  { immediate: false },
)

const addText = computed<string>(() => {
  if (isPending.value) {
    return 'Adding...'
  }

  return chosenIds.value.length > 1
    ? `Add ${chosenIds.value.length} for everybody`
    : 'Add for everybody'
})

function isShared(note: MemoryEntry): boolean {
  return Boolean(sharedMemory.value?.entries.some((entry) => {
    return entry.title === note.title && entry.body === note.body.trim()
  }))
}

function onModalClosed() {
  open.value = false
}

useOpenDialog(open, modal, {
  onOpen: () => {
    chosenIds.value = []
    saveError.value = null
  },
})

async function addChosen() {
  const chosen = props.notes.filter(note => chosenIds.value.includes(note.id))

  saveError.value = await addEntries(chosen.map((note) => {
    return { title: note.title, body: note.body.trim() }
  }))

  if (saveError.value) {
    return
  }

  open.value = false
  useSuccessMessage('Added to project memory')
}
</script>
