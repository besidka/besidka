<template>
  <li
    class="
      list-row items-center gap-3 group py-3 sm:py-2 relative
      [&:has(details[open])]:z-30
    "
    :class="{ 'bg-base-200': isSelected }"
  >
    <Transition
      enter-active-class="transition-all duration-150"
      leave-active-class="transition-all duration-150"
      enter-from-class="opacity-0 w-0 overflow-hidden"
      leave-to-class="opacity-0 w-0 overflow-hidden"
    >
      <div
        v-if="isSelectionMode"
        class="flex items-center"
      >
        <input
          type="checkbox"
          class="checkbox checkbox-sm"
          :checked="isSelected"
          @click="onToggleSelect"
        >
      </div>
    </Transition>

    <div class="list-col-grow flex-1 min-w-0">
      <NuxtLink
        :to="`/chats/${chat.slug}`"
        class="link no-underline rounded-box block truncate py-1 font-medium"
        :class="{ 'pointer-events-none': isSelectionMode }"
        @click.prevent="isSelectionMode && onToggleSelect($event)"
      >
        {{ chat.title || 'Untitled Chat' }}
      </NuxtLink>
      <p
        v-if="chat.snippet"
        data-testid="chat-row-snippet"
        class="truncate text-xs opacity-70 mt-0.5"
      >
        <template
          v-for="(segment, segmentIndex) in snippetSegments"
          :key="segmentIndex"
        >
          <mark
            v-if="segment.highlight"
            class="bg-transparent text-primary font-medium"
          >{{ segment.text }}</mark>
          <template v-else>{{ segment.text }}</template>
        </template>
      </p>
      <div class="grid gap-2 mt-0.5">
        <span class="text-xs text-base-content/70 truncate">
          {{ activityAge }}
        </span>
        <span
          v-if="chat.matchedIn === 'content'"
          data-testid="chat-content-match-badge"
          class="badge badge-ghost badge-sm gap-1"
        >
          <Icon name="lucide:message-square-text" size="10" />
          In messages
        </span>
        <span
          v-if="chat.projectName"
          class="badge badge-ghost badge-sm gap-1"
        >
          <Icon name="lucide:folder" size="10" />
          {{ chat.projectName }}
        </span>
        <span
          v-if="chat.shared"
          data-testid="chat-shared-badge"
          class="badge badge-ghost badge-sm gap-1"
        >
          <Icon name="lucide:link" size="10" />
          Shared
        </span>
        <HistoryArtifactBadge :count="chat.artifactCount" />
        <span
          v-if="isMemoryExcluded"
          v-tooltip="CHAT_MEMORY_EXCLUSION_HELPER"
          data-testid="chat-memory-excluded-badge"
          class="badge badge-ghost badge-sm gap-1"
        >
          <Icon :name="CHAT_MEMORY_EXCLUSION_ICON" size="10" />
          {{ CHAT_MEMORY_EXCLUSION_INDICATOR }}
        </span>
      </div>
    </div>

    <HistoryActionsDropdown
      :chat="chat"
      :is-selection-mode="isSelectionMode"
      :variant="variant"
      @pin="onPin"
      @rename="onRename"
      @delete="onDelete"
      @select="onEnterSelect"
      @add-to-project="onAddToProject"
      @remove-from-project="onRemoveFromProject"
      @cancel-sharing="onCancelSharing"
    />
  </li>
</template>

<script setup lang="ts">
import type { HistoryChat } from '#shared/types/history.d'
import { formatActivityAge } from '#shared/utils/date-groups'
import { splitSnippetSegments } from '#shared/utils/search'

const props = withDefaults(
  defineProps<{
    chat: HistoryChat
    isSelectionMode: boolean
    isSelected: boolean
    index: number
    variant?: 'default' | 'shared'
  }>(),
  {
    variant: 'default',
  },
)

const emit = defineEmits<{
  pin: [chatId: string]
  rename: [chat: HistoryChat]
  delete: [chatId: string, slug: string]
  select: [chatId: string, index: number, shiftKey: boolean]
  enterSelect: [chatId: string, index: number]
  addToProject: [chat: HistoryChat]
  removeFromProject: [chatId: string, slug: string]
  cancelSharing: [chatId: string, slug: string]
}>()

const { isChatMemoryExcluded } = useChatMemoryExclusion()

const isMemoryExcluded = computed<boolean>(() => {
  return isChatMemoryExcluded(props.chat.slug, props.chat.memoryExcluded)
})

const activityAge = computed(() => {
  return formatActivityAge(new Date(props.chat.activityAt))
})

const snippetSegments = computed(() => {
  return props.chat.snippet ? splitSnippetSegments(props.chat.snippet) : []
})

function onToggleSelect(event: MouseEvent) {
  emit('select', props.chat.id, props.index, event.shiftKey)
}

function onEnterSelect() {
  emit('enterSelect', props.chat.id, props.index)
}

function onPin() {
  emit('pin', props.chat.id)
}

function onRename() {
  emit('rename', props.chat)
}

function onDelete() {
  emit('delete', props.chat.id, props.chat.slug)
}

function onAddToProject() {
  emit('addToProject', props.chat)
}

function onRemoveFromProject() {
  emit('removeFromProject', props.chat.id, props.chat.slug)
}

async function onCancelSharing() {
  const result = await useConfirm({
    text: 'Cancel sharing for this chat?',
    alert: true,
    actions: ['Cancel sharing'],
  })

  if (!result) {
    return
  }

  emit('cancelSharing', props.chat.id, props.chat.slug)
}
</script>
