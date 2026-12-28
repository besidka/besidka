<template>
  <div
    class="flex-1 min-h-0 overflow-y-auto mt-2.5 py-1.5 -mx-1.5 px-1.5 space-y-4"
    data-testid="space-item-add"
  >
    <SpaceSharingState
      v-if="!sharing"
      :has-failed="status === 'error'"
      @retry="refresh()"
    />
    <SpaceSharingOff
      v-else-if="sharing.isOff"
      :organization-name="sharing.organizationName"
      :noun="item.kind"
    />
    <div
      v-else-if="sharing.holdsGoogleData"
      role="note"
      class="alert alert-warning alert-soft text-sm"
      data-testid="space-item-add-google"
    >
      <Icon name="lucide:shield-alert" size="16" />
      <span>
        This {{ item.kind }} was made with content from Google Drive, Calendar
        or Gmail, so it cannot be given to the organization. You can show it to
        the people of a project instead.
      </span>
    </div>
    <p
      v-else-if="!projects.length"
      class="text-sm text-base-content/70"
      data-testid="space-item-add-empty"
    >
      There is no shared project that you can change. Share a project of yours,
      or ask the owner of a project for the right to edit it.
    </p>
    <template v-else>
      <div>
        <label class="label mb-1.5" :for="projectSelectId">
          <span class="label-text">Project</span>
        </label>
        <select
          :id="projectSelectId"
          v-model="projectId"
          class="select select-bordered select-sm w-full pointer-coarse:min-h-12"
          :disabled="isPending"
          data-testid="space-item-add-project"
        >
          <option
            v-for="project in projects"
            :key="project.id"
            :value="project.id"
          >
            {{ project.name }}
          </option>
        </select>
      </div>

      <div v-if="replaceable.length">
        <label class="label mb-1.5" :for="replacesId">
          <span class="label-text">Add as</span>
        </label>
        <select
          :id="replacesId"
          v-model="replaces"
          class="select select-bordered select-sm w-full pointer-coarse:min-h-12"
          :disabled="isPending"
          data-testid="space-item-add-replaces"
        >
          <option value="">
            A new {{ item.kind }}
          </option>
          <option
            v-for="projectItem in replaceable"
            :key="projectItem.id"
            :value="projectItem.id"
          >
            New version of {{ projectItem.title }}
          </option>
        </select>
        <p
          v-if="replaces"
          class="mt-2 text-xs text-base-content/70"
        >
          It takes the place of the version that is in the project now.
        </p>
      </div>

      <div
        role="note"
        class="alert alert-info alert-soft text-sm"
        data-testid="space-item-add-note"
      >
        <Icon name="lucide:info" size="16" />
        <span>
          You give a copy to {{ sharing.organizationName }}. Everybody in the
          project can open it, and people who can edit the project can replace
          or delete it. It stays in the project if you leave. Your own
          {{ item.kind }} and its chat stay private.
        </span>
      </div>
    </template>
  </div>

  <div class="shrink-0 modal-action">
    <button
      type="button"
      class="btn btn-ghost btn-sm hitslop"
      @click="emit('close')"
    >
      Close
    </button>
    <button
      type="button"
      class="btn btn-primary btn-sm hitslop"
      :disabled="!canAdd"
      data-testid="space-item-add-submit"
      @click="onAdd"
    >
      Add to project
    </button>
  </div>
</template>

<script setup lang="ts">
import type {
  ProjectItem,
  SpaceItemProject,
} from '#shared/types/space-sharing.d'
import type { SpaceItemTarget } from '~/composables/space-shares'

/** Gives a copy of an artifact or a document to a project (BES-826). */
const props = defineProps<{
  item: SpaceItemTarget
}>()

const emit = defineEmits<{
  close: []
}>()

const projectSelectId = useId()
const replacesId = useId()
const projectId = shallowRef<string>('')
const replaces = shallowRef<string>('')
const { sharing, status, refresh } = useSpaceItemSharing(() => props.item)
const {
  list,
  status: listStatus,
  isPending,
  refresh: refreshList,
  add,
} = useProjectItems(projectId)

const projects = computed<SpaceItemProject[]>(() => {
  return (sharing.value?.projects ?? []).filter(project => project.canAdd)
})

const replaceable = computed<ProjectItem[]>(() => {
  return (list.value?.items ?? []).filter((projectItem) => {
    return projectItem.kind === props.item.kind
  })
})

const canAdd = computed<boolean>(() => {
  return Boolean(projectId.value)
    && !sharing.value?.isOff
    && !sharing.value?.holdsGoogleData
    && !isPending.value
    && listStatus.value === 'success'
})

watch(sharing, () => {
  if (projects.value.some(({ id }) => id === projectId.value)) {
    return
  }

  projectId.value = projects.value.find(({ id }) => {
    return id === sharing.value?.suggestedProjectId
  })?.id ?? projects.value[0]?.id ?? ''
}, { immediate: true })

watch([projectId, list], () => {
  const added = sharing.value?.addedItems.filter((addedItem) => {
    return addedItem.projectId === projectId.value
  }) ?? []

  replaces.value = replaceable.value.find(({ id }) => {
    return added.some(({ itemId }) => itemId === id)
  })?.id ?? ''
}, { immediate: true })

watch(projectId, async (id) => {
  if (id) {
    await refreshList()
  }
}, { immediate: true })

async function onAdd() {
  if (!canAdd.value) {
    return
  }

  const isReplaced = Boolean(replaces.value)
  const project = projects.value.find(({ id }) => id === projectId.value)

  if (await add(props.item, replaces.value || undefined)) {
    useSuccessMessage(isReplaced
      ? `${project?.name} has the new version`
      : `Added to ${project?.name}`)
    emit('close')
  }
}
</script>
