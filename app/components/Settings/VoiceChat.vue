<template>
  <div
    class="grid"
    :class="[fieldGap, { 'px-2 pt-1 pb-1.5': inset }]"
    data-testid="voice-chat-settings"
  >
    <span
      :id="`${groupId}-title`"
      :class="titleClass"
    >
      Voice for voice chats
    </span>
    <template v-if="!isChainedShown">
      <ChatInputToolsMenuSegmented
        v-if="!isPage"
        :name="`${groupId}-presentation`"
        legend="Voice for voice chats"
        :labelledby="`${groupId}-title`"
        :options="presentationSegments"
        :model-value="voiceChat.presentation"
        :disabled="disabled || isWithoutKey"
        @update:model-value="setVoiceChat({ presentation: $event })"
      />
      <div
        v-else
        role="radiogroup"
        :aria-labelledby="`${groupId}-title`"
        :aria-describedby="`${groupId}-description`"
        class="tabs tabs-box tabs-sm w-full"
        data-testid="voice-chat-settings-presentation"
      >
        <label
          v-for="option in VOICE_PRESENTATION_OPTIONS"
          :key="option.value"
          class="tab grow basis-0 flex-nowrap gap-1 px-1 pointer-coarse:min-h-12"
        >
          <input
            type="radio"
            :name="`${groupId}-presentation`"
            :aria-label="option.label"
            :value="option.value"
            :checked="voiceChat.presentation === option.value"
            :disabled="disabled || isWithoutKey"
            :data-testid="`voice-chat-settings-${option.value}`"
            @change="setVoiceChat({ presentation: option.value })"
          >
          {{ option.label }}
        </label>
      </div>
    </template>
    <select
      class="select select-sm w-full min-w-0 pointer-coarse:min-h-11"
      aria-label="Voice chat model"
      :aria-describedby="`${groupId}-description`"
      data-testid="voice-chat-settings-model"
      :value="isChainedShown ? CHAINED_VOICE_CHAT_ID : shownModel.id"
      :disabled="disabled"
      @change="onModelChange"
    >
      <option
        v-for="option in models"
        :key="option.id"
        :value="option.id"
        :disabled="!hasKey(option) && option.id !== shownModel.id"
      >
        {{ option.name }} ({{ describeProvider(option) }})
      </option>
      <option
        v-if="chained.isOffered.value"
        :value="CHAINED_VOICE_CHAT_ID"
        :disabled="!chained.hasVoiceKey.value && !isChainedShown"
      >
        {{ CHAINED_VOICE_CHAT_NAME }} ({{ chained.hasVoiceKey.value
          ? 'your own models'
          : 'needs a key with a dictation model' }})
      </option>
    </select>
    <SettingsVoiceChatVoice
      v-if="!isChainedShown"
      :model="shownModel"
      :is-voice-locked="isWithoutKey"
      :disabled="disabled"
      :describedby="`${groupId}-description`"
      @sample-failed="hasSampleFailed = $event"
    />
    <p
      :id="`${groupId}-description`"
      :class="descriptionClass"
      data-testid="voice-chat-settings-description"
    >
      <template v-if="isChainedShown">
        {{ chained.modelsText.value }} You pick them in the settings of voice
        input and of reading aloud. Each request costs what its model costs,
        on {{ organization ? 'the key of its provider' : 'your own key' }}.
        Answers start later than with a live voice model.
      </template>
      <template v-else-if="modelToPick">
        Pick {{ modelToPick.name }} ({{ modelToPick.providerName }}) above to
        use voice chats with
        {{ organization ? 'the saved key' : 'your key' }}.
      </template>
      <template v-else-if="isWithoutKey">
        Add a key from {{ neededProviderNames }}{{ dictationKeyHint }} on
        <SpaceKeysLink
          :provider="getVoiceChatRoute(shownModel)"
          data-testid="voice-chat-settings-add-key"
        />
        to use voice chats.
      </template>
      <template v-else>
        {{ shownModel.providerName }} · {{ shownModel.name }} ·
        {{ describeVoiceChatPrice(shownModel.price) }} on
        {{ describeKeyOwner(
          getVoiceChatKeyProviderId(getVoiceChatRoute(shownModel)),
        ) }}.
        {{ shownModel.voicesNote }} {{ shownModel.dataNote }} A change starts
        with your next voice chat.
      </template>
      <span
        v-if="hasSampleFailed"
        class="text-warning"
        role="status"
      >
        The sample could not be played.
      </span>
    </p>
  </div>
