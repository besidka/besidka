<template>
  <ChatInputToolsMenuSection
    id="code"
    :label="CODE_EXECUTION_TOOL_LABEL"
    :is-highlighted="isHighlighted"
  >
    <ChatInputToolsMenuToggleRow
      v-tooltip="isBlocked ? RUN_CODE_BLOCKED_HINT : undefined"
      :label="CODE_EXECUTION_TOOL_LABEL"
      :icon="CODE_EXECUTION_TOOL_ICON"
      :hint="hint"
      hint-test-id="tools-code-execution-hint"
      :aria-label="CODE_EXECUTION_TOOL_LABEL"
      test-id="tools-code-execution-toggle"
      :model-value="!isBlocked && isEnabled"
      :disabled="isBlocked"
      :extra-described-by="isNoteVisible ? noteId : undefined"
      @update:model-value="onToggle"
    >
      <template #label-extra>
        <button
          type="button"
          class="inline-grid place-items-center size-5 rounded-full text-base-content/60 hover:text-accent cursor-pointer"
          aria-label="How Run code is billed"
          :aria-expanded="isNoteVisible"
          :aria-controls="noteId"
          data-testid="code-execution-info"
          @click.prevent="isNoteOpen = !isNoteOpen"
        >
          <Icon
            name="lucide:info"
            size="14"
          />
        </button>
      </template>
    </ChatInputToolsMenuToggleRow>
    <div
      v-if="isBlocked"
      class="px-2 pb-1.5 ml-8.5"
    >
      <p
        class="text-xs leading-4 text-base-content/60"
        data-testid="code-execution-blocked"
      >
        <ChatInputToolsMenuInlineButton
          data-testid="code-execution-open-permissions"
          @click="emit('open-permissions')"
        >
          Open Chat tool permissions
        </ChatInputToolsMenuInlineButton>
      </p>
    </div>
    <ChatInputToolsMenuReveal :is-open="isNoteVisible">
      <ChatInputToolsMenuInfoNote
        :id="noteId"
        class="mx-2 mt-1 ml-8.5"
        :class="isConfirming ? 'mb-0.5' : 'mb-2'"
        data-testid="code-execution-note"
      >
        {{ noteText }}
      </ChatInputToolsMenuInfoNote>
    </ChatInputToolsMenuReveal>
    <ChatInputToolsMenuReveal :is-open="isConfirming">
      <div
        role="group"
        aria-label="Confirm Run code"
        class="flex flex-wrap items-center gap-3 px-2 pt-1.5 pb-2 ml-8.5"
        data-testid="code-execution-confirm"
      >
        <button
          ref="confirmButton"
          type="button"
          class="btn btn-sm hitslop btn-accent"
          data-testid="code-execution-confirm-accept"
          @click="onConfirm"
        >
          Turn on
        </button>
        <button
          type="button"
          class="btn btn-sm hitslop btn-ghost btn-ghost-legacy"
          data-testid="code-execution-confirm-cancel"
          @click="onCancel"
        >
          Not now
        </button>
      </div>
    </ChatInputToolsMenuReveal>
  </ChatInputToolsMenuSection>
</template>

<script setup lang="ts">
import { RUN_CODE_BLOCKED_HINT } from '#shared/utils/run-code-request'

const props = withDefaults(defineProps<{
  isEnabled: boolean
  isBlocked?: boolean
  providerId?: string | null
  isHighlighted?: boolean
}>(), {
  isBlocked: false,
  providerId: null,
  isHighlighted: false,
})

const emit = defineEmits<{
  'toggle': [isOn: boolean]
  'open-permissions': []
}>()

const noteId = useId()
const runtimeConfigPublic = useRuntimeConfig().public
const confirmButton = useTemplateRef<HTMLButtonElement>('confirmButton')
const isNoteOpen = shallowRef<boolean>(false)
const isConfirming = shallowRef<boolean>(false)

const isNoteVisible = computed<boolean>(() => {
  return isNoteOpen.value || isConfirming.value
})

/**
 * The switch stays off until the confirmation: a send reads `isEnabled`, so
 * a switch that looked on while it waited sent the message without Run code
 * (BES-579).
 */
const hint = computed<string>(() => {
  if (props.isBlocked) {
    return 'Blocked in Chat tool permissions'
  }

  return isConfirming.value
    ? 'Off until you confirm below'
    : 'For the next message only'
})

const noteText = computed<string>(() => {
  return getCodeExecutionNote(props.providerId, runtimeConfigPublic)
})

watch(() => [props.providerId, props.isBlocked], () => {
  isConfirming.value = false
})

async function onToggle(isOn: boolean) {
  if (props.isBlocked) {
    return
  }

  if (!isOn) {
    isConfirming.value = false
    emit('toggle', false)

    return
  }

  if (!props.providerId || readCodeExecutionConfirmed(props.providerId)) {
    emit('toggle', true)

    return
  }

  isConfirming.value = true

  await nextTick()

  confirmButton.value?.focus({ preventScroll: true })
}

function onConfirm() {
  if (props.providerId) {
    writeCodeExecutionConfirmed(props.providerId)
  }

  isConfirming.value = false
  emit('toggle', true)
}

function onCancel() {
  isConfirming.value = false
}
</script>
