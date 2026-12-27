<template>
  <div class="flex px-4 pb-2">
    <div
      class="flex max-w-full flex-wrap items-center gap-x-3 gap-y-2 sm:flex-nowrap rounded-box border border-base-300 bg-base-100 px-3 py-1.5 text-sm shadow-sm"
      role="status"
      data-testid="voice-input-notice"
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
        <span
          class="min-w-0"
          data-testid="voice-input-notice-text"
        >
          {{ text }}
          <NuxtLink
            v-if="notice.kind === 'first-use'"
            to="/privacy-policy#voice-input"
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
          data-testid="voice-input-notice-start"
          @pointerdown.prevent
          @click="emit('start')"
        >
          Start dictating
        </button>
        <button
          v-if="notice.kind === 'failed'"
          type="button"
          class="btn btn-xs btn-primary min-h-8 hitslop"
          data-testid="voice-input-notice-retry"
          @click="emit('retry')"
        >
          Retry
        </button>
        <NuxtLink
          v-if="addKeyPath"
          :to="addKeyPath"
          class="btn btn-xs btn-primary min-h-8 hitslop"
          data-testid="voice-input-notice-add-key"
        >
          Add a key
        </NuxtLink>
        <NuxtLink
          v-if="missingKeyPath"
          :to="missingKeyPath"
          class="btn btn-xs btn-soft min-h-8 hitslop"
          data-testid="voice-input-notice-add-missing-key"
        >
          Add the key
        </NuxtLink>
        <button
          v-if="notice.kind === 'model-replaced'"
          type="button"
          class="btn btn-xs btn-primary min-h-8 hitslop"
          data-testid="voice-input-notice-continue"
          @pointerdown.prevent
          @click="emit('start')"
        >
          Continue
        </button>
        <button
          v-if="isModelChoiceOffered"
          type="button"
          class="btn btn-xs min-h-8 hitslop"
          :class="notice.kind === 'choose-model' ? 'btn-primary' : 'btn-soft'"
          data-testid="voice-input-notice-choose-model"
          @click="emit('chooseModel')"
        >
          Choose a model
        </button>
        <NuxtLink
          v-if="problemKeyPath"
          :to="problemKeyPath"
          class="btn btn-xs btn-primary min-h-8 hitslop"
          data-testid="voice-input-notice-open-keys"
        >
          Open API Keys
        </NuxtLink>
        <button
          type="button"
          class="btn btn-xs btn-ghost min-h-8 hitslop"
          data-testid="voice-input-notice-dismiss"
          @click="emit('dismiss')"
        >
          {{ isStartOffered ? 'Not now' : 'Dismiss' }}
        </button>
      </span>
    </div>
  </div>
</template>

<script setup lang="ts">
import type {
  VoiceInputChooseModelReason,
  VoiceInputNotice,
  VoiceInputStopReason,
} from '~/composables/voice-input'
import { isIosInstalledApp } from '~/composables/ios-in-app-browser'
import {
  getVoiceInputRouteKeyProviderId,
  getVoiceInputRouteLabel,
  isVoiceInputGatewayRoute,
} from '#shared/utils/voice-input'
import type { VoiceInputRouteId } from '#shared/utils/voice-input'
import { getUnlistedLanguagesText } from '~/utils/voice-input/languages'

const props = defineProps<{
  notice: VoiceInputNotice
}>()

const emit = defineEmits<{
  start: []
  retry: []
  dismiss: []
  chooseModel: []
}>()

const {
  askedPeople,
  getKeysPath,
  describeMissingKey,
  describeKeyOwner,
} = useKeyAccess()

const INTERRUPTED_TEXT: Record<VoiceInputStopReason, string> = {
  user: 'Recording stopped.',
  hidden: 'Recording stopped: the app went to the background.',
  limit: 'Recording stopped at the 5-minute limit.',
  silence: 'Recording stops by itself after a few seconds without speech. '
    + 'This note shows only once.',
  slow: 'Recording stopped: the connection is too slow to keep up.',
  device: 'Recording stopped: the microphone was disconnected.',
  length: 'Recording stopped: the message reached its length limit.',
}

