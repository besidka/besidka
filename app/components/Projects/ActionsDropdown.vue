<template>
  <details
    ref="dropdownRef"
    class="
      js-project-actions-dropdown dropdown dropdown-end
      relative z-20 open:z-40
    "
    :class="isFlippedUp ? 'dropdown-top' : 'dropdown-bottom'"
    @toggle="updatePlacement"
  >
    <slot>
      <summary
        data-testid="history-project-actions-trigger"
        class="btn btn-ghost btn-sm sm:btn-xs btn-circle hitslop"
        aria-label="Project actions"
      >
        <Icon name="lucide:ellipsis-vertical" size="16" />
      </summary>
    </slot>
    <div
      class="dropdown-content z-50 w-52"
      :class="isFlippedUp ? 'pb-2' : 'pt-2'"
      data-testid="history-project-actions-menu"
    >
      <div class="rounded-box bg-base-100 shadow-lg">
        <ul
          tabindex="0"
          class="menu menu-sm menu-touch rounded-box w-52 p-1"
        >
          <li>
            <button
              type="button"
              @click="onPin"
            >
              <Icon
                :name="project.pinnedAt ? 'lucide:pin-off' : 'lucide:pin'"
                size="14"
              />
              {{ project.pinnedAt ? 'Unpin' : 'Pin' }}
            </button>
          </li>
          <li v-if="canEdit">
            <button
              type="button"
              @click="onRename"
            >
              <Icon name="lucide:pencil" size="14" />
              Rename
            </button>
          </li>
          <li v-if="isOwner">
            <button
              type="button"
              @click="onArchive"
            >
              <Icon
                :name="project.archivedAt
                  ? 'lucide:archive-restore'
                  : 'lucide:archive'"
                size="14"
              />
              {{ project.archivedAt ? 'Restore' : 'Archive' }}
            </button>
          </li>
          <li v-if="isOwner">
            <button
              type="button"
              class="text-error"
              @click="onDelete"
            >
              <Icon name="lucide:trash-2" size="14" />
              Delete
            </button>
          </li>
        </ul>
      </div>
    </div>
  </details>
</template>

<script setup lang="ts">
import type { Project } from '#shared/types/projects.d'
import { hasProjectRole } from '#shared/utils/project-sharing'

const props = defineProps<{
  project: Project
}>()

const emit = defineEmits<{
  pin: []
  rename: []
  archive: []
  delete: []
}>()

const role = computed(() => props.project.role ?? 'owner')
const canEdit = computed<boolean>(() => hasProjectRole(role.value, 'edit'))
const isOwner = computed<boolean>(() => role.value === 'owner')
const dropdownRef = useTemplateRef<HTMLDetailsElement>('dropdownRef')
const { isFlippedUp, updatePlacement } = useDropdownPlacement(dropdownRef)

useDropdownKeyboard(dropdownRef)

function closeDropdown() {
  if (dropdownRef.value) {
    dropdownRef.value.open = false
    const activeEl = document.activeElement as HTMLElement | null

    activeEl?.blur()
  }
}

onClickOutside(dropdownRef, () => {
  if (dropdownRef.value?.open) {
    closeDropdown()
  }
})

function onPin() {
  closeDropdown()
  emit('pin')
}

function onRename() {
  closeDropdown()
  emit('rename')
}

function onArchive() {
  closeDropdown()
  emit('archive')
}

function onDelete() {
  closeDropdown()
  emit('delete')
}
</script>
