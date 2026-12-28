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
          v-if="!selectedModelId"
          value=""
          disabled
        >
          Choose a model
        </option>
        <optgroup
          v-for="group in modelGroups"
          :key="group.label"
          :label="group.label"
        >
          <option
            v-for="entry in group.entries"
            :key="entry.id"
            :value="entry.id"
            :disabled="!isRouteKeyed(entry.route)"
          >
            {{ entry.model.name }}{{ getOptionNote(entry) }}
          </option>
        </optgroup>
      </select>
      <p
        :class="descriptionClass"
        data-testid="voice-input-settings-model-description"
      >
        <template v-if="isWithoutKey">
          Add an OpenAI, Google, xAI, DeepSeek or Qwen key, or a gateway
          key, on
          <SpaceKeysLink data-testid="voice-input-settings-add-key" />
          to use voice input.
        </template>
        <template v-else-if="selectedEntry">
          {{ selectedEntry.gateway
            ? `Via ${selectedEntry.providerName}`
            : selectedEntry.providerName }} ·
          {{ selectedEntry.model.price.display }}. {{ usageText }}
          on {{ describeKeyOwner(
            getVoiceInputRouteKeyProviderId(selectedEntry.route),
            selectedEntry.gateway ? 'account' : 'key',
          ) }}.
          <span
            v-if="selectedRetireNotice"
            class="text-warning"
            data-testid="voice-input-settings-model-retires"
          >
            {{ selectedRetireNotice }}
          </span>
        </template>
        <span
          v-else-if="unavailableModel"
          class="text-warning"
          data-testid="voice-input-settings-model-unavailable"
        >
          <template v-if="unavailableModel.missingKeyRoute">
            {{ unavailableModel.name }} needs
            {{ organization ? 'the organization\'s' : 'your' }}
            {{ unavailableModel.routeLabel }} key. Add it on
            <SpaceKeysLink
              :provider="unavailableModel.missingKeyRoute"
            />, or choose another voice model.
          </template>
          <template v-else>
            {{ unavailableModel.name }} was retired. Choose another voice
            model.
          </template>
        </span>
        <template v-else>
          Choose the model that turns your speech into text.
          {{ usageText }} on {{ organization
            ? 'the key or account of its provider'
            : 'your own key or account' }}.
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
        <span
          v-if="languageWarning"
          class="text-warning"
          data-testid="voice-input-settings-language-warning"
        >
          {{ languageWarning }}
        </span>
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
import {
  coversVoiceInputLanguage,
  findTranscriptionModel,
  getReplacementUnlistedLanguages,
  getVoiceInputReplacement,
  getVoiceInputRouteKeyProviderId,
  getVoiceInputRouteLabel,
  listTranscriptionModels,
} from '#shared/utils/voice-input'
import type {
  TranscriptionModelEntry,
  VoiceInputRouteId,
} from '#shared/utils/voice-input'
import { READ_ALOUD_FEATURE_KEY } from '#shared/utils/read-aloud'
import { VOICE_CHAT_FEATURE_KEY } from '#shared/utils/voice-chat'
import { getProviders } from '#shared/utils/providers'
import { isModelLegacy } from '#shared/utils/model-lifecycle'
import {
  getUnlistedLanguagesText,
  getVoiceInputLanguageOptions,
} from '~/utils/voice-input/languages'
import { formatRetirementDate, getRetireNotice } from '~/utils/retirement-notice'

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
const { organization, describeKeyOwner } = useKeyAccess()
const { voiceInput, setVoiceInput } = useUserSetting()
const { isProviderHidden } = useSpacePolicy()
const {
  isKeysLoaded,
  hasVoiceKey,
  isRouteKeyed,
  selectedModelId,
} = useVoiceInputKeys()
const languageOptions = getVoiceInputLanguageOptions()

const voiceChatFeature = useFeature(VOICE_CHAT_FEATURE_KEY)
const readAloudFeature = useFeature(READ_ALOUD_FEATURE_KEY)

