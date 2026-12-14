<template>
  <div
    class="grid"
    :class="[isPage ? 'gap-5' : 'gap-3', { 'px-2 pt-1 pb-1.5': inset }]"
    data-testid="voice-input-settings"
  >
    <div
      class="grid"
      :class="fieldGap"
    >
      <label
        :for="`${groupId}-model`"
        :class="titleClass"
      >
        Voice model
      </label>
      <select
        :id="`${groupId}-model`"
        class="select select-sm w-full pointer-coarse:min-h-11"
        data-testid="voice-input-settings-model"
        :value="selectedModelId ?? ''"
        :disabled="disabled || !hasVoiceKey"
        @change="onModelChange"
      >
        <option
          v-if="canChooseAutomatic || !hasVoiceKey"
          value=""
        >
          Automatic
        </option>
        <option
          v-for="entry in modelEntries"
          :key="entry.model.id"
          :value="entry.model.id"
          :disabled="!isProviderKeyed(entry.provider)"
        >
          {{ entry.model.name }}{{
            isProviderKeyed(entry.provider) ? '' : ' (key required)'
          }}
        </option>
      </select>
      <p
        :class="descriptionClass"
        data-testid="voice-input-settings-model-description"
      >
        <template v-if="isWithoutKey">
          Add an OpenAI or Google key on
          <NuxtLink
            to="/profile/keys"
            class="link"
            data-testid="voice-input-settings-add-key"
          >API Keys</NuxtLink>
          to use voice input.
        </template>
        <template v-else-if="selectedEntry">
          {{ selectedEntry.providerName }} ·
          {{ selectedEntry.model.price.display }}. Used only for dictation,
          on your own key.
        </template>
        <template v-else>
          Used only for dictation, on your own OpenAI or Google key.
          Automatic takes OpenAI first, then Google.
        </template>
      </p>
    </div>
    <div
      class="grid"
      :class="fieldGap"
    >
      <label
        :for="`${groupId}-language`"
        :class="titleClass"
      >
        Language
      </label>
      <select
        :id="`${groupId}-language`"
        class="select select-sm w-full pointer-coarse:min-h-11"
        data-testid="voice-input-settings-language"
        :value="voiceInput.language ?? ''"
        :disabled="disabled || isWithoutKey"
        @change="onLanguageChange"
      >
        <option
          v-for="option in languageOptions"
          :key="option.value"
          :value="option.value"
        >
          {{ option.label }}
        </option>
      </select>
      <p :class="descriptionClass">
        Setting the language you speak helps with short phrases and close
        languages.
      </p>
    </div>
    <label
      v-if="isDesktop"
      class="flex justify-between cursor-pointer"
      :class="isPage ? 'items-start gap-4' : 'items-center gap-3'"
    >
      <span
        class="grid"
        :class="isPage ? 'gap-1' : 'gap-0.5'"
      >
        <span :class="titleClass">Hold Space to talk</span>
        <span :class="descriptionClass">
          Hold Space in the message box to dictate. A short tap still
          types a space.
        </span>
      </span>
      <input
        type="checkbox"
        class="toggle shrink-0"
        :class="isPage ? 'mt-1' : 'toggle-sm'"
        data-testid="voice-input-settings-hold-space"
        :checked="voiceInput.holdSpace !== false"
        :disabled="disabled || isWithoutKey"
        @change="onHoldSpaceChange"
      >
    </label>
  </div>
</template>

<script setup lang="ts">
import { listTranscriptionModels } from '#shared/utils/voice-input'
import type { TranscriptionModelEntry } from '#shared/utils/voice-input'
import { getProviders } from '#shared/utils/providers'
import { getVoiceInputLanguageOptions } from '~/utils/voice-input/languages'

const props = withDefaults(defineProps<{
  inset?: boolean
  disabled?: boolean
  variant?: 'menu' | 'page'
}>(), {
  inset: false,
  disabled: false,
  variant: 'menu',
})

const isPage = computed<boolean>(() => {
  return props.variant === 'page'
})

const fieldGap = computed<string>(() => {
  return isPage.value ? 'gap-2' : 'gap-1.5'
})

const titleClass = computed<string>(() => {
  return isPage.value ? 'font-bold' : 'text-xs font-semibold leading-4'
})

const descriptionClass = computed<string>(() => {
  return isPage.value
    ? 'text-sm text-base-content/70'
    : 'text-xs leading-4 text-base-content/60'
})

const groupId = useId()
const { isDesktop } = useDevice()
const { voiceInput, setVoiceInput } = useUserSetting()
const {
  isKeysLoaded,
  hasVoiceKey,
  canChooseAutomatic,
  isProviderKeyed,
  selectedModelId,
} = useVoiceInputKeys()
const languageOptions = getVoiceInputLanguageOptions()

const isWithoutKey = computed<boolean>(() => {
  return isKeysLoaded.value && !hasVoiceKey.value
})

const modelEntries = computed<TranscriptionModelEntry[]>(() => {
  return listTranscriptionModels(getProviders().providers).filter((entry) => {
    return entry.model.status !== 'deprecated'
  })
})

const selectedEntry = computed<TranscriptionModelEntry | null>(() => {
  return modelEntries.value.find((entry) => {
    return entry.model.id === selectedModelId.value
  }) ?? null
})

function onModelChange(event: Event) {
  const value = (event.target as HTMLSelectElement).value

  setVoiceInput({ model: value || null })
}

function onLanguageChange(event: Event) {
  const value = (event.target as HTMLSelectElement).value

  setVoiceInput({ language: value || null })
}

function onHoldSpaceChange(event: Event) {
  setVoiceInput({ holdSpace: (event.target as HTMLInputElement).checked })
}
</script>
