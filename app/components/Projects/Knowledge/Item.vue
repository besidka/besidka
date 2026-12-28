<template>
  <li
    class="
      rounded-box grid min-w-0 grid-cols-[minmax(0,1fr)_auto] items-center
      gap-x-3 gap-y-1 p-3 hover:bg-base-content/5
    "
    :data-item-id="item.id"
    data-testid="knowledge-item"
  >
    <button
      type="button"
      class="
        order-1 rounded-box min-w-0 text-left
        focus-visible:outline-none focus-visible:ring-2
        focus-visible:ring-accent
      "
      :class="{ hitslop: isReadOnly }"
      data-testid="knowledge-item-open"
      @click="emit('edit', item)"
    >
      <span
        v-tooltip="name"
        class="block truncate font-medium"
        data-testid="knowledge-item-name"
      >
        {{ name }}
      </span>
      <span
        v-if="item.description"
        class="block truncate text-xs text-base-content/60"
        data-testid="knowledge-item-description"
      >
        {{ item.description }}
      </span>
    </button>
    <div
      class="
        order-3 col-span-2 flex flex-wrap items-center gap-x-2 gap-y-1
        text-xs text-base-content/70
      "
    >
      <span
        class="badge badge-ghost badge-sm"
        data-testid="knowledge-item-type"
      >
        {{ typeLabel }}
      </span>
      <span
        v-if="isAlwaysIncluded && unsentReason"
        v-tooltip="unsentReason"
        class="badge badge-soft badge-warning badge-sm"
        data-testid="knowledge-item-unsent"
      >
        included, not sent now
      </span>
      <span
        v-else-if="isAlwaysIncluded"
        class="badge badge-soft badge-accent badge-sm"
        data-testid="knowledge-item-included"
      >
        always included
      </span>
      <span data-testid="knowledge-item-size">{{ sizeLabel }}</span>
      <span
        v-if="isMounted"
        data-testid="knowledge-item-updated"
      >
        {{ updatedLabel }}
      </span>
      <span
        v-else
        class="skeleton inline-block h-4 w-24"
        aria-hidden="true"
        data-testid="knowledge-item-updated-placeholder"
      />
      <span
        v-if="tokensLabel"
        data-testid="knowledge-item-tokens"
      >
        {{ tokensLabel }}
      </span>
      <span
        v-if="isReadOnly && item.extractStatus !== 'ready'"
        class="badge badge-soft badge-warning badge-sm"
        data-testid="knowledge-item-status"
      >
        {{ readOnlyStatus }}
      </span>
      <button
        v-else-if="item.extractStatus === 'failed'"
        type="button"
        class="badge badge-soft badge-error badge-sm cursor-pointer"
        data-testid="knowledge-item-status"
        @click="emit('edit', item)"
      >
        failed – retry
      </button>
      <button
        v-else-if="item.extractStatus === 'flagged'"
        v-tooltip="'Possible prompt injection, review it'"
        type="button"
        class="badge badge-soft badge-warning badge-sm cursor-pointer"
        data-testid="knowledge-item-status"
        @click="emit('edit', item)"
      >
        needs review
      </button>
      <span
        v-else
        class="badge badge-soft badge-sm"
        :class="item.extractStatus === 'ready'
          ? 'badge-success'
          : 'badge-warning'"
        data-testid="knowledge-item-status"
      >
        {{ item.extractStatus === 'ready' ? 'ready' : 'no text found' }}
      </span>
    </div>
    <div
      v-if="!isReadOnly"
      class="order-2 flex shrink-0 items-center gap-4"
    >
      <button
        v-if="isIncludeVisible"
        v-tooltip="item.pinned ? 'Stop always including' : 'Always include'"
        type="button"
        class="btn btn-ghost btn-ghost-legacy btn-sm btn-square hitslop"
        :class="{ 'btn-active text-accent': item.pinned }"
        :aria-label="`Always include ${name}`"
        :aria-pressed="item.pinned"
        :disabled="isPinning"
        data-testid="knowledge-item-include"
        @click="emit('toggle-include', item)"
      >
        <span
          v-if="isPinning"
          class="loading loading-spinner loading-xs"
        />
        <Icon
          v-else
          name="lucide:pin"
          size="16"
        />
      </button>
      <button
        type="button"
        class="btn btn-ghost btn-ghost-legacy btn-sm btn-square hitslop"
        :aria-label="`Edit ${name}`"
        data-testid="knowledge-item-edit"
        @click="emit('edit', item)"
      >
        <Icon
          name="lucide:pencil"
          size="16"
        />
      </button>
      <button
        type="button"
        class="btn btn-sm hitslop"
        :class="isCounting
          ? 'btn-error normal-case'
          : 'btn-ghost btn-ghost-legacy btn-square text-error'"
        :aria-label="isCounting ? activeLabel : `${removeVerb} ${name}`"
        :disabled="isRemoving"
        :data-countdown-state="isCounting ? 'counting' : 'idle'"
        data-testid="knowledge-item-remove"
        @click="toggle"
        @keydown.esc="onEscape"
      >
        <span
          v-if="isRemoving"
          class="loading loading-spinner loading-xs"
        />
        <template v-else-if="isCounting">
          <UiCountdownRing
            :seconds-left="secondsLeft"
            :seconds="countdownSeconds"
            size="sm"
          />
          {{ cancelText }}
        </template>
        <Icon
          v-else
          name="lucide:trash-2"
          size="16"
        />
      </button>
      <span
        class="sr-only"
        aria-live="assertive"
        role="status"
      >
        {{ announcement }}
      </span>
    </div>
  </li>
