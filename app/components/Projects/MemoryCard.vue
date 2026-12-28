<template>
  <UiBubble class="mb-4 !block bg-base-100 dark:bg-base-100/10 shadow-none">
    <div class="flex items-start justify-between gap-4">
      <div class="min-w-0">
        <h2 class="text-sm font-semibold">
          {{ isShared ? 'My notes in this project' : 'Project memory' }}
        </h2>
        <p
          v-if="isShared"
          class="mt-1 text-sm opacity-70"
          data-testid="project-memory-private"
        >
          Only you see them. Besidka keeps them from your own chats in this
          project.
        </p>
        <p
          v-if="isOffByOrganization"
          class="mt-1 text-sm opacity-70"
          data-testid="project-memory-organization-off"
        >
          {{ space?.name }}
          {{ isFeatureGroupBlocked('memory') ? 'cannot use' : 'turned off' }}
          project memory. Chats here do not use it. You can still open and
          delete what is saved.
        </p>
        <p
          v-else-if="automaticUpdates"
          class="mt-1 text-sm opacity-70"
          data-testid="project-memory-hint"
        >
          Updates automatically after chats in this project. Change it with
          Automatic updates below.
        </p>
        <p
          v-else-if="autoUpdateSource === 'project'"
          class="mt-1 text-sm opacity-70"
          data-testid="project-memory-hint"
        >
          Automatic updates are off for this project. Use Refresh memory, or
          change Automatic updates below.
        </p>
        <p
          v-else
          class="mt-1 text-sm opacity-70"
          data-testid="project-memory-hint"
        >
          Automatic updates are off. Use Refresh memory, turn on Automatic
          updates below, or turn on Generate memory from chats in
          <NuxtLink
            to="/profile/memory"
            class="link"
            data-testid="project-memory-settings-link"
          >Memory settings</NuxtLink>.
        </p>
      </div>
      <div
        v-if="displayStatusBadge"
        v-tooltip="statusExplanation ?? undefined"
        class="badge badge-ghost badge-sm shrink-0"
        :class="statusBadgeClass"
        data-testid="project-memory-status"
      >
        {{ statusLabel }}
        <span
          v-if="statusExplanation"
          class="sr-only"
          data-testid="project-memory-status-explanation"
        > {{ statusExplanation }}</span>
      </div>
    </div>

    <div
      v-if="metaLines.length"
      class="mt-2 text-xs text-base-content/70"
      data-testid="project-memory-meta"
    >
      <p
        v-for="line in metaLines"
        :key="line"
      >
        {{ line }}
      </p>
    </div>

    <div class="mt-4 grid gap-4">
      <p
        v-if="isDisabled"
        class="rounded-box bg-base-200/60 px-4 py-3 text-sm opacity-70"
        data-testid="project-memory-disabled"
      >
        {{ disabledText }}
      </p>
      <template v-else-if="card">
        <ProfileMemoryInstructBox
          v-if="!isOffByOrganization"
          :project-id="projectId"
          :model-id="card.memoryModel"
          @changed="emit('changed')"
        />
        <div
          v-if="hasEntries"
          class="grid gap-4"
          data-testid="project-memory-entries"
        >
          <p
            class="text-xs text-base-content/70"
            data-testid="project-memory-count"
          >
            {{ card.total }} of {{ card.limits.maxProjectEntries }}<span
              class="sr-only"
            > entries</span>
          </p>
          <ProfileMemoryEntriesEssentials
            heading="Essentials"
            :entries="essentialEntries"
            @select="openEntry"
          />
          <ProfileMemoryEntriesGroup
            v-for="group in otherGroups"
            :key="group.category"
            :category="group.category"
            :entries="group.entries"
            @select="openEntry"
          />
        </div>
        <p
          v-else-if="isUnavailable"
          class="rounded-box bg-base-200/60 px-4 py-3 text-sm opacity-70"
          data-testid="project-memory-unavailable"
        >
          Project memory can't be built right now. Add a supported API key on
          <SpaceKeysLink />, then refresh.
        </p>
        <template v-else-if="hasLegacyMemory">
          <p
            v-if="!isRefreshingStatus"
            class="rounded-box bg-base-200/60 px-4 py-3 text-sm opacity-70"
            data-testid="project-memory-unconverted"
          >
            Nothing converted into entries yet. Refresh memory to turn the
            earlier memory below into entries.
          </p>
        </template>
        <p
          v-else
          class="rounded-box bg-base-200/60 px-4 py-3 text-sm opacity-70"
          data-testid="project-memory-empty"
        >
          Nothing remembered for this project yet.
          {{ emptyStateGuidance }}
        </p>
        <details
          v-if="card.legacyMemory"
          class="collapse collapse-arrow rounded-box border border-base-200/80"
          data-testid="project-memory-legacy"
        >
          <summary class="collapse-title text-sm font-semibold">
            Earlier project memory (not converted yet)
          </summary>
          <div class="collapse-content">
            <div class="max-h-[min(300px,33dvh)] overflow-y-auto">
              <MDCCached
                :value="card.legacyMemory"
                :cache-key="legacyCacheKey"
                :components="messageComponents"
                :parser-options="{ highlight: false }"
                class="chat-markdown text-sm"
              />
            </div>
          </div>
        </details>
      </template>
    </div>

    <div
      v-if="card && !isOffByOrganization"
      class="mt-4 grid gap-2 border-t border-base-200/80 pt-4"
      data-testid="project-memory-auto-update"
    >
      <div class="flex flex-col gap-3 sm:flex-row sm:items-start sm:justify-between sm:gap-4">
        <div class="grid min-w-0 gap-1">
          <span
            :id="`${idPrefix}-auto-update-title`"
            class="text-sm font-bold"
          >Automatic updates</span>
          <span
            class="text-sm text-base-content/70"
            data-testid="project-memory-auto-update-state"
          >{{ autoUpdateCaption }}</span>
        </div>
        <div
          ref="autoUpdateControl"
          class="join shrink-0"
          role="radiogroup"
          :aria-labelledby="`${idPrefix}-auto-update-title`"
          :aria-busy="isSavingAutoUpdate"
          data-testid="project-memory-auto-update-control"
        >
          <input
            v-for="option in autoUpdateOptions"
            :key="option.value"
            type="radio"
            class="btn btn-sm join-item"
            :class="{ 'btn-active btn-primary': card.autoUpdate === option.value }"
            :name="`${idPrefix}-auto-update`"
            :value="option.value"
            :aria-label="option.label"
            :checked="card.autoUpdate === option.value"
            :disabled="isDisabled"
            :data-testid="`project-memory-auto-update-${option.value}`"
            @change="selectAutoUpdate(option.value)"
          >
        </div>
      </div>
    </div>

    <div
      v-if="card"
      class="
        mt-4 flex flex-col gap-3 border-t border-base-200/80 pt-4
        sm:flex-row sm:items-start sm:justify-between sm:gap-4
      "
      data-testid="project-memory-account"
    >
      <label class="flex min-w-0 cursor-pointer items-start justify-between gap-4 sm:flex-1">
        <span class="grid min-w-0 gap-1">
          <span
            :id="`${idPrefix}-account-title`"
            class="text-sm font-bold"
          >Use account memory</span>
          <span
            :id="`${idPrefix}-account-description`"
            class="text-sm text-base-content/70"
          >
            Share memory between this project and your chats outside of
            projects. When off, chats in this project use only
            {{ isShared ? 'the memory on this page' : 'project memory' }} and
            search only this project's chats.
          </span>
        </span>
        <input
          type="checkbox"
          class="toggle mt-1 shrink-0"
          :aria-labelledby="`${idPrefix}-account-title`"
          :aria-describedby="`${idPrefix}-account-description`"
          data-testid="project-memory-account-toggle"
          :checked="card.useAccountMemory"
          :disabled="isSavingAccountMemory"
          @change="onAccountMemoryChange"
        >
      </label>
      <NuxtLink
        to="/profile/memory"
        class="link shrink-0 text-sm"
        data-testid="view-account-memory"
      >
        View account memory
      </NuxtLink>
    </div>

    <div class="mt-3 flex flex-wrap items-center justify-end gap-3">
      <div class="max-sm:grid max-sm:w-full sm:flex sm:flex-row-reverse sm:items-center gap-2">
        <button
          v-if="!isDisabled && !isOffByOrganization"
          type="button"
          data-testid="refresh-project-memory"
          class="btn btn-primary btn-sm hitslop max-sm:btn-block max-sm:order-1"
          :disabled="isRefreshing || isToggling"
          @click="emit('refresh')"
        >
          <span
            v-if="isRefreshing"
            class="loading loading-spinner size-4"
          />
          <span v-else>
            Refresh memory
          </span>
        </button>
        <button
          v-if="card && !isDisabled && !isOffByOrganization"
          type="button"
          data-testid="project-memory-add"
          class="btn btn-ghost btn-ghost-legacy btn-sm hitslop max-sm:btn-block max-sm:order-2"
          @click="openCreate"
        >
          {{ isShared ? 'Add note' : 'Add memory' }}
        </button>
        <button
          v-if="!isDisabled || !isOffByOrganization"
          type="button"
          data-testid="toggle-project-memory"
          class="btn btn-sm hitslop max-sm:btn-block max-sm:order-3"
          :class="isDisabled ? 'btn-primary' : 'btn-ghost'"
          :disabled="isRefreshing || isToggling"
          @click="emit('toggle')"
        >
          <span
            v-if="isToggling"
            class="loading loading-spinner size-4"
          />
          <span v-else>
            {{ isDisabled ? 'Enable memory' : 'Disable memory' }}
          </span>
        </button>
        <NuxtLink
          :to="{
            path: '/profile/memory',
            query: { scope: 'project', project: projectId },
          }"
          class="btn btn-ghost btn-ghost-legacy btn-sm hitslop max-sm:btn-block max-sm:order-4"
          data-testid="manage-project-memory-entries"
        >
          Open in Memory
        </NuxtLink>
      </div>
    </div>

    <LazyProfileMemoryEntriesDetailModal
      v-if="card"
      v-model:open="isDetailOpen"
      :entry="selectedEntry"
      :limits="card.limits"
      :project-id="projectId"
      :taken-singleton-categories="takenSingletonCategories"
      :can-add-to-project="canAddToProject"
      :is-note="isShared"
      :back-label="isShared ? 'My notes' : 'Memory'"
      @changed="emit('changed')"
      @add-to-project="emit('add-to-project', $event)"
    />
  </UiBubble>
