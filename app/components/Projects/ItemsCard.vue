<template>
  <UiBubble
    v-if="items.length"
    class="mb-4 !block bg-base-100 dark:bg-base-100/10 shadow-none"
    role="region"
    :aria-labelledby="headingId"
    data-testid="project-items"
  >
    <h2
      :id="headingId"
      class="text-sm font-semibold"
    >
      Documents and artifacts
    </h2>
    <p class="mt-1 text-sm opacity-70">
      They belong to the project, and everybody in it can open them. To add
      one, use the Share action in the menu of your document or artifact.
    </p>
    <ul class="list mt-2">
      <li
        v-for="item in items"
        :key="item.id"
        class="list-row items-center gap-3 py-3 sm:py-2"
        :data-testid="`project-item-${item.id}`"
      >
        <span
          class="grid size-10 shrink-0 place-items-center rounded-field bg-base-200 text-base-content/70"
          aria-hidden="true"
        >
          <Icon
            :name="getSpaceItemIcon(item.kind, item.format)"
            size="20"
          />
        </span>
        <div class="list-col-grow flex-1 min-w-0">
          <span
            v-if="item.isTakenDown"
            class="block w-full truncate py-1 font-medium opacity-60"
          >
            {{ item.title }}
          </span>
          <NuxtLink
            v-else
            :to="getProjectItemPath(item.id)"
            class="link no-underline rounded-box block w-full truncate py-1 font-medium"
            data-testid="project-item-open"
          >
            {{ item.title }}
          </NuxtLink>
          <div
            class="mt-0.5 flex flex-wrap items-center gap-x-2 gap-y-1 text-xs text-base-content/70"
          >
            <span class="badge badge-soft badge-sm">
              {{ getSpaceItemLabel(item.kind, item.format) }}
            </span>
            <span
              v-if="item.isTakenDown"
              class="badge badge-soft badge-error badge-sm"
              data-testid="project-item-taken-down"
            >
              Taken down after a report
            </span>
            <span v-if="item.revision > 1">
              v{{ item.revision }}
            </span>
            <span v-if="item.changedByName">
              {{ item.changedByName }}
            </span>
            <UiLocalDate :value="item.updatedAt" />
          </div>
        </div>
        <UiCountdownButton
          v-if="list?.canChange"
          text="Delete"
          :action-text="`Deleting ${item.title}`"
          mode="error"
          size="sm"
          ghost
          class="hitslop pointer-coarse:min-h-12"
          :disabled="isPending"
          data-testid="project-item-delete"
          @confirm="onDelete(item)"
        />
      </li>
    </ul>
  </UiBubble>
</template>

<script setup lang="ts">
import type { ProjectItem } from '#shared/types/space-sharing.d'

/** What people added to the project. Shown only when there is something. */
const props = defineProps<{
  projectId: string
}>()

const headingId = useId()
const {
  list, isPending, refresh, deleteItem,
} = useProjectItems(() => props.projectId)
const { isOpen: isShareOpen } = useSpaceItemShareModal()

const items = computed<ProjectItem[]>(() => list.value?.items ?? [])

watch(isShareOpen, async (isOpen) => {
  if (!isOpen) {
    await refresh()
  }
})

async function onDelete(item: ProjectItem) {
  if (await deleteItem(item.id)) {
    useSuccessMessage(`${item.title} was deleted from the project`)
  }
}
</script>