</template>

<script setup lang="ts">
import type { KnowledgeItem } from '#shared/types/project-knowledge.d'
import { formatApproxTokens } from '#shared/utils/prompt-cache-estimate'

const props = defineProps<{
  item: KnowledgeItem
  tokens: number | null
  isRemoving?: boolean
  isPinning?: boolean
  /** The person may use the files of the project, but not change them. */
  isReadOnly?: boolean
  /** The project has the originals, so nothing stays in a library. */
  holdsFiles?: boolean
  /** Why the selected model does not get this always included item. */
  unsentReason?: string
}>()

const emit = defineEmits<{
  'edit': [item: KnowledgeItem]
  'remove': [item: KnowledgeItem]
  'toggle-include': [item: KnowledgeItem]
}>()

const isMounted = shallowRef<boolean>(false)

onMounted(() => {
  isMounted.value = true
})

const name = computed<string>(() => {
  return getKnowledgeItemName(props.item)
})

const removeVerb = computed<string>(() => {
  return isKnowledgeItemOnlyCopy(props.item, props.holdsFiles) ? 'Delete' : 'Remove'
})

const readOnlyStatus = computed<string>(() => {
  switch (props.item.extractStatus) {
    case 'flagged':
      return 'needs review'
    case 'failed':
      return 'failed'
    default:
      return 'no text found'
  }
})

const isIncludeVisible = computed<boolean>(() => {
  return props.item.pinned || canAlwaysIncludeKnowledgeItem(props.item)
})

const isAlwaysIncluded = computed<boolean>(() => {
  return props.item.pinned && canAlwaysIncludeKnowledgeItem(props.item)
})

const {
  isCounting,
  secondsLeft,
  seconds: countdownSeconds,
  cancelText,
  announcement,
  activeLabel,
  toggle,
  onEscape,
} = useCountdownConfirm({
  actionText: () => describeKnowledgeRemoval(props.item, props.holdsFiles),
  disabled: () => props.isRemoving,
  onConfirm: () => emit('remove', props.item),
})

const tokensLabel = computed<string | null>(() => {
  if (props.tokens === null) {
    return null
  }

  if (props.tokens === 0 && props.item.extractStatus !== 'ready') {
    return null
  }

  return `~${formatApproxTokens(props.tokens)} tokens`
})

const typeLabel = computed<string>(() => {
  return getKnowledgeItemTypeLabel(props.item)
})

const updatedLabel = computed<string>(() => {
  return `Updated ${formatMemoryUpdatedAge(new Date(props.item.updatedAt))}`
})

const sizeLabel = computed<string>(() => {
  return formatKnowledgeBytes(props.item.sizeBytes ?? props.item.textBytes)
})
</script>