</template>

<script setup lang="ts">
import { alwaysInjectedMemoryCategories } from '#shared/utils/memory-policy'
import type { MemoryCategory, MemoryEntry } from '#shared/types/memory.d'
import type { MemoryEntryGroup } from '#shared/types/memory-api.d'
import type { ProjectMemoryCardResponse } from '#shared/types/project-memory.d'
import type { ProjectMemoryStatus } from '#shared/types/projects.d'
import type { ProjectAutoUpdate } from '#shared/utils/project-memory-auto-update'

const props = withDefaults(defineProps<{
  projectId: string
  card: ProjectMemoryCardResponse | null
  /** Other people can open the project, so the card says whose notes it has. */
  isShared?: boolean
  canAddToProject?: boolean
  isRefreshing: boolean
  isToggling: boolean
  isSavingAccountMemory?: boolean
  isSavingAutoUpdate?: boolean
}>(), {
  isShared: false,
  canAddToProject: false,
  isSavingAccountMemory: false,
  isSavingAutoUpdate: false,
})

const emit = defineEmits<{
  'refresh': []
  'toggle': []
  'changed': []
  'add-to-project': [note: MemoryEntry]
  'update-account-memory': [useAccountMemory: boolean]
  'update-auto-update': [autoUpdate: ProjectAutoUpdate]
}>()

