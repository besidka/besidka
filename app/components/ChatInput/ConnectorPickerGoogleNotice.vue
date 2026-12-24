<template>
  <div
    class="alert alert-info alert-soft mx-3 mt-1 mb-2 items-start text-sm"
    data-testid="connector-picker-google-notice"
  >
    <Icon
      name="lucide:info"
      size="16"
      class="mt-0.5 shrink-0"
      aria-hidden="true"
    />
    <div class="grid min-w-0 gap-2">
      <div
        class="grid gap-2"
        role="status"
      >
        <p class="font-medium">
          {{ GOOGLE_NOTICE_TITLE }}
        </p>
        <p data-testid="connector-picker-google-notice-text">
          {{ note.detail }} {{ GOOGLE_NOTICE_RESTORE_LINE }}
        </p>
      </div>
      <div
        v-if="actions.length"
        class="flex flex-wrap items-center gap-2"
        data-testid="connector-picker-google-actions"
      >
        <template
          v-for="action in actions"
          :key="action.kind"
        >
          <NuxtLink
            v-if="action.kind === 'open-api-keys'"
            :to="action.path"
            class="btn btn-sm pointer-coarse:min-h-12"
            data-testid="connector-picker-google-action-keys"
            @click="emit('navigate')"
          >
            {{ action.label }}
          </NuxtLink>
          <button
            v-else-if="action.kind === 'choose-model'"
            type="button"
            class="btn btn-sm pointer-coarse:min-h-12"
            data-testid="connector-picker-google-action-model"
            @click="emit('choose-model')"
          >
            {{ action.label }}
          </button>
          <ProfileKeysGeminiPaidTier
            v-else
            class="w-full text-base-content"
          />
        </template>
      </div>
    </div>
  </div>
</template>

<script setup lang="ts">
import type { GoogleToolsNoteAction } from '#shared/utils/google-tools-availability'
import type { GoogleToolsWithheldNote } from '#shared/utils/google-tools-withheld'
import {
  GOOGLE_NOTICE_RESTORE_LINE,
  GOOGLE_NOTICE_TITLE,
} from '~/composables/composer-google-tools'

defineProps<{
  note: GoogleToolsWithheldNote
  actions: readonly GoogleToolsNoteAction[]
}>()

const emit = defineEmits<{
  'navigate': []
  'choose-model': []
}>()
</script>
