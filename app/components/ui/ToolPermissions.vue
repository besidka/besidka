<template>
  <div
    class="grid grid-cols-1 gap-3"
    data-testid="tool-permissions"
  >
    <section
      v-for="group in viewGroups"
      :key="group.id"
      class="rounded-box border border-base-content/10"
      :aria-labelledby="`${idPrefix}-${group.id}-label`"
      :data-testid="`tool-permissions-group-${group.id}`"
    >
      <header class="flex flex-wrap items-center justify-between gap-2 p-2">
        <p
          v-if="!group.tools.length"
          :id="`${idPrefix}-${group.id}-label`"
          class="flex min-h-11 min-w-0 items-center px-2 text-sm font-bold sm:min-h-8"
        >
          <span class="truncate">{{ group.label }}</span>
        </p>
        <button
          v-else
          type="button"
          class="btn btn-ghost btn-sm hitslop min-h-11 min-w-0 justify-start gap-2 px-2 sm:min-h-8"
          :aria-expanded="group.isOpen"
          :aria-controls="`${idPrefix}-${group.id}-tools`"
          :data-testid="`tool-permissions-group-toggle-${group.id}`"
          @click="toggleGroup(group.id)"
        >
          <Icon
            name="lucide:chevron-right"
            size="16"
            class="shrink-0 transition-transform motion-reduce:transition-none"
            :class="{ 'rotate-90': group.isOpen }"
            aria-hidden="true"
          />
          <span
            :id="`${idPrefix}-${group.id}-label`"
            class="truncate font-bold"
          >
            {{ group.label }}
          </span>
          <span
            class="badge badge-soft badge-sm"
            :aria-label="`${group.tools.length} tools`"
          >
            {{ group.tools.length }}
          </span>
        </button>
        <select
          v-if="group.tools.length"
          class="select select-sm w-full pointer-coarse:h-12 sm:w-44"
          :aria-label="`Permission for all ${group.label} tools`"
          :value="group.mode"
          :disabled="isBusy"
          :data-testid="`tool-permissions-group-select-${group.id}`"
          @change="onGroupChange(group, $event)"
        >
          <option
            v-if="group.mode === 'custom'"
            value="custom"
            disabled
          >
            Custom
          </option>
          <option
            v-for="mode in group.selectableModes"
            :key="mode"
            :value="mode"
          >
            {{ modeLabels[mode] ?? TOOL_PERMISSION_MODE_LABELS[mode] }}
          </option>
        </select>
      </header>
      <div
        v-if="group.description || group.warning || group.error"
        class="grid gap-2 px-3 pb-3"
      >
        <p
          v-if="group.description"
          class="text-xs text-base-content/60"
        >
          {{ group.description }}
        </p>
        <div
          v-if="group.warning"
          class="alert alert-warning alert-soft items-start gap-2 text-xs"
          :data-testid="`tool-permissions-group-warning-${group.id}`"
        >
          <Icon
            name="lucide:triangle-alert"
            size="16"
            class="mt-px shrink-0"
            aria-hidden="true"
          />
          <span class="min-w-0 break-words">{{ group.warning }}</span>
        </div>
        <div
          v-if="group.error"
          class="alert alert-error alert-soft items-center gap-2 text-xs"
          role="alert"
          :data-testid="`tool-permissions-group-error-${group.id}`"
        >
          <Icon
            name="lucide:circle-alert"
            size="16"
            class="shrink-0"
            aria-hidden="true"
          />
          <span class="min-w-0 break-words">{{ group.error }}</span>
          <button
            type="button"
            class="btn btn-sm hitslop"
            :data-testid="`tool-permissions-group-retry-${group.id}`"
            @click="emit('retryGroup', group.id)"
          >
            Retry
          </button>
        </div>
      </div>
      <ul
        v-show="group.isOpen"
        :id="`${idPrefix}-${group.id}-tools`"
        class="grid grid-cols-1"
        :data-testid="`tool-permissions-group-tools-${group.id}`"
      >
        <li
          v-for="tool in group.tools"
          :key="tool.name"
          class="flex flex-col gap-3 border-t border-base-content/10 px-4 py-3 sm:flex-row sm:items-start sm:justify-between"
          data-testid="tool-permissions-row"
          :data-tool-name="tool.name"
        >
          <div class="grid min-w-0 gap-1 sm:flex-1">
            <slot
              name="tool"
              :tool="tool"
            >
              <span class="wrap-anywhere text-sm leading-snug">
                {{ tool.title }}
              </span>
            </slot>
          </div>
          <UiToolPermissionsModeControl
            :label="tool.title"
            :mode="tool.mode"
            :modes="tool.modes"
            :unavailable-hint="tool.unavailableHint"
            :mode-hints="tool.modeHints"
            :mode-labels="modeLabels"
            :is-busy="isBusy"
            @select="emit('setTools', [{ name: tool.name, mode: $event }])"
          />
        </li>
      </ul>
    </section>
  </div>
