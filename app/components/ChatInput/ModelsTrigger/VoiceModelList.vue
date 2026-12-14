<template>
  <div data-testid="models-picker-voice-list">
    <ul
      :id="listboxId"
      role="listbox"
      aria-label="Voice input models"
      class="flex flex-col gap-0.5"
    >
      <li
        v-if="canChooseAutomatic"
        role="option"
        :aria-selected="!selectedModelId"
      >
        <div
          class="flex items-center gap-1 rounded-xl pl-2 pr-1 py-1 transition-colors"
          :class="!selectedModelId
            ? 'bg-accent/15'
            : 'hover:bg-base-content/5'"
        >
          <button
            type="button"
            data-testid="voice-model-automatic"
            class="grow min-w-0 flex items-center gap-2 py-1 text-left cursor-pointer pointer-coarse:min-h-12"
            @click="select(null)"
          >
            <Icon
              name="lucide:sparkles"
              size="14"
              class="shrink-0 text-base-content/40"
            />
            <span
              class="truncate text-sm font-medium"
              :class="{ 'text-accent': !selectedModelId }"
            >
              Automatic
            </span>
            <span class="min-w-0 truncate text-xs text-base-content/60">
              {{ automaticHint }}
            </span>
          </button>
        </div>
      </li>
      <template
        v-for="group in groups"
        :key="group.label"
      >
        <li
          role="presentation"
          class="px-2 pt-2 pb-1 text-[0.65rem] font-semibold uppercase tracking-wide opacity-50"
        >
          {{ group.label }}
        </li>
        <li
          v-for="entry in group.entries"
          :key="entry.model.id"
          role="option"
          :aria-selected="selectedModelId === entry.model.id"
          :aria-disabled="isDisabled(entry) ? true : undefined"
        >
          <div
            class="flex items-center gap-1 rounded-xl pl-2 pr-1 py-1 transition-colors"
            :class="{
              'bg-accent/15': selectedModelId === entry.model.id,
              'hover:bg-base-content/5': selectedModelId !== entry.model.id
                && !isDisabled(entry)
            }"
          >
            <component
              :is="isDisabled(entry) ? 'div' : 'button'"
              :type="isDisabled(entry) ? undefined : 'button'"
              :data-testid="`voice-model-${entry.model.id}`"
              class="grow min-w-0 flex flex-wrap xs:flex-nowrap items-center gap-x-2 gap-y-1 py-1 text-left"
              :class="isDisabled(entry) ? 'opacity-50' : 'cursor-pointer'"
              @click="isDisabled(entry) ? undefined : select(entry.model.id)"
            >
              <span class="min-w-0 flex items-center gap-1.5">
                <ProviderIcon
                  :provider-id="entry.provider"
                  class="!size-3.5 shrink-0 text-base-content/40"
                />
                <span
                  class="truncate text-sm font-medium"
                  :class="{ 'text-accent': selectedModelId === entry.model.id }"
                >
                  {{ entry.model.name }}
                </span>
              </span>
              <span
                v-if="!isProviderKeyed(entry.provider)"
                data-testid="voice-model-key-required"
                class="badge badge-xs badge-soft badge-warning shrink-0 gap-1 font-semibold"
              >
                <Icon
                  name="lucide:key-round"
                  size="10"
                />
                Key required
              </span>
              <span
                v-if="languageWarning(entry)"
                data-testid="voice-model-language-warning"
                class="badge badge-xs badge-soft badge-warning shrink-0 font-semibold"
              >
                {{ languageWarning(entry) }}
              </span>
              <span
                v-if="entry.model.priceTier"
                class="badge badge-xs badge-soft shrink-0 font-semibold"
                :class="getPriceTierClass(entry.model.priceTier)"
              >
                {{ entry.model.priceTier }}
              </span>
            </component>
            <button
              type="button"
              :data-testid="`voice-model-info-${entry.model.id}`"
              class="btn btn-ghost btn-xs btn-circle shrink-0 hitslop"
              :class="{ 'text-accent btn-active': detailId === entry.model.id }"
              :aria-label="`About ${entry.model.name}`"
              :aria-expanded="detailId === entry.model.id"
              @click.stop="toggleDetail(entry.model.id)"
            >
              <Icon
                name="lucide:info"
                size="14"
              />
            </button>
          </div>
          <div
            v-if="detailId === entry.model.id"
            :data-testid="`voice-model-detail-${entry.model.id}`"
            class="mx-2 mb-2 mt-1 flex flex-col gap-1 rounded-box bg-base-200/60 p-3 text-xs"
          >
            <p class="text-base-content/80">
              {{ entry.model.description }}
            </p>
            <dl class="grid grid-cols-[auto_1fr] gap-x-3 gap-y-1">
              <dt class="text-base-content/50">
                Price
              </dt>
              <dd>{{ entry.model.price.display }}</dd>
              <dt class="text-base-content/50">
                Languages
              </dt>
              <dd>{{ describeLanguages(entry) }}</dd>
              <template v-if="isLegacy(entry) || entry.model.status">
                <dt class="text-base-content/50">
                  Status
                </dt>
                <dd>
                  {{ describeStatus(entry) }}
                </dd>
              </template>
              <template v-if="entry.model.releaseDate">
                <dt class="text-base-content/50">
                  Released
                </dt>
                <dd>{{ entry.model.releaseDate }}</dd>
              </template>
            </dl>
            <p
              v-if="entry.model.dataNote"
              class="text-warning"
            >
              {{ entry.model.dataNote }}
            </p>
            <p class="text-base-content/50">
              Price checked {{ entry.model.priceCheckedAt }}.
              <a
                :href="entry.model.priceSource"
                target="_blank"
                rel="noopener noreferrer"
                class="link"
              >
                Source
              </a>
            </p>
          </div>
        </li>
      </template>
    </ul>
  </div>
