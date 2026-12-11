<template>
  <Transition
    enter-active-class="transition-all duration-200"
    leave-active-class="transition-all duration-50"
    enter-from-class="opacity-0 translate-y-4"
    leave-to-class="opacity-0 translate-y-4"
  >
    <div
      v-if="visible"
      class="shrink-0 flex flex-wrap items-center justify-between gap-3 mt-3 pt-3 p-3 bg-base-200 rounded-box"
    >
      <div class="grid grid-cols-2 max-sm:w-full sm:flex sm:grow gap-3 items-center">
        <span class="sm:grow text-sm max-sm:text-center">
          Selected: <strong>{{ selectedCount }}</strong>
        </span>
        <button
          type="button"
          class="btn btn-sm btn-ghost"
          @click="onDeselect"
        >
          <Icon name="lucide:x" size="12" />
          Deselect
        </button>
      </div>
      <div
        class="grid max-sm:w-full sm:flex gap-3"
        :class="refreshable ? 'grid-cols-3' : 'grid-cols-2'"
      >
        <button
          v-if="refreshable"
          v-tooltip="isRefreshing ? 'Refreshing' : 'Refresh from Google Drive'"
          type="button"
          class="btn btn-sm btn-outline max-sm:btn-block"
          :disabled="isRefreshing"
          data-testid="files-refresh-selected"
          @click="onRefresh"
        >
          <span
            v-if="isRefreshing"
            class="loading loading-spinner loading-xs"
          />
          <Icon v-else name="lucide:refresh-cw" size="14" />
          {{ isRefreshing ? 'Refreshing' : 'Refresh' }}
        </button>
        <button
          v-tooltip="isDeleting ? 'Deleting' : 'Delete'"
          type="button"
          class="btn btn-sm btn-error btn-outline max-sm:btn-block"
          :disabled="isDeleting"
          data-testid="files-delete-selected"
          @click="onDelete"
        >
          <span
            v-if="isDeleting"
            class="loading loading-spinner loading-xs"
          />
          <Icon v-else name="lucide:trash-2" size="14" />
          {{ isDeleting ? 'Deleting' : 'Delete' }}
        </button>
        <button
          type="button"
          class="btn btn-sm btn-primary max-sm:btn-block"
          :disabled="selectedCount > maxFiles"
          data-testid="files-attach-selected"
          @click="onAttach"
        >
          <Icon name="lucide:paperclip" size="14" />
          Attach
        </button>
      </div>
      <div
        v-show="selectedCount > maxFiles"
        role="alert"
        class="alert alert-warning alert-soft w-full mt-2"
      >
        <Icon name="lucide:file-warning" size="16" class="mr-2" />
        You can attach up to {{ maxFiles }} files at once.
      </div>
    </div>
  </Transition>
</template>

<script setup lang="ts">
withDefaults(defineProps<{
  selectedCount: number
  maxFiles: number
  visible: boolean
  isDeleting: boolean
  refreshable?: boolean
  isRefreshing?: boolean
}>(), {
  refreshable: false,
  isRefreshing: false,
})

const emit = defineEmits<{
  deselect: []
  delete: []
  attach: []
  refresh: []
}>()

function onRefresh() {
  emit('refresh')
}

function onDeselect() {
  emit('deselect')
}

function onDelete() {
  emit('delete')
}

function onAttach() {
  emit('attach')
}
</script>