const idPrefix = useId()
const { organization } = useKeyAccess()
const {
  space,
  isFeatureGroupBlocked,
  isFeatureGroupOff,
} = useSpacePolicy()

const { messageComponents } = useChatFormat()

const autoUpdateControl = useTemplateRef<HTMLElement>('autoUpdateControl')
const selectedEntry = shallowRef<MemoryEntry | null>(null)
const isDetailOpen = shallowRef<boolean>(false)

const autoUpdateOptions: { value: ProjectAutoUpdate, label: string }[] = [
  { value: 'inherit', label: 'Account setting' },
  { value: 'on', label: 'On' },
  { value: 'off', label: 'Off' },
]

const isOffByOrganization = computed<boolean>(() => {
  return isFeatureGroupOff('memory')
})

const automaticUpdates = computed<boolean>(() => {
  return props.card?.effectiveAutoUpdate ?? false
})

const autoUpdateSource = computed(() => {
  return props.card?.autoUpdateSource ?? 'account'
})

const autoUpdateCaption = computed<string>(() => {
  const state = automaticUpdates.value ? 'on' : 'off'

  if (autoUpdateSource.value === 'account') {
    return `Automatic updates: ${state} (from your account setting)`
  }

  if (!automaticUpdates.value && props.card?.autoUpdate === 'on') {
    return 'Automatic updates: off (memory is turned off in your account '
      + 'settings)'
  }

  return `Automatic updates: ${state} (set for this project)`
})

const memoryStatus = computed<ProjectMemoryStatus>(() => {
  return props.card?.memoryStatus ?? 'idle'
})

const isDisabled = computed<boolean>(() => {
  return memoryStatus.value === 'disabled'
})

const isUnavailable = computed<boolean>(() => {
  return memoryStatus.value === 'unavailable'
})

const isRefreshingStatus = computed<boolean>(() => {
  return memoryStatus.value === 'refreshing'
})

const hasLegacyMemory = computed<boolean>(() => {
  return !!props.card?.legacyMemory?.trim()
})

const displayStatusBadge = computed<boolean>(() => {
  if (!props.card) {
    return false
  }

  if (memoryStatus.value === 'idle') {
    return !hasEntries.value && !hasLegacyMemory.value
  }

  return memoryStatus.value !== 'ready'
})

const hasEntries = computed<boolean>(() => {
  return (props.card?.total ?? 0) > 0
})

