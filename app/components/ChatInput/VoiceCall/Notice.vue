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
            v-if="isFirstUse"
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
          v-if="isFirstUse"
          type="button"
          class="btn btn-xs btn-primary min-h-8 hitslop"
          data-testid="voice-call-notice-start"
          @pointerdown.prevent
          @click="emit('start')"
        >
          Start talking
        </button>
        <NuxtLink
          v-if="addKeyPath"
          :to="addKeyPath"
          class="btn btn-xs btn-primary min-h-8 hitslop"
          data-testid="voice-call-notice-add-key"
        >
          Add a key
        </NuxtLink>
        <NuxtLink
          v-if="isPreferencesNeeded"
          to="/profile/preferences#voice-input"
          class="btn btn-xs btn-primary min-h-8 hitslop"
          data-testid="voice-call-notice-pick-model"
        >
          Open Preferences
        </NuxtLink>
        <NuxtLink
          v-if="problemKeyPath"
          :to="problemKeyPath"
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
          {{ isFirstUse ? 'Not now' : 'Dismiss' }}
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

const {
  organization,
  askedPeople,
  getKeysPath,
  describeKeyOwner,
} = useKeyAccess()

const ENDED_TEXT: Partial<Record<VoiceChatEndReason, string>> = {
  'idle': 'The voice chat ended after a few minutes of silence.',
  'limit': 'The voice chat ended at the 30-minute limit. You can start '
    + 'a new one.',
  'connection-lost': 'The voice chat ended: the connection was lost.',
  'replaced': 'The voice chat ended: you started another one in a different '
    + 'tab or on another device.',
  'access-ended': 'The voice chat ended: you are no longer a member of its '
    + 'organization.',
  'error': 'The voice chat ended: the microphone was disconnected.',
}

const isFirstUse = computed<boolean>(() => {
  return ['first-use', 'first-use-chained'].includes(props.notice.kind)
})

const isPreferencesNeeded = computed<boolean>(() => {
  return ['pick-model', 'pick-dictation', 'no-device-voice']
    .includes(props.notice.kind)
})

const missingKeyProvider = computed<string | null>(() => {
  switch (props.notice.kind) {
    case 'no-key':
      return props.notice.model?.route ?? 'openai'
    case 'no-speech-key':
      return props.notice.route
    default:
      return null
  }
})

const addKeyPath = computed<string | null>(() => {
  return missingKeyProvider.value
    ? getKeysPath({ provider: missingKeyProvider.value })
    : null
})

const problemKeyPath = computed<string | null>(() => {
  const { notice } = props

  return notice.kind === 'failed' && notice.keyProvider
    ? getKeysPath({ provider: notice.keyProvider })
    : null
})

const askForKeyText = computed<string>(() => {
  return addKeyPath.value ? '' : ` Ask ${askedPeople.value} to add one.`
})

const chainedKeyText = computed<string>(() => {
  return organization.value ? 'the key of its provider' : 'your own key'
})

const iconName = computed<string>(() => {
  switch (props.notice.kind) {
    case 'denied':
    case 'unavailable':
    case 'busy':
      return 'lucide:mic-off'
    case 'failed':
      return 'lucide:circle-alert'
    case 'no-key':
    case 'no-speech-key':
      return 'lucide:key-round'
    default:
      return 'lucide:audio-lines'
  }
})

const text = computed<string>(() => {
  const notice = props.notice

  switch (notice.kind) {
    case 'first-use':
      return `Your voice goes to ${notice.recipients} with ${
        describeKeyOwner(notice.keyProviderId)
      }, together with the last messages of this chat and the answers it `
      + 'reads aloud. Besidka does not keep the audio.'
      + (notice.dataNote ? ` ${notice.dataNote}` : '')
    case 'first-use-chained':
      return `Your voice goes to ${notice.dictation} to be written down. `
        + (notice.speech
          ? `The answers go to ${notice.speech} to be read aloud. Each uses `
          + `${chainedKeyText.value}. `
          : `It uses ${chainedKeyText.value}. This device reads the answers aloud, so `
            + 'their text goes to no voice provider. ')
          + `Besidka does not keep the audio. ${notice.dataNote}`.trim()
    case 'pick-dictation':
      return 'Pick a dictation model in Preferences. A voice chat uses it to '
        + 'write down what you say.'
    case 'no-speech-key':
      return `Your read aloud model needs a key from ${notice.providerName}.`
        + askForKeyText.value
    case 'no-device-voice':
      return 'This device has no installed voice for the language of the '
        + 'voice chat. Pick a read aloud model in Preferences.'
    case 'no-key':
      return notice.model
        ? `Your voice chat model needs a key from ${
          notice.model.providerName}.${askForKeyText.value}`
        : `Voice chats need a key from ${VOICE_CHAT_PROVIDER_NAMES}${
          notice.isDictationKeyEnough
            ? ', or any key with a dictation model'
            : ''}.${askForKeyText.value}`
    case 'pick-model':
      return `Pick ${notice.modelName} (${notice.providerName}) in `
        + `Preferences to use voice chats with ${
          organization.value ? 'the saved key' : 'your key'
        }.`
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
