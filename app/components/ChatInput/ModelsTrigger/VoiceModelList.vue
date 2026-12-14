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
        :key="group.key"
      >
        <li
          v-if="!group.gateway"
          role="presentation"
          class="px-2 pt-2 pb-1 text-[0.65rem] font-semibold uppercase tracking-wide opacity-50"
        >
          {{ group.label }}
        </li>
        <li
          v-else
          role="presentation"
          class="mt-1 pt-1 border-t border-base-content/10"
        >
          <button
            type="button"
            :data-testid="`voice-gateway-toggle-${group.gateway}`"
            class="w-full flex items-center gap-1.5 px-2 py-1.5 rounded-xl text-[0.65rem] font-semibold uppercase tracking-wide cursor-pointer transition-colors hover:bg-base-content/5 pointer-coarse:min-h-12"
            :aria-expanded="isGroupExpanded(group.key)"
            @click="toggleGroup(group.key)"
          >
            <span class="flex items-center gap-1.5 opacity-50">
              <Icon
                name="lucide:chevron-right"
                size="12"
                class="transition-transform"
                :class="{ 'rotate-90': isGroupExpanded(group.key) }"
              />
              <ProviderIcon
                :provider-id="group.gateway"
                class="!size-3 shrink-0"
              />
              {{ group.label }} · {{ group.entries.length }}
            </span>
            <span
              v-if="!isRouteKeyed(group.gateway)"
              :data-testid="`voice-gateway-key-required-${group.gateway}`"
              class="badge badge-xs badge-soft badge-warning ms-auto shrink-0 gap-1 font-semibold normal-case tracking-normal"
            >
              <Icon
                name="lucide:key-round"
                size="10"
              />
              Key required
            </span>
          </button>
        </li>
        <template v-if="!group.gateway || isGroupExpanded(group.key)">
          <li
            v-for="entry in group.entries"
            :key="entry.id"
            role="option"
            :aria-selected="selectedModelId === entry.id"
            :aria-disabled="isDisabled(entry) ? true : undefined"
          >
            <div
              class="flex items-center gap-1 rounded-xl pl-2 pr-1 py-1 transition-colors"
              :class="{
                'bg-accent/15': selectedModelId === entry.id,
                'hover:bg-base-content/5': selectedModelId !== entry.id
                  && !isDisabled(entry)
              }"
            >
              <component
                :is="isDisabled(entry) ? 'div' : 'button'"
                :type="isDisabled(entry) ? undefined : 'button'"
                :data-testid="`voice-model-${entry.id}`"
                class="grow min-w-0 flex flex-wrap xs:flex-nowrap items-center gap-x-2 gap-y-1 py-1 text-left"
                :class="isDisabled(entry) ? 'opacity-50' : 'cursor-pointer'"
                @click="isDisabled(entry) ? undefined : select(entry.id)"
              >
                <span class="min-w-0 flex items-center gap-1.5">
                  <ProviderIcon
                    :provider-id="entry.provider"
                    class="!size-3.5 shrink-0 text-base-content/40"
                  />
                  <span
                    class="truncate text-sm font-medium"
                    :class="{ 'text-accent': selectedModelId === entry.id }"
                  >
                    {{ entry.model.name }}
                  </span>
                </span>
                <span
                  v-if="!entry.gateway && !isRouteKeyed(entry.route)"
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
                  v-if="languageTier(entry) !== 'single'"
                  v-tooltip="languageTooltip(entry)"
                  role="img"
                  :aria-label="languageTooltip(entry)"
                  :data-testid="`voice-model-languages-${entry.id}`"
                  :data-tier="languageTier(entry)"
                  class="inline-flex shrink-0"
                  :class="languageIconClass(entry)"
                >
                  <Icon
                    name="lucide:languages"
                    size="14"
                  />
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
                :data-testid="`voice-model-info-${entry.id}`"
                class="btn btn-ghost btn-xs btn-circle shrink-0 hitslop"
                :class="{ 'text-accent btn-active': detailId === entry.id }"
                :aria-label="`About ${entry.model.name}`"
                :aria-expanded="detailId === entry.id"
                @click.stop="toggleDetail(entry.id)"
              >
                <Icon
                  name="lucide:info"
                  size="14"
                />
              </button>
            </div>
            <div
              v-if="detailId === entry.id"
              :data-testid="`voice-model-detail-${entry.id}`"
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
                <template v-if="entry.gateway">
                  <dt class="text-base-content/50">
                    Runs through
                  </dt>
                  <dd>{{ entry.providerName }}, on your own account</dd>
                </template>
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
      </template>
    </ul>
  </div>