/** A voice chat uses this model too, where dictation can be a part of it. */
const usageText = computed<string>(() => {
  return voiceChatFeature.value.active && readAloudFeature.value.active
    ? 'Used for dictation, and for voice chats without a live voice model,'
    : 'Used only for dictation,'
})

const isWithoutKey = computed<boolean>(() => {
  return isKeysLoaded.value && !hasVoiceKey.value
})

const modelEntries = computed<TranscriptionModelEntry[]>(() => {
  return listTranscriptionModels(getProviders().providers).filter((entry) => {
    return !isProviderHidden(entry.route)
      && (!isModelLegacy(entry.model) || entry.id === selectedModelId.value)
  })
})

const modelGroups = computed(() => {
  const groups = new Map<string, TranscriptionModelEntry[]>()

  for (const entry of modelEntries.value) {
    const label = entry.providerName
    const list = groups.get(label) ?? []

    list.push(entry)
    groups.set(label, list)
  }

  return [...groups.entries()].map(([label, entries]) => {
    return { label, entries }
  })
})

const selectedEntry = computed<TranscriptionModelEntry | null>(() => {
  return modelEntries.value.find((entry) => {
    return entry.id === selectedModelId.value
  }) ?? null
})

const selectedReplacement = computed<TranscriptionModelEntry | null>(() => {
  return selectedEntry.value
    ? getVoiceInputReplacement(getProviders().providers, selectedEntry.value)
    : null
})

const selectedRetireNotice = computed<string>(() => {
  return selectedEntry.value
    ? getRetireNotice(
      selectedEntry.value.model,
      selectedReplacement.value?.model.name,
    )
    : ''
})

/**
 * Warns when the chosen language is not on the list of the selected model, or
 * of the model that will replace it. With Auto-detect it names the languages
 * that the replacement does not list.
 */
const languageWarning = computed<string>(() => {
  const { language } = voiceInput.value
  const entry = selectedEntry.value
  const replacement = selectedReplacement.value

  if (
    entry
    && language
    && !coversVoiceInputLanguage(entry.model.languages, language)
  ) {
    return `${entry.model.name} ${getUnlistedLanguagesText([language])}.`
      + ' Choose another voice model for this language.'
  }

  if (!entry?.model.retiredAt || !replacement) {
    return ''
  }

  const unlisted = getReplacementUnlistedLanguages(
    entry.model,
    replacement.model,
    language,
  )

  if (!unlisted.length) {
    return ''
  }

  return `From ${formatRetirementDate(entry.model.retiredAt)}, dictation`
    + ` uses ${replacement.model.name}, which`
    + ` ${getUnlistedLanguagesText(unlisted)}. Choose another voice model`
    + ` for ${unlisted.length > 1 ? 'these languages' : 'this language'}.`
})

function getOptionNote(entry: TranscriptionModelEntry): string {
  if (!isRouteKeyed(entry.route)) {
    return ' (key required)'
  }

  return entry.model.retiredAt
    ? ` (retires ${formatRetirementDate(entry.model.retiredAt)})`
    : ''
}

interface UnavailableVoiceModel {
  name: string
  missingKeyRoute: VoiceInputRouteId | null
  routeLabel: string
}

const unavailableModel = computed<UnavailableVoiceModel | null>(() => {
  const savedModelId = voiceInput.value.model

  if (!savedModelId || selectedModelId.value) {
    return null
  }

  const saved = findTranscriptionModel(getProviders().providers, savedModelId)
  const isKeyMissing = !!saved
    && !isRouteKeyed(saved.route)
    && (!isModelLegacy(saved.model)
      || !!getVoiceInputReplacement(getProviders().providers, saved))

  return {
    name: saved?.model.name ?? 'Your voice model',
    missingKeyRoute: isKeyMissing ? saved.route : null,
    routeLabel: saved ? getVoiceInputRouteLabel(saved.route) : '',
  }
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