const isModelChoiceOffered = computed<boolean>(() => {
  return props.notice.kind === 'choose-model'
    || props.notice.kind === 'model-replaced'
})

const addKeyPath = computed<string | null>(() => {
  return props.notice.kind === 'no-key'
    ? getKeysPath({ provider: 'openai' })
    : null
})

const missingKeyPath = computed<string | null>(() => {
  const { notice } = props

  return notice.kind === 'choose-model' && notice.missingKeyRoute
    ? getKeysPath({ provider: notice.missingKeyRoute })
    : null
})

const problemKeyPath = computed<string | null>(() => {
  return props.notice.kind === 'key-problem'
    ? getKeysPath({ provider: props.notice.provider })
    : null
})

const isStartOffered = computed<boolean>(() => {
  return props.notice.kind === 'first-use'
    || props.notice.kind === 'model-replaced'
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
    case 'key-problem':
      return 'lucide:key-round'
    case 'choose-model':
    case 'model-replaced':
      return 'lucide:audio-lines'
    default:
      return 'lucide:mic'
  }
})

function getChooseModelText(
  reason: VoiceInputChooseModelReason,
  modelName: string | undefined,
  missingKeyRoute: VoiceInputRouteId | undefined,
): string {
  const name = modelName ?? 'Your voice model'

  switch (reason) {
    case 'gateway':
      return 'Choose a voice model under your gateway first.'
    case 'unavailable':
      return missingKeyRoute
        ? `${name} has no key here. ${describeMissingKey(
          `${getVoiceInputRouteLabel(missingKeyRoute)} key`,
          'or choose another voice model',
        )}.`
        : `${name} was retired. Choose another voice model.`
    default:
      return 'Choose a voice model first.'
  }
}

const text = computed<string>(() => {
  const notice = props.notice

  switch (notice.kind) {
    case 'first-use':
      return isVoiceInputGatewayRoute(notice.provider)
        ? `Your recording goes to ${notice.providerName} and the provider `
        + `behind the model, on ${describeKeyOwner(
          getVoiceInputRouteKeyProviderId(notice.provider),
          'account',
        )}, to be turned into text. `
        + 'Besidka does not keep it.'
        : `Your recording goes to ${notice.providerName} with ${
          describeKeyOwner(getVoiceInputRouteKeyProviderId(notice.provider))
        } to be turned into text. Besidka does not keep it.`
    case 'model-replaced':
      return `${notice.replacedName} was retired. Dictation now uses `
        + `${notice.modelName}.${notice.unlistedLanguages.length
          ? ` It ${getUnlistedLanguagesText(notice.unlistedLanguages)}.`
          : ''}`
    case 'denied':
      return isIosInstalledApp()
        ? 'Microphone access is blocked. Tap the mic again: iOS asks each '
        + 'time the app opens.'
        : 'Microphone access is blocked. Allow it in your browser\'s site '
          + 'settings, then tap the mic again.'
    case 'unavailable':
      return 'No microphone was found.'
    case 'busy':
      return 'The microphone is in use by another app. Close it and try '
        + 'again.'
    case 'key-problem':
      return notice.fix
        ? `${notice.message}. ${notice.fix}`
        : `${notice.message}.`
    case 'failed':
      return notice.count > 1
        ? `${notice.count} phrases could not be transcribed. ${notice.message}`
        : `A phrase could not be transcribed. ${notice.message}`
    case 'interrupted':
      return INTERRUPTED_TEXT[notice.reason]
    case 'no-key':
      return 'Voice input needs an OpenAI, Google, xAI, DeepSeek or Qwen key.'
        + (addKeyPath.value ? '' : ` Ask ${askedPeople.value} to add one.`)
    case 'choose-model':
      return getChooseModelText(
        notice.reason,
        notice.modelName,
        notice.missingKeyRoute,
      )
    case 'in-app-browser':
      return 'Open this page in Safari to dictate.'
    default:
      return ''
  }
})
</script>
