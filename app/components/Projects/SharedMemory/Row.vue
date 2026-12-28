<template>
  <li
    class="grid gap-2 rounded-box bg-base-200/60 px-3 py-3"
    :data-testid="`shared-memory-entry-${entry.id}`"
  >
    <h3 class="text-sm font-bold wrap-anywhere">{{ entry.title }}</h3>
    <p
      class="max-h-[min(300px,33dvh)] overflow-y-auto whitespace-pre-wrap text-sm wrap-anywhere"
      tabindex="0"
    >{{ entry.body }}</p>
    <div class="flex flex-wrap items-center justify-between gap-3">
      <p
        class="grid gap-0.5 text-xs text-base-content/70"
        data-testid="shared-memory-entry-author"
      >
        <span>
          Added by {{ addedBy }},
          <UiLocalDate :value="entry.addedAt" />
        </span>
        <span v-if="entry.editedAt">
          Edited by {{ entry.editedByName || 'a former member' }},
          <UiLocalDate :value="entry.editedAt" />
        </span>
      </p>
      <div
        v-if="canEdit || entry.canDelete"
        class="flex items-center gap-3"
      >
        <button
          v-if="canEdit"
          type="button"
          class="btn btn-sm hitslop normal-case pointer-coarse:min-h-12"
          :aria-label="`Edit ${entry.title}`"
          :disabled="isPending"
          data-testid="shared-memory-entry-edit"
          @click="emit('edit')"
        >
          Edit
        </button>
        <UiCountdownButton
          v-if="entry.canDelete"
          text="Delete"
          :action-text="`Deleting ${entry.title}`"
          size="sm"
          outline
          class="hitslop pointer-coarse:min-h-12"
          :disabled="isPending"
          data-testid="shared-memory-entry-delete"
          @confirm="emit('delete')"
        />
      </div>
    </div>
  </li>
</template>

<script setup lang="ts">
import type { SharedMemoryEntry } from '#shared/types/project-shared-memory.d'

const props = defineProps<{
  entry: SharedMemoryEntry
  canEdit: boolean
  isPending: boolean
}>()

const emit = defineEmits<{
  edit: []
  delete: []
}>()

const addedBy = computed<string>(() => {
  return props.entry.isAddedByYou
    ? 'you'
    : props.entry.addedByName || 'a former member'
})
</script>
