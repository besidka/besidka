<template>
  <div class="flex px-4 pb-2">
    <div
      class="flex max-w-full flex-wrap items-center gap-x-3 gap-y-2 sm:flex-nowrap rounded-box border border-base-300 bg-base-100 px-3 py-1.5 text-sm shadow-sm"
      role="status"
      data-testid="voice-call-notice"
      :data-kind="notice.kind"
    >
      <span
        class="flex min-w-0 flex-1 basis-48 items-start gap-2 sm:basis-auto"
      >
        <Icon
          :name="iconName"
          class="mt-0.5 size-4 shrink-0 text-base-content/70"
          aria-hidden="true"
        />
        <span class="min-w-0">
          {{ text }}
          <NuxtLink
            v-if="notice.kind === 'first-use'"
            to="/privacy-policy#voice-chats"
            class="link link-accent"
            target="_blank"
          >
            Privacy Policy
          </NuxtLink>
        </span>
      </span>
      <span class="ms-auto flex shrink-0 gap-3">
        <button
          v-if="notice.kind === 'first-use'"
          type="button"
          class="btn btn-xs btn-primary min-h-8 hitslop"
          data-testid="voice-call-notice-start"
          @pointerdown.prevent
          @click="emit('start')"
        >
          Start talking
        </button>
        <NuxtLink
          v-if="notice.kind === 'no-key'"
          :to="`/profile/keys?provider=${notice.model?.route ?? 'openai'}`"
          class="btn btn-xs btn-primary min-h-8 hitslop"
          data-testid="voice-call-notice-add-key"
        >
          Add a key
        </NuxtLink>
        <NuxtLink
          v-if="notice.kind === 'pick-model'"
          to="/profile/preferences"
          class="btn btn-xs btn-primary min-h-8 hitslop"
          data-testid="voice-call-notice-pick-model"
        >
          Open Preferences
        </NuxtLink>
        <NuxtLink
          v-if="notice.kind === 'failed' && notice.keyProvider"
          :to="`/profile/keys?provider=${notice.keyProvider}`"
          class="btn btn-xs btn-primary min-h-8 hitslop"
          data-testid="voice-call-notice-open-keys"
        >
          Open API Keys
        </NuxtLink>
        <button
          type="button"
          class="btn btn-xs btn-ghost min-h-8 hitslop"
          data-testid="voice-call-notice-dismiss"
          @click="emit('dismiss')"
        >
          {{ notice.kind === 'first-use' ? 'Not now' : 'Dismiss' }}
        </button>
      </span>
    </div>
  </div>
</template>

<script setup lang="ts">
import type { VoiceChatEndReason } from '#shared/utils/voice-chat'
import { VOICE_CHAT_PROVIDER_NAMES } from '#shared/utils/voice-chat'
import type { VoiceCallNotice } from '~/types/voice-call'
import { isIosInstalledApp } from '~/composables/ios-in-app-browser'

const props = defineProps<{
  notice: VoiceCallNotice
}>()

const emit = defineEmits<{
  start: []
  dismiss: []
}>()

const ENDED_TEXT: Partial<Record<VoiceChatEndReason, string>> = {
  'idle': 'The voice chat ended after a few minutes of silence.',
  'limit': 'The voice chat ended at the 30-minute limit. You can start '
    + 'a new one.',
  'connection-lost': 'The voice chat ended: the connection was lost.',
  'error': 'The voice chat ended: the microphone was disconnected.',
}

const iconName = computed<string>(() => {
  switch (props.notice.kind) {
    case 'denied':
    case 'unavailable':
    case 'busy':
      return 'lucide:mic-off'
    case 'failed':
      return 'lucide:circle-alert'
    case 'no-key':
      return 'lucide:key-round'
    default:
      return 'lucide:audio-lines'
  }
})

const text = computed<string>(() => {
  const notice = props.notice

  switch (notice.kind) {
    case 'first-use':
      return `Your voice goes to ${notice.recipients} with your own key, `
        + 'together with the last messages of this chat and the answers it '
        + 'reads aloud. Besidka does not keep the audio.'
        + (notice.dataNote ? ` ${notice.dataNote}` : '')
    case 'no-key':
      return notice.model
        ? `Your voice chat model needs a key from ${
          notice.model.providerName}.`
        : `Voice chats need a key from ${VOICE_CHAT_PROVIDER_NAMES}.`
    case 'pick-model':
      return `Pick ${notice.modelName} (${notice.providerName}) in `
        + 'Preferences to use voice chats with your key.'
    case 'denied':
      return isIosInstalledApp()
        ? 'Microphone access is blocked. Start the voice chat again: iOS '
        + 'asks each time the app opens.'
        : 'Microphone access is blocked. Allow it in your browser\'s site '
          + 'settings, then start the voice chat again.'
    case 'unavailable':
      return 'This browser has no microphone for a voice chat.'
    case 'busy':
      return 'The microphone is in use by another app. Close it and try '
        + 'again.'
    case 'ended':
      return ENDED_TEXT[notice.reason] ?? 'The voice service ended this chat.'
    default:
      return `${notice.message.replace(/\.$/, '')}. ${notice.fix}`.trim()
  }
})
</script>