</template>

<script setup lang="ts">
import type {
  TranscriptionModelEntry,
} from '#shared/utils/voice-input'
import {
  listTranscriptionModels,
  resolveVoiceInputModel,
} from '#shared/utils/voice-input'
import { getProviders } from '#shared/utils/providers'
import { getPriceTierClass } from '~/utils/models-picker'

const props = defineProps<{
  listboxId: string
}>()

const emit = defineEmits<{
  selected: []
}>()

const { voiceInput, setVoiceInput } = useUserSetting()
const {
  canChooseAutomatic,
  isProviderKeyed,
  selectedModelId,
} = useVoiceInputKeys()
const { providers } = getProviders()

const detailId = shallowRef<string | null>(null)

const entries = computed<TranscriptionModelEntry[]>(() => {
  return listTranscriptionModels(providers)
})

function isLegacy(entry: TranscriptionModelEntry): boolean {
  return entry.model.status === 'deprecated'
}

function isDisabled(entry: TranscriptionModelEntry): boolean {
  return isLegacy(entry) || !isProviderKeyed(entry.provider)
}

const groups = computed(() => {
  const active = entries.value.filter(entry => !isLegacy(entry))
  const legacy = entries.value.filter(entry => isLegacy(entry))
  const byProvider = new Map<string, TranscriptionModelEntry[]>()

  for (const entry of active) {
    const list = byProvider.get(entry.providerName) ?? []

    list.push(entry)
    byProvider.set(entry.providerName, list)
  }

  return [
    ...[...byProvider.entries()].map(([label, list]) => {
      return { label, entries: list }
    }),
    ...(legacy.length ? [{ label: 'Legacy', entries: legacy }] : []),
  ]
})

const automaticHint = computed<string>(() => {
  const resolved = resolveVoiceInputModel(providers, null, isProviderKeyed)

  return resolved ? `Now ${resolved.model.name}` : ''
})

function describeLanguages(entry: TranscriptionModelEntry): string {
  const { languages } = entry.model
  const count = languages.coverage === 'listed'
    ? (languages.codes ?? []).join(', ')
    : languages.count
      ? `${languages.count} languages`
      : 'Most languages'
  const detect = languages.autoDetect ? ', detected automatically' : ''

  return `${count}${detect}`
}

function describeStatus(entry: TranscriptionModelEntry): string {
  if (isLegacy(entry)) {
    return entry.model.retiredAt
      ? `Legacy, shuts down ${entry.model.retiredAt}`
      : 'Legacy'
  }

  return entry.model.status === 'beta' ? 'Beta' : 'Preview'
}

function languageWarning(entry: TranscriptionModelEntry): string | null {
  const language = voiceInput.value.language
  const { languages } = entry.model

  if (!language || languages.coverage !== 'listed') {
    return null
  }

  const base = language.split('-')[0] ?? language

  return languages.codes?.includes(base) ? null : 'Language not listed'
}

function toggleDetail(modelId: string) {
  detailId.value = detailId.value === modelId ? null : modelId
}

async function select(modelId: string | null) {
  const saved = await setVoiceInput({ model: modelId })

  if (!saved) {
    return
  }

  const name = modelId
    ? entries.value.find(entry => entry.model.id === modelId)?.model.name
    : 'Automatic'

  useSuccessMessage(`Voice input now uses ${name ?? modelId}`)
  emit('selected')
}

defineExpose({ listboxId: props.listboxId })
</script>