</template>

<script setup lang="ts">
import { TOOL_PERMISSION_MODES } from '#shared/utils/tool-approval-policy'
import type { ToolPermissionMode } from '#shared/utils/tool-approval-policy'
import {
  TOOL_PERMISSION_GROUP_COLLAPSE_AFTER,
  TOOL_PERMISSION_MODE_LABELS,
  getGroupModeChanges,
  getGroupSelectableModes,
  getToolGroupMode,
} from '~/utils/tool-permissions'
import type {
  ToolPermissionChange,
  ToolPermissionGroup,
  ToolPermissionGroupMode,
} from '~/utils/tool-permissions'

interface ToolPermissionGroupView extends ToolPermissionGroup {
  isOpen: boolean
  mode: ToolPermissionGroupMode
  selectableModes: ToolPermissionMode[]
}

const props = withDefaults(defineProps<{
  groups: ToolPermissionGroup[]
  isBusy?: boolean
  collapseAfter?: number
  /** Other words for the modes, when a rule of somebody else is set. */
  modeLabels?: Partial<Record<ToolPermissionMode, string>>
}>(), {
  modeLabels: () => ({}),
  isBusy: false,
  collapseAfter: TOOL_PERMISSION_GROUP_COLLAPSE_AFTER,
})

const emit = defineEmits<{
  setTools: [changes: ToolPermissionChange[]]
  setGroup: [
    groupId: string,
    mode: ToolPermissionMode,
    changes: ToolPermissionChange[],
  ]
  retryGroup: [groupId: string]
}>()

const idPrefix = useId()
const toggledGroups = shallowRef<Set<string>>(new Set())

const viewGroups = computed<ToolPermissionGroupView[]>(() => {
  return props.groups
    .filter(group => group.tools.length > 0 || Boolean(group.error))
    .map((group) => {
      const isOpenByDefault = group.tools.length <= props.collapseAfter

      return {
        ...group,
        isOpen: toggledGroups.value.has(group.id)
          ? !isOpenByDefault
          : isOpenByDefault,
        mode: getToolGroupMode(group.tools.map(tool => tool.mode)),
        selectableModes: getGroupSelectableModes(group.tools),
      }
    })
})

function toggleGroup(groupId: string) {
  const next = new Set(toggledGroups.value)

  if (next.has(groupId)) {
    next.delete(groupId)
  } else {
    next.add(groupId)
  }

  toggledGroups.value = next
}

function readMode(event: Event): ToolPermissionMode | null {
  const value = event.target instanceof HTMLSelectElement
    ? event.target.value
    : ''

  return (TOOL_PERMISSION_MODES as readonly string[]).includes(value)
    ? value as ToolPermissionMode
    : null
}

function onGroupChange(group: ToolPermissionGroupView, event: Event) {
  const mode = readMode(event)

  if (event.target instanceof HTMLSelectElement) {
    event.target.value = group.mode
  }

  if (!mode) {
    return
  }

  const changes = getGroupModeChanges(group.tools, mode)

  if (changes.length > 0) {
    emit('setGroup', group.id, mode, changes)
  }
}
</script>