</template>

<script setup lang="ts">
import type { VoiceChatModel } from '#shared/types/voice-chat.d'
import type { VoiceChatPresentation } from '#shared/utils/voice-chat'
import {
  describeVoiceChatPrice,
  findVoiceChatModel,
  findVoiceChatModelToPick,
  getVoiceChatKeyProviderId,
  getVoiceChatRoute,
  VOICE_CHAT_PROVIDER_NAMES,
} from '#shared/utils/voice-chat'
import { VOICE_CHAT_MODELS } from '#shared/utils/voice-chat-models'
import {
  CHAINED_VOICE_CHAT_ID,
  CHAINED_VOICE_CHAT_NAME,
} from '#shared/utils/voice-chat-chained'
import type { SegmentedOption } from '~/types/chat-input-tools'
import { VOICE_PRESENTATION_OPTIONS } from '~/utils/voice-chat/presentation'

const props = withDefaults(defineProps<{
  inset?: boolean
  disabled?: boolean
  variant?: 'menu' | 'page'
}>(), {
  inset: false,
  disabled: false,
  variant: 'menu',
})

const presentationSegments: SegmentedOption<VoiceChatPresentation>[]
  = VOICE_PRESENTATION_OPTIONS.map(option => ({
    ...option,
    testId: `voice-chat-settings-${option.value}`,
  }))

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
const { voiceChat, setVoiceChat } = useUserSetting()
const { savedKeyProviderIds } = useUserKeys()
const { organization, describeKeyOwner } = useKeyAccess()
const { model, isChained, chained } = useVoiceCall()
const { isProviderHidden } = useSpacePolicy()

/** Without any key that works, the live models are what to add a key for. */
const isChainedShown = computed<boolean>(() => {
  return chained.isPicked.value
    || (isChained.value && chained.hasVoiceKey.value)
})

const isWithoutKey = computed<boolean>(() => {
  return savedKeyProviderIds.value !== null && !model.value
})

/** Without the providers that the organization of the open space hides. */
const models = computed<VoiceChatModel[]>(() => {
  return VOICE_CHAT_MODELS.filter((option) => {
    return !isProviderHidden(getVoiceChatRoute(option))
  })
})

const savedModel = computed<VoiceChatModel | null>(() => {
  const saved = findVoiceChatModel(voiceChat.value.model ?? '')

  return saved && models.value.includes(saved) ? saved : null
})

const shownModel = computed<VoiceChatModel>(() => {
  return model.value ?? savedModel.value
    ?? models.value[0]
    ?? VOICE_CHAT_MODELS[0]!
})

const modelToPick = computed<VoiceChatModel | null>(() => {
  return findVoiceChatModelToPick(voiceChat.value.model, (keyProviderId) => {
    return savedKeyProviderIds.value?.includes(keyProviderId) ?? false
  })
})

const neededProviderNames = computed<string>(() => {
  return savedModel.value?.providerName ?? VOICE_CHAT_PROVIDER_NAMES
})

const dictationKeyHint = computed<string>(() => {
  return chained.isOffered.value && !savedModel.value
    ? ', or any key with a dictation model,'
    : ''
})

function hasKey(option: VoiceChatModel): boolean {
  return savedKeyProviderIds.value?.includes(
    getVoiceChatKeyProviderId(getVoiceChatRoute(option)),
  ) ?? false
}

function describeProvider(option: VoiceChatModel): string {
  return savedKeyProviderIds.value === null || hasKey(option)
    ? option.providerName
    : `needs a key from ${option.providerName}`
}

function onModelChange(event: Event): void {
  setVoiceChat({ model: (event.target as HTMLSelectElement).value })
}

const hasSampleFailed = shallowRef<boolean>(false)
</script>
