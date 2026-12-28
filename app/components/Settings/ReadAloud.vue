<template>
  <div
    class="grid"
    :class="[fieldGap, { 'px-2 pt-1 pb-1.5': inset }]"
    data-testid="read-aloud-settings"
  >
    <span
      :id="`${groupId}-title`"
      :class="titleClass"
    >
      Voice for reading aloud
    </span>
    <template v-if="hasPresentations">
      <ChatInputToolsMenuSegmented
        v-if="!isPage"
        :name="`${groupId}-presentation`"
        legend="Voice for reading aloud"
        :labelledby="`${groupId}-title`"
        :options="presentationSegments"
        :model-value="readAloud.presentation"
        :disabled="disabled || isWithoutKey"
        @update:model-value="setReadAloud({ presentation: $event })"
      />
      <div
        v-else
        role="radiogroup"
        :aria-labelledby="`${groupId}-title`"
        :aria-describedby="`${groupId}-description`"
        class="tabs tabs-box tabs-sm w-full"
        data-testid="read-aloud-settings-presentation"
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
            :checked="readAloud.presentation === option.value"
            :disabled="disabled || isWithoutKey"
            :data-testid="`read-aloud-settings-${option.value}`"
            @change="setReadAloud({ presentation: option.value })"
          >
          {{ option.label }}
        </label>
      </div>
    </template>
    <select
      class="select select-sm w-full min-w-0 pointer-coarse:min-h-11"
      aria-label="Read aloud model"
      :aria-describedby="`${groupId}-description`"
      data-testid="read-aloud-settings-model"
      :value="shownModel?.id ?? DEVICE_VOICE_ID"
      :disabled="disabled"
      @change="onModelChange"
    >
      <option :value="DEVICE_VOICE_ID">
        Voice of this device (free)
      </option>
      <option
        v-for="option in models"
        :key="option.id"
        :value="option.id"
        :disabled="!hasKey(option) && option.id !== shownModel?.id"
      >
        {{ option.name }} ({{ describeProvider(option) }})
      </option>
    </select>
    <SettingsReadAloudVoice
      v-if="shownModel"
      :model="shownModel"
      :is-voice-locked="isWithoutKey"
      :disabled="disabled"
      :describedby="`${groupId}-description`"
      @sample-failed="hasSampleFailed = $event"
    />
    <p
      :id="`${groupId}-description`"
      :class="descriptionClass"
      data-testid="read-aloud-settings-description"
    >
      <template v-if="!shownModel">
        Reads with a voice installed on this device. The text stays on the
        device, and nothing is billed. Right-click a reply, or press and hold
        it on a phone, then choose Read aloud.
      </template>
      <template v-else-if="isWithoutKey">
        Add a key from {{ shownModel.providerName }} on
        <SpaceKeysLink
          :provider="shownModel.route"
          data-testid="read-aloud-settings-add-key"
        />
        to use this model.
      </template>
      <template v-else>
        {{ shownModel.providerName }} · {{ shownModel.name }} ·
        {{ describeReadAloudPrice(shownModel) }} on
        {{ describeKeyOwner(getReadAloudKeyProviderId(shownModel.route)) }}.
        {{ shownModel.languagesNote }} {{ shownModel.dataNote }}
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
import type { ReadAloudModel } from '#shared/types/read-aloud.d'
import {
  describeReadAloudPrice,
  DEVICE_VOICE_ID,
  findReadAloudModel,
  getReadAloudKeyProviderId,
  hasReadAloudPresentations,
} from '#shared/utils/read-aloud'
import { READ_ALOUD_MODELS } from '#shared/utils/read-aloud-models'
import type { VoiceChatPresentation } from '#shared/utils/voice-chat'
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
    testId: `read-aloud-settings-${option.value}`,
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
const { readAloud, setReadAloud } = useUserSetting()
const { savedKeyProviderIds } = useUserKeys()
const { describeKeyOwner } = useKeyAccess()
const { model } = useReadAloud()
const { isProviderHidden } = useSpacePolicy()

/** Without the providers that the organization of the open space hides. */
const models = computed<ReadAloudModel[]>(() => {
  return READ_ALOUD_MODELS.filter(({ route }) => !isProviderHidden(route))
})

/** Null while the voice of the device reads. */
const shownModel = computed<ReadAloudModel | null>(() => {
  const saved = findReadAloudModel(readAloud.value.model ?? '')

  return model.value
    ?? (saved && !isProviderHidden(saved.route) ? saved : null)
})

const isWithoutKey = computed<boolean>(() => {
  return savedKeyProviderIds.value !== null
    && !!shownModel.value
    && !model.value
})

const hasPresentations = computed<boolean>(() => {
  return !!shownModel.value && hasReadAloudPresentations(shownModel.value)
})

function hasKey(option: ReadAloudModel): boolean {
  return savedKeyProviderIds.value?.includes(
    getReadAloudKeyProviderId(option.route),
  ) ?? false
}

function describeProvider(option: ReadAloudModel): string {
  return savedKeyProviderIds.value === null || hasKey(option)
    ? option.providerName
    : `needs a key from ${option.providerName}`
}

function onModelChange(event: Event): void {
  setReadAloud({ model: (event.target as HTMLSelectElement).value })
}

const hasSampleFailed = shallowRef<boolean>(false)
</script>
