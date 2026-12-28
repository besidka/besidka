<template>
  <UiBubble
    class="mb-4 !block bg-base-100 dark:bg-base-100/10 shadow-none"
    :class="{
      'opacity-70 pointer-events-none': isLoading,
    }"
  >
    <div class="flex items-start justify-between gap-4">
      <div class="min-w-0">
        <h2 class="text-sm font-semibold">
          Project instructions
        </h2>
        <p class="mt-1 text-sm opacity-70">
          {{ isReadOnly
            ? 'They apply to your chats in this project. People who can edit '
              + 'the project write them.'
            : 'These instructions apply to future messages in chats assigned '
              + 'to this project.' }}
        </p>
      </div>
      <div
        v-if="hasInstructions"
        class="badge badge-ghost badge-sm shrink-0"
      >
        Active
      </div>
    </div>

    <template v-if="isReadOnly">
      <p
        v-if="hasInstructions"
        class="mt-4 max-h-[min(300px,33dvh)] overflow-y-auto whitespace-pre-wrap rounded-box bg-base-200/60 px-4 py-3 text-sm wrap-anywhere"
        tabindex="0"
        data-testid="project-instructions-text"
      >
        {{ modelValue }}
      </p>
      <p
        v-else
        class="mt-4 rounded-box bg-base-200/60 px-4 py-3 text-sm opacity-70"
        data-testid="project-instructions-empty"
      >
        No instructions yet.
      </p>
    </template>
    <textarea
      v-else
      ref="textarea"
      v-model="input"
      class="
        textarea textarea-bordered mt-4 min-h-36 w-full
        resize-none max-h-[min(300px,33dvh)] overflow-y-auto
      "
      placeholder="Example: Always answer as a senior TypeScript engineer.
Keep replies concise and production-focused."
      @keydown="onKeydown"
      @beforeinput="onBeforeInput"
      @paste="onPaste"
    />

    <p
      v-if="updatedAt"
      class="mt-3 flex flex-wrap gap-x-2 text-xs text-base-content/70"
      data-testid="project-instructions-updated"
    >
      <span>Last changed by {{ updatedByName || 'a former member' }}</span>
      <UiLocalDate :value="updatedAt" with-time />
    </p>

    <div
      v-if="conflict"
      role="alert"
      class="mt-4 grid gap-3 rounded-box bg-warning/10 px-4 py-3"
      data-testid="project-instructions-conflict"
    >
      <div class="grid gap-1">
        <h3 class="text-sm font-bold">Your text is not saved yet</h3>
        <p class="text-sm">
          {{ conflict.updatedByName || 'Somebody' }} changed the instructions
          while you were editing. This is the saved version:
        </p>
      </div>
      <p
        class="max-h-[min(300px,33dvh)] overflow-y-auto whitespace-pre-wrap rounded-box bg-base-100 px-4 py-3 text-sm wrap-anywhere"
        tabindex="0"
        data-testid="project-instructions-conflict-text"
      >
        {{ conflict.instructions || 'The instructions are empty now.' }}
      </p>
      <div class="flex flex-wrap items-center gap-3">
        <button
          type="button"
          class="btn btn-sm hitslop normal-case"
          :disabled="isSaving"
          data-testid="project-instructions-take-theirs"
          @click="emit('takeTheirs')"
        >
          Use the saved version
        </button>
        <button
          type="button"
          class="btn btn-primary btn-sm hitslop normal-case"
          :disabled="isSaving"
          data-testid="project-instructions-keep-mine"
          @click="emit('keepMine')"
        >
          Replace it with mine
        </button>
      </div>
    </div>

    <div
      v-if="!isReadOnly && !conflict"
      class="mt-3 flex flex-wrap items-center justify-between gap-3"
    >
      <p class="text-xs text-base-content/70">
        Leave empty to disable project-specific instructions.
      </p>
      <button
        type="button"
        data-testid="save-project-instructions"
        class="btn btn-primary btn-sm max-sm:btn-block"
        :disabled="!isDirty || isSaving"
        @click="emit('save')"
      >
        <span
          v-if="isSaving"
          class="loading loading-spinner loading-xs"
        />
        <span v-else>
          Save instructions
        </span>
      </button>
    </div>
  </UiBubble>
</template>

<script setup lang="ts">
import type { ProjectInstructionsConflict } from '~/types/projects.d'

const props = defineProps<{
  modelValue: string
  isLoading: boolean
  isSaving: boolean
  hasInstructions: boolean
  isDirty: boolean
  isReadOnly?: boolean
  /** Set for a project that other people can change too. */
  updatedAt?: string | null
  updatedByName?: string | null
  conflict?: ProjectInstructionsConflict | null
}>()

const emit = defineEmits<{
  'save': []
  'takeTheirs': []
  'keepMine': []
  'update:modelValue': [value: string]
}>()

const { textarea, input } = useTextareaAutosize({
  input: shallowRef(props.modelValue),
})

const { onPaste, onKeydown, onBeforeInput } = useMarkdownTextarea(textarea, {
  continueListsOnEnter: () => true,
})

watch(() => props.modelValue, (value) => {
  if (input.value === value) {
    return
  }

  input.value = value
}, { immediate: true })

watch(input, (value) => {
  if (value === props.modelValue) {
    return
  }

  emit('update:modelValue', value)
})
</script>