const orderedGroups = computed<MemoryEntryGroup[]>(() => {
  const groups = props.card?.groups ?? []

  return memoryCategoryOrder.flatMap((category) => {
    return groups.filter((group) => {
      return group.category === category && group.entries.length > 0
    })
  })
})

function isEssentialCategory(category: MemoryCategory): boolean {
  return (alwaysInjectedMemoryCategories as readonly string[])
    .includes(category)
}

const essentialEntries = computed<MemoryEntry[]>(() => {
  return orderedGroups.value
    .filter(group => isEssentialCategory(group.category))
    .flatMap(group => group.entries)
})

const otherGroups = computed<MemoryEntryGroup[]>(() => {
  return orderedGroups.value.filter((group) => {
    return !isEssentialCategory(group.category)
  })
})

const takenSingletonCategories = computed<MemoryCategory[]>(() => {
  return [...new Set(essentialEntries.value.map(entry => entry.category))]
})

const legacyCacheKey = computed<string>(() => {
  return [
    'project-memory-legacy',
    props.projectId,
    props.card?.legacyMemory?.length ?? 0,
  ].join(':')
})

const statusLabel = computed<string>(() => {
  switch (memoryStatus.value) {
    case 'refreshing':
      return 'Refreshing'
    case 'stale':
      return 'Out of date'
    case 'failed':
      return 'Failed'
    case 'unavailable':
      return 'Unavailable'
    case 'disabled':
      return 'Disabled'
    default:
      return 'Empty'
  }
})

const statusExplanation = computed<string | null>(() => {
  if (memoryStatus.value !== 'stale') {
    return null
  }

  if (automaticUpdates.value) {
    return 'Updates automatically about 10 minutes after the last message '
      + 'in a chat, or use Refresh memory.'
  }

  return 'Not updated automatically. Use Refresh memory to update it.'
})

const disabledText = computed<string>(() => {
  if (isOffByOrganization.value) {
    return 'Project memory is off.'
  }

  return 'Project memory is off. Turn it on to keep it up to date from this '
    + 'project\'s chats.'
})

const emptyStateGuidance = computed<string>(() => {
  if (isOffByOrganization.value) {
    return ''
  }

  if (automaticUpdates.value) {
    return 'It will build up from chats in this project.'
  }

  return 'Use Refresh memory to build it from this project\'s chats.'
})

const statusBadgeClass = computed<string>(() => {
  switch (memoryStatus.value) {
    case 'refreshing':
      return 'badge-info badge-outline'
    case 'stale':
      return 'badge-warning badge-outline'
    case 'failed':
      return 'badge-error badge-outline'
    default:
      return ''
  }
})

const metaLines = computed<string[]>(() => {
  if (!props.card) {
    return []
  }

  const {
    memoryProvider,
    memoryModel,
    memoryUpdatedAt,
    memoryError,
  } = props.card
  const lines: string[] = []

  if (memoryProvider && memoryModel) {
    lines.push(`Model: ${memoryProvider} / ${memoryModel}`)
  }

  if (memoryUpdatedAt) {
    lines.push(`Updated ${formatMemoryUpdatedAge(new Date(memoryUpdatedAt))}`)
  }

  if (memoryError?.trim()) {
    lines.push(memoryError.trim())
  }

  return lines
})

function syncAutoUpdateRadios() {
  const radios = autoUpdateControl.value
    ?.querySelectorAll<HTMLInputElement>('input[type="radio"]')

  radios?.forEach((radio) => {
    radio.checked = radio.value === props.card?.autoUpdate
  })
}

watch(() => props.isSavingAutoUpdate, (isSaving) => {
  if (!isSaving) {
    syncAutoUpdateRadios()
  }
}, { flush: 'post' })

async function selectAutoUpdate(autoUpdate: ProjectAutoUpdate) {
  if (props.card?.autoUpdate === autoUpdate || props.isSavingAutoUpdate) {
    syncAutoUpdateRadios()

    return
  }

  if (autoUpdate === 'on') {
    const result = await useConfirm({
      text: 'Turn on automatic updates for this project?',
      subtitle: 'Besidka will update this project\'s memory in the '
        + `background on ${organization.value
          ? 'the API keys of this space'
          : 'your own API key'}, about 10 minutes after the last `
          + 'message in a chat. Only messages written from now on are read. '
          + 'Use Refresh memory to include earlier chats.',
      actions: ['Turn on'],
      labelDecline: 'Cancel',
    })

    if (!result) {
      syncAutoUpdateRadios()

      return
    }
  }

  emit('update-auto-update', autoUpdate)
}

function onAccountMemoryChange(event: Event) {
  const input = event.target as HTMLInputElement

  emit('update-account-memory', input.checked)
}

function openEntry(entry: MemoryEntry) {
  selectedEntry.value = entry
  isDetailOpen.value = true
}

function openCreate() {
  selectedEntry.value = null
  isDetailOpen.value = true
}
</script>
