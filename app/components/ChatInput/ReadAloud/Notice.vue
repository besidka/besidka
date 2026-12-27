<template>
  <div class="flex px-4 pb-2">
    <div
      class="flex max-w-full flex-wrap items-center gap-x-3 gap-y-2 sm:flex-nowrap rounded-box border border-base-300 bg-base-100 px-3 py-1.5 text-sm shadow-sm"
      role="status"
      data-testid="read-aloud-notice"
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
            to="/privacy-policy#read-aloud"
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
          data-testid="read-aloud-notice-start"
          @click="emit('start')"
        >
          Read aloud
        </button>
        <NuxtLink
          v-if="keysPath"
          :to="keysPath"
          class="btn btn-xs btn-primary min-h-8 hitslop"
          data-testid="read-aloud-notice-keys"
        >
          {{ notice.kind === 'no-key' ? 'Add a key' : 'Open API Keys' }}
        </NuxtLink>
        <NuxtLink
          v-if="notice.kind === 'no-device-voice'"
          to="/profile/preferences#voice-input"
          class="btn btn-xs btn-primary min-h-8 hitslop"
          data-testid="read-aloud-notice-preferences"
        >
          Open Preferences
        </NuxtLink>
        <button
          v-if="isDeviceOffered"
          type="button"
          class="btn btn-xs btn-soft min-h-8 hitslop"
          data-testid="read-aloud-notice-device"
          @click="emit('use-device')"
        >
          Use device voice
        </button>
        <button
          type="button"
          class="btn btn-xs btn-ghost min-h-8 hitslop"
          data-testid="read-aloud-notice-dismiss"
          @click="emit('dismiss')"
        >
          {{ notice.kind === 'first-use' ? 'Not now' : 'Dismiss' }}
        </button>
      </span>
    </div>
  </div>
</template>

<script setup lang="ts">
import type { ReadAloudRouteId } from '#shared/utils/read-aloud'
import type { ReadAloudNotice } from '~/types/read-aloud'
import { isDeviceVoiceSupported } from '~/utils/read-aloud/device-voice'

const props = defineProps<{
  notice: ReadAloudNotice
}>()

const emit = defineEmits<{
  'start': []
  'use-device': []
  'dismiss': []
}>()

const { askedPeople, getKeysPath, describeKeyOwner } = useKeyAccess()

const iconName = computed<string>(() => {
  switch (props.notice.kind) {
    case 'failed':
      return 'lucide:circle-alert'
    case 'no-key':
      return 'lucide:key-round'
    default:
      return 'lucide:volume-2'
  }
})

const keyRoute = computed<ReadAloudRouteId | null>(() => {
  if (props.notice.kind === 'no-key') {
    return props.notice.route
  }

  return props.notice.kind === 'failed' ? props.notice.keyRoute : null
})

const keysPath = computed<string | null>(() => {
  return keyRoute.value ? getKeysPath({ provider: keyRoute.value }) : null
})

const isDeviceOffered = computed<boolean>(() => {
  return ['first-use', 'no-key'].includes(props.notice.kind)
    && isDeviceVoiceSupported()
})

const text = computed<string>(() => {
  const notice = props.notice

  switch (notice.kind) {
    case 'first-use':
      return `The text of the reply goes to ${notice.recipients} with ${
        describeKeyOwner(notice.keyProviderId)
      }, ${notice.price}. The voice is made by AI, and Besidka does not keep `
      + 'the audio.'
      + (notice.dataNote ? ` ${notice.dataNote}` : '')
    case 'no-key':
      return `Your read aloud model needs a key from ${notice.providerName}.`
        + (keysPath.value ? '' : ` Ask ${askedPeople.value} to add one.`)
    case 'no-device-voice':
      return 'This device has no installed voice for the language of this '
        + 'reply. Pick a read aloud model in Preferences.'
    case 'microphone-on':
      return 'The microphone is on and would hear the voice. Stop the '
        + 'dictation or the voice chat first.'
    case 'nothing-to-read':
      return 'This reply has no text to read aloud.'
    default:
      return `${notice.message.replace(/\.$/, '')}. ${notice.fix}`.trim()
  }
})
</script>