</template>

<script setup lang="ts">
import type { GatewayId } from '#shared/types/gateways.d'
import type {
  TranscriptionModelEntry,
  VoiceInputLanguageTier,
} from '#shared/utils/voice-input'
import {
  countVoiceInputLanguages,
  getVoiceInputLanguageTier,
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

interface VoiceModelGroup {
  key: string
  label: string
  gateway: GatewayId | null
  entries: TranscriptionModelEntry[]
}

const { voiceInput, setVoiceInput } = useUserSetting()
const {
  canChooseAutomatic,
  isRouteKeyed,
  selectedModelId,
} = useVoiceInputKeys()
const { providers } = getProviders()

const detailId = shallowRef<string | null>(null)
const toggledGroups = ref<string[]>([])

const entries = computed<TranscriptionModelEntry[]>(() => {
  return listTranscriptionModels(providers)
})

function isLegacy(entry: TranscriptionModelEntry): boolean {
  return entry.model.status === 'deprecated'
}

function isDisabled(entry: TranscriptionModelEntry): boolean {
  return isLegacy(entry) || !isRouteKeyed(entry.route)
}

const groups = computed<VoiceModelGroup[]>(() => {
  const active = entries.value.filter(entry => !isLegacy(entry))
  const legacy = entries.value.filter(entry => isLegacy(entry))
  const byRoute = new Map<string, VoiceModelGroup>()

  for (const entry of active) {
    const group = byRoute.get(entry.route) ?? {
      key: entry.route,
      label: entry.providerName,
      gateway: entry.gateway,
      entries: [],
    }

    group.entries.push(entry)
    byRoute.set(entry.route, group)
  }

  const all = [...byRoute.values()]

  return [
    ...all.filter(group => !group.gateway),
    ...(legacy.length
      ? [{ key: 'legacy', label: 'Legacy', gateway: null, entries: legacy }]
      : []),
    ...all.filter(group => group.gateway),
  ]
})

/**
 * A gateway section opens by itself when it holds the chosen model; any
 * other one stays closed until tapped, so about fifty gateway models do not
 * bury the direct ones. A tap flips the section from its default.
 */
function isGroupExpanded(key: string): boolean {
  const selectedRoute = entries.value.find((entry) => {
    return entry.id === selectedModelId.value
  })?.route
  const isDefaultOpen = selectedRoute === key

  return toggledGroups.value.includes(key) ? !isDefaultOpen : isDefaultOpen
}

function toggleGroup(key: string) {
  toggledGroups.value = toggledGroups.value.includes(key)
    ? toggledGroups.value.filter(toggled => toggled !== key)
    : [...toggledGroups.value, key]
}

const automaticHint = computed<string>(() => {
  const resolved = resolveVoiceInputModel(providers, null, isRouteKeyed)

  return resolved ? `Now ${resolved.model.name}` : ''
})

function languageTier(entry: TranscriptionModelEntry): VoiceInputLanguageTier {
  return getVoiceInputLanguageTier(entry.model.languages)
}

function languageIconClass(entry: TranscriptionModelEntry): string {
  switch (languageTier(entry)) {
    case 'many':
      return 'text-success'
    case 'few':
      return 'text-warning'
    default:
      return 'text-base-content/40'
  }
}

function languageTooltip(entry: TranscriptionModelEntry): string {
  const { languages } = entry.model

  if (languages.coverage === 'unknown') {
    return 'Language count not published'
  }

  const count = countVoiceInputLanguages(languages)

  return count ? `${count} languages` : 'Many languages'
}

function describeLanguages(entry: TranscriptionModelEntry): string {
  const { languages } = entry.model

  if (languages.coverage === 'unknown') {
    return 'Not published by the provider'
  }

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

function toggleDetail(entryId: string) {
  detailId.value = detailId.value === entryId ? null : entryId
}

async function select(entryId: string | null) {
  const saved = await setVoiceInput({ model: entryId })

  if (!saved) {
    return
  }

  const entry = entryId
    ? entries.value.find(candidate => candidate.id === entryId)
    : null
  const name = entry
    ? entry.gateway
      ? `${entry.model.name} via ${entry.providerName}`
      : entry.model.name
    : 'Automatic'

  useSuccessMessage(`Voice input now uses ${name}`)
  emit('selected')
}

defineExpose({ listboxId: props.listboxId })
</script>
