<template>
  <div
    class="flex flex-col"
    :class="isSheet ? 'flex-1 min-h-0' : POPOVER_ROOT_CLASS"
  >
    <ChatInputModelsTriggerKeyPrompt
      v-if="keyBanner"
      compact
      :is-free="keyBanner.isFree"
      :layout="layout"
      :test-id="keyBanner.testId"
      :title="keyBanner.title"
      :description="keyBanner.description"
      :action-label="keyBanner.actionLabel"
      :to="keyBanner.to"
      @navigate="emit('close', { restoreFocus: false })"
    />
    <div
      v-if="isVoiceMode"
      data-testid="models-picker-voice-banner"
      class="shrink-0 flex items-center gap-2 px-2.5 py-2 border-b border-accent/30 bg-accent/10"
      :class="{ 'rounded-t-2xl': !keyBanner && !isSheet }"
    >
      <Icon
        :name="voiceKindText.icon"
        size="16"
        class="shrink-0 text-accent"
      />
      <ProviderIcon
        v-if="activeGateway"
        :provider-id="activeGateway.id"
        :label="activeGateway.label"
        class="!size-4 shrink-0 text-accent"
      />
      <span
        class="grow min-w-0 truncate text-xs font-semibold text-accent"
      >
        <template v-if="activeGateway && !selectedVoiceId">
          Choose a model<span class="sr-only"> under
            {{ activeGateway.label }}</span>
        </template>
        <template v-else-if="activeGateway">
          {{ activeGatewayName.short }}<span class="max-sm:sr-only">{{
            activeGatewayName.suffix }} · {{
              voiceKindText.title.toLowerCase() }}</span>
        </template>
        <template v-else-if="!selectedVoiceId">
          <span class="sm:hidden">Choose a model</span>
          <span class="max-sm:hidden">{{ voiceKindText.title }} · choose a
            model</span>
        </template>
        <template v-else>
          {{ voiceKindText.title }}<span class="max-sm:sr-only"> · used only
            for {{ voiceKindText.use }}</span>
        </template>
      </span>
      <label
        v-if="voiceKindText.languageLabel"
        class="sr-only"
        :for="voiceLanguageId"
      >
        {{ voiceKindText.languageLabel }}
      </label>
      <select
        v-if="voiceKindText.languageLabel"
        :id="voiceLanguageId"
        data-testid="models-picker-voice-language"
        class="select w-auto max-w-32 shrink-0 rounded-full"
        :class="isSheet ? 'select-sm pointer-coarse:min-h-11' : 'select-xs'"
        :value="voiceInputSettings.language ?? ''"
        @change="onVoiceLanguageChange"
      >
        <option
          v-for="option in voiceLanguageOptions"
          :key="option.value"
          :value="option.value"
        >
          {{ option.label }}
        </option>
      </select>
      <button
        v-if="activeGateway"
        type="button"
        data-testid="models-picker-gateway-exit"
        class="btn btn-ghost btn-xs hitslop shrink-0 gap-1 rounded-full"
        @click="setProviderMode"
      >
        <Icon
          name="lucide:arrow-left"
          size="12"
        />
        Providers
      </button>
      <button
        v-else
        type="button"
        data-testid="models-picker-voice-exit"
        class="btn btn-ghost btn-xs hitslop shrink-0 gap-1 rounded-full"
        @click="setVoiceFilter(false)"
      >
        <Icon
          name="lucide:arrow-left"
          size="12"
        />
        Chat models
      </button>
    </div>
    <div
      v-else-if="activeGateway"
      data-testid="models-picker-gateway-banner"
      class="shrink-0 flex items-center gap-2 px-2.5 py-2 border-b border-accent/30 bg-accent/10"
      :class="{
        'rounded-t-2xl': !keyBanner && !isSheet,
        'min-h-15': isSheet
      }"
    >
      <ProviderIcon
        :provider-id="activeGateway.id"
        :label="activeGateway.label"
        class="!size-4 shrink-0 text-accent"
      />
      <span
        class="grow min-w-0 truncate text-xs font-semibold text-accent"
      >
        {{ activeGateway.label }}
      </span>
      <button
        type="button"
        data-testid="models-picker-gateway-exit"
        class="btn btn-ghost btn-xs hitslop shrink-0 gap-1 rounded-full"
        @click="setProviderMode"
      >
        <Icon
          name="lucide:arrow-left"
          size="12"
        />
        Providers
      </button>
    </div>
    <div
      v-if="isVoiceMode && voiceKindOptions.length > 1"
      data-testid="models-picker-voice-kind"
      class="shrink-0 px-2 pt-2"
    >
      <ChatInputToolsMenuSegmented
        :name="`${listboxId}-voice-kind`"
        legend="Show voice models for"
        :options="voiceKindOptions"
        :model-value="voiceKind"
        @update:model-value="setVoiceKind"
      />
    </div>
    <div
      v-if="!isActiveGatewayKeyless"
      data-testid="models-picker-search-row"
      class="shrink-0 flex items-center gap-2 p-2 border-b border-base-content/10"
    >
      <ChatInputModelsTriggerSearch
        ref="search"
        v-model="searchQuery"
        :autofocus="isDesktop && !isSheet"
        :controls="listboxId"
        :active-descendant="highlightedOptionId"
        class="grow min-w-0"
        @keydown="onSearchKeydown"
        @focusin="isSearchFocused = true"
        @focusout="isSearchFocused = false"
      />
      <button
        v-if="!recommendedFilter && isSheet && !isVoiceMode"
        type="button"
        data-testid="models-picker-filter-trigger"
        class="btn btn-ghost btn-sm btn-circle relative shrink-0 hitslop"
        :class="{
          'text-accent': hasActiveMenuFilter,
          'btn-active': isFilterSectionOpen
        }"
        aria-label="Filter models by category"
        :aria-expanded="isFilterSectionOpen"
        :aria-controls="isFilterSectionOpen ? filterSectionId : undefined"
        @click="toggleFilterSection"
      >
        <Icon
          name="lucide:list-filter"
          size="16"
        />
        <span
          v-if="hasActiveMenuFilter"
          aria-hidden="true"
          class="badge badge-xs badge-accent absolute -top-0.5 -right-0.5"
        />
      </button>
      <ChatInputModelsTriggerFilterDropdown
        v-else-if="!recommendedFilter && !isVoiceMode"
        v-model="activeCategory"
        v-model:vision-only="isVisionOnly"
        v-model:capabilities="activeCapabilityFilters"
        :options="filterCategoryOptions"
        :capability-options="filterCapabilityOptions"
      />
      <div
        v-else-if="recommendedFilter"
        role="group"
        aria-label="Model list"
        data-testid="models-picker-recommended-filter"
        class="join shrink-0"
      >
        <button
          type="button"
          data-testid="memory-picker-filter-all"
          class="btn btn-xs join-item min-w-12 hitslop"
          :class="{ 'btn-active btn-neutral': !isRecommendedOnly }"
          :aria-pressed="!isRecommendedOnly"
          @click="setRecommendedOnly(false)"
        >
          All
        </button>
        <button
          type="button"
          data-testid="memory-picker-filter-recommended"
          class="btn btn-xs join-item hitslop"
          :class="{ 'btn-active btn-neutral': isRecommendedOnly }"
          :aria-pressed="isRecommendedOnly"
          @click="setRecommendedOnly(true)"
        >
          Recommended
        </button>
      </div>
    </div>
    <ChatInputModelsTriggerFilterSection
      v-if="isSheet && isFilterSectionOpen && !recommendedFilter
        && !isVoiceMode"
      :id="filterSectionId"
      v-model="activeCategory"
      v-model:vision-only="isVisionOnly"
      v-model:capabilities="activeCapabilityFilters"
      :options="filterCategoryOptions"
      :capability-options="filterCapabilityOptions"
    />
    <div
      data-testid="models-picker-body"
      class="flex flex-1 min-h-0"
      :class="isSheet ? 'flex-col' : POPOVER_BODY_CLASS"
    >
      <ChatInputModelsTriggerProviderRail
        v-if="isRailVisible"
        :layout="layout"
        :providers="railProviders"
        :model-counts="isVoiceMode ? voiceProviderCounts : undefined"
        :active-provider-id="activeProviderId"
        :is-favorites-only="isFavoritesOnly"
        :has-favorites="hasFavorites"
        :keyless-provider-ids="keylessProviderIds"
        :free-model-counts="isVoiceMode ? undefined : freeModelCounts"
        @toggle-provider="toggleProvider"
        @toggle-favorites="toggleFavoritesOnly"
      />
      <ChatInputModelsTriggerGatewayProviderRail
        v-if="isGatewayProviderRailVisible"
        :layout="layout"
        :providers="activeGatewayProviderGroups"
        :active-provider-prefix="activeGatewayProviderPrefix"
        :is-favorites-only="isFavoritesOnly"
        :has-favorites="hasFavorites"
        @toggle-provider="toggleGatewayProvider"
        @toggle-favorites="toggleFavoritesOnly"
      />
      <div
        ref="resultsContainer"
        data-testid="models-picker-results"
        class="flex-1 min-h-0 overflow-y-auto p-1.5"
        :class="{
          'pb-9': !activeGateway && !isVoiceMode && filteredModels.length,
          'overscroll-contain': isSheet
        }"
        :style="isSheet ? resultsFadeStyle : undefined"
      >
        <ChatInputModelsTriggerKeyPrompt
          v-if="isActiveGatewayKeyless"
          hide-action
          :title="activeGatewayPrompt.title"
          :description="activeGatewayPrompt.description"
        />
        <ChatInputModelsTriggerVoiceChatModelList
          v-else-if="isVoiceMode && voiceKind === 'chat'"
          ref="voiceList"
          :key="`chat-${activeGateway?.id ?? 'direct'}`"
          :models="voiceChatVisibleModels"
          :has-chained-option="isChainedOptionVisible"
          :is-open="isOpen"
          :listbox-id="listboxId"
          :is-highlight-visible="isHighlightVisible"
          :has-active-filters="hasActiveFilters"
          :empty-message="emptyMessage"
          @clear-filters="clearFilters"
          @highlight="onVoiceHighlight"
        />
        <ChatInputModelsTriggerReadAloudModelList
          v-else-if="isVoiceMode && voiceKind === 'read-aloud'"
          ref="voiceList"
          :key="`read-aloud-${activeGateway?.id ?? 'direct'}`"
          :models="readAloudVisibleModels"
          :is-open="isOpen"
          :listbox-id="listboxId"
          :is-highlight-visible="isHighlightVisible"
          :has-active-filters="hasActiveFilters"
          :empty-message="emptyMessage"
          @clear-filters="clearFilters"
          @highlight="onVoiceHighlight"
        />
        <ChatInputModelsTriggerVoiceModelList
          v-else-if="isVoiceMode"
          ref="voiceList"
          :key="activeGateway?.id ?? 'direct'"
          :entries="dictationVisibleEntries"
          :favorite-ids="favoriteVoiceModels"
          :listbox-id="listboxId"
          :is-highlight-visible="isHighlightVisible"
          :has-active-filters="hasActiveFilters"
          :empty-message="emptyMessage"
          :gateway-matches="voiceGatewaySearchMatches"
          @selected="emit('close', { restoreFocus: true })"
          @toggle-favorite="toggleFavoriteVoiceModel"
          @clear-filters="clearFilters"
          @open-gateway="openVoiceGatewaySearch"
          @highlight="onVoiceHighlight"
        />
        <ChatInputModelsTriggerGatewayModelList
          v-else-if="activeGateway"
          ref="gatewayList"
          :key="activeGateway.id"
          :gateway-id="activeGateway.id"
          :gateway-label="activeGateway.label"
          :search-term="searchTerm"
          :is-favorites-only="isFavoritesOnly"
          :is-free-only="isFreeOnly"
          :is-vision-only="isVisionOnly"
          :capability-filters="activeCapabilityFilters"
          :active-provider-prefix="activeGatewayProviderPrefix"
          :favorite-model-ids="activeGatewayFavorites"
          :selected-model-id="selectedGatewayModelId"
          :detail-model-id="detailModelId"
          :listbox-id="listboxId"
          :is-highlight-visible="isHighlightVisible"
          :filter-model="isGatewayModelShown"
          :is-web-search-off="offTools.has('web-search')"
          :recommended-direct-models="recommendedDirectModels"
          :recommended-only="isRecommendedOnly"
          :google-data-reason-for="gatewayGoogleDataReasonFor"
          @select="selectGatewayModel"
          @toggle-favorite="toggleGatewayFavorite"
          @toggle-detail="toggleDetail"
          @close-detail="closeDetail"
          @clear-filters="clearFilters"
          @highlight="onGatewayHighlight"
          @pending-change="onGatewayPendingChange"
          @provider-groups-change="onGatewayProviderGroupsChange"
        />
        <template v-else>
          <div
            :id="listboxId"
            role="listbox"
            aria-label="Models"
          >
            <template
              v-for="section in sections"
              :key="section.id"
            >
              <p
                v-if="section.label"
                :id="`${section.id}-label`"
                class="px-2 pt-1.5 pb-1 text-[0.65rem] font-semibold uppercase tracking-wide opacity-50"
              >
                {{ section.label }}
              </p>
              <ul
                class="flex flex-col gap-0.5"
                :role="section.label ? 'group' : 'presentation'"
                :aria-labelledby="section.label
                  ? `${section.id}-label`
                  : undefined
                "
              >
                <template
                  v-for="entry in section.entries"
                  :key="entry.model.id"
                >
                  <ChatInputModelsTriggerModelItem
                    :model="entry.model"
                    :provider-id="entry.providerId"
                    :provider-name="entry.providerName"
                    :is-key-missing="isModelKeyMissing(entry)"
                    :is-own-key="!isCatalogOnly
                      && isOwnKeyInOrganization(entry.providerId)"
                    :free-use="getModelFreeUse(entry)"
                    :is-selected="
                      selectedProviderModelId === entry.model.id
                    "
                    :is-highlighted="
                      isHighlightVisible
                        && highlightedModelId === entry.model.id
                    "
                    :is-favorite="
                      favoriteModels.includes(entry.model.id)
                    "
                    :is-detail-open="detailModelId === entry.model.id"
                    :is-recommended="
                      recommendedModelIds.includes(entry.model.id)
                    "
                    :google-data-reason="
                      googleDataReasonFor({
                        providerId: entry.providerId,
                        modelId: entry.model.id,
                      })
                    "
                    @select="selectModel(entry.model.id)"
                    @toggle-favorite="
                      toggleFavoriteModel(entry.model.id)
                    "
                    @toggle-detail="toggleDetail(entry.model.id)"
                  />
                  <li
                    v-if="detailModelId === entry.model.id"
                    role="presentation"
                    class="py-0.5"
                  >
                    <ChatInputModelsTriggerModelDetail
                      :model="entry.model"
                      :provider-name="entry.providerName"
                      :is-key-missing="isModelKeyMissing(entry)"
                      :payer="getModelPayer(entry)"
                      @close="closeDetail"
                    />
                  </li>
                </template>
              </ul>
            </template>
          </div>
          <div
            v-if="legacyModels.length"
            data-testid="models-picker-legacy"
            class="mt-1 pt-1 border-t border-base-content/10"
          >
            <button
              :id="legacyLabelId"
              type="button"
              data-testid="models-picker-legacy-toggle"
              class="w-full flex items-center gap-1.5 px-2 py-1.5 rounded-xl text-[0.65rem] font-semibold uppercase tracking-wide opacity-50 cursor-pointer transition-colors hover:bg-base-content/5 hover:opacity-80"
              :aria-expanded="isLegacyExpanded"
              :aria-controls="
                isLegacyExpanded ? legacyListId : undefined
              "
              @click="toggleLegacy"
            >
              <Icon
                name="lucide:chevron-right"
                size="12"
                class="transition-transform"
                :class="{ 'rotate-90': isLegacyExpanded }"
              />
              {{ legacyLabel }}
            </button>
            <ul
              v-if="isLegacyExpanded"
              :id="legacyListId"
              data-testid="models-picker-legacy-list"
              role="listbox"
              :aria-labelledby="legacyLabelId"
              class="flex flex-col gap-0.5"
            >
              <template
                v-for="entry in legacyModels"
                :key="entry.model.id"
              >
                <ChatInputModelsTriggerModelItem
                  :model="entry.model"
                  :provider-id="entry.providerId"
                  is-legacy
                  :is-selected="false"
                  :is-highlighted="false"
                  :is-favorite="false"
                  :is-detail-open="detailModelId === entry.model.id"
                  @toggle-detail="toggleDetail(entry.model.id)"
                />
                <li
                  v-if="detailModelId === entry.model.id"
                  role="presentation"
                  class="py-0.5"
                >
                  <ChatInputModelsTriggerModelDetail
                    :model="entry.model"
                    :provider-name="entry.providerName"
                    @close="closeDetail"
                  />
                </li>
              </template>
            </ul>
          </div>
          <div
            v-if="!filteredModels.length && !legacyModels.length"
            data-testid="models-picker-empty"
            class="min-h-full flex flex-col items-center justify-center gap-2 px-4 py-10 text-center"
          >
            <Icon
              name="lucide:search-x"
              size="24"
              class="opacity-40"
            />
            <p class="text-xs opacity-60">
              {{ emptyMessage }}
            </p>
            <button
              v-if="hasActiveFilters"
              type="button"
              data-testid="models-picker-clear-filters"
              class="btn btn-ghost btn-xs rounded-full text-accent hitslop"
              @click="clearFilters"
            >
              Clear filters
            </button>
          </div>
        </template>
      </div>
    </div>
    <ChatInputModelsTriggerGatewayRail
      v-if="gatewayRailItems.length || isVoiceChipVisible"
      :layout="layout"
      :gateways="gatewayRailItems"
      :active-gateway-id="activeGateway?.id ?? null"
      :is-pending="isGatewayCatalogPending"
      :show-voice="isVoiceChipVisible"
      :is-voice-active="isVoiceMode"
      @toggle-gateway="toggleGateway"
      @toggle-voice="toggleVoiceMode"
    />
  </div>
</template>

<script setup lang="ts">
import {
  VOICE_INPUT_FEATURE_KEY,
  listTranscriptionModels,
} from '#shared/utils/voice-input'
import type { TranscriptionModelEntry } from '#shared/utils/voice-input'
import type { ReadAloudModel } from '#shared/types/read-aloud.d'
import type { VoiceChatModel } from '#shared/types/voice-chat.d'
import {
  getReadAloudKeyProviderId,
  getReadAloudVendorId,
  isReadAloudGateway,
  READ_ALOUD_FEATURE_KEY,
  READ_ALOUD_ROUTE_IDS,
} from '#shared/utils/read-aloud'
import { READ_ALOUD_MODELS } from '#shared/utils/read-aloud-models'
import { isDeepResearchModel } from '#shared/utils/research'
import {
  getVoiceChatRoute,
  VOICE_CHAT_FEATURE_KEY,
} from '#shared/utils/voice-chat'
import {
  CHAINED_VOICE_CHAT_ID,
  CHAINED_VOICE_CHAT_NAME,
} from '#shared/utils/voice-chat-chained'
import { VOICE_CHAT_MODELS } from '#shared/utils/voice-chat-models'
import type { SegmentedOption } from '~/types/chat-input-tools'
import type { FreeUse } from '~/types/free-models'
import { getVoiceInputLanguageOptions } from '~/utils/voice-input/languages'
import type { GatewayId, GatewayModel } from '#shared/types/gateways.d'
import type {
  Model,
  ModelTool,
  Provider,
  Providers,
} from '#shared/types/providers.d'
import type {
  GatewayCapabilityFilter,
  GatewayCapabilityFilterOption,
  GatewayProviderGroup,
  ModelCategory,
  ModelCategoryOption,
  PickerLayout,
  PickerMode,
  PickerModel,
  PickerSection,
  VoiceGatewaySearchMatch,
} from '~/types/models-picker'
import type {
  AllowedModelInput,
  ModelLimits,
} from '#shared/utils/allowed-models'
import { resolveGatewayLimitTier } from '#shared/utils/gateway-pricing'
import { isGatewayToolAllowed } from '#shared/utils/gateway-capabilities'
import { isModelLegacy } from '#shared/utils/model-lifecycle'
import type { RecommendedDirectModel } from '#shared/utils/memory-recommended-models'
import { enabledGateways, providerMeta } from '#shared/utils/provider-meta'
import type { OffTools } from '#shared/utils/tool-switches'
import {
  NO_OFF_TOOLS,
  withoutOffTools,
} from '#shared/utils/tool-switches'

const POPOVER_ROOT_CLASS = 'bubble-without-background max-h-[var(--models-popover-height,60dvh)] bg-base-100 border border-base-content/10 shadow-xl'

/**
 * The strut keeps a short list 14rem high. It is not a `min-height` on the
 * list, because the list must still shrink when the window is low. Otherwise
 * it runs under the gateway row (BES-745).
 */
const POPOVER_BODY_CLASS = 'before:w-0 before:h-56 before:shrink-0'

const GATEWAY_CAPABILITY_FILTER_TOOLS: Partial<
  Record<GatewayCapabilityFilter, ModelTool>
> = {
  'web-search': 'web_search',
  'image-generation': 'image_generation',
}

interface KeyBanner {
  /** Free models work without the key. */
  isFree?: boolean
  testId: string
  title: string
  description: string
  actionLabel: string
  to: string | null
}

interface GatewayListHandle {
  moveHighlight: (step: number) => void
  highlightFirst: () => void
  highlightLast: () => void
  selectHighlighted: () => void
  resetHighlight: () => void
}

type VoiceKind = 'dictation' | 'chat' | 'read-aloud'

interface VoiceKindText {
  icon: string
  title: string
  use: string
  /** Null when the language is found in the text itself. */
  languageLabel: string | null
}

/** What the rails, the search and the counts need from any voice model. */
interface VoicePickerEntry {
  id: string
  modelId: string
  name: string
  provider: string
  route: string
  gateway?: string | null
  isLegacy: boolean
}

/** It belongs to no provider, so only the list without a filter has it. */
const CHAINED_VOICE_CHAT_ENTRY: VoicePickerEntry = {
  id: CHAINED_VOICE_CHAT_ID,
  modelId: CHAINED_VOICE_CHAT_ID,
  name: CHAINED_VOICE_CHAT_NAME,
  provider: '',
  route: '',
  gateway: null,
  isLegacy: false,
}

const VOICE_KIND_OPTIONS: SegmentedOption<VoiceKind>[] = [
  {
    value: 'dictation',
    label: 'Dictation',
    icon: 'lucide:mic',
    testId: 'models-picker-voice-kind-dictation',
  },
  {
    value: 'chat',
    label: 'Voice chat',
    icon: 'lucide:audio-lines',
    testId: 'models-picker-voice-kind-chat',
  },
  {
    value: 'read-aloud',
    label: 'Read aloud',
    icon: 'lucide:volume-2',
    testId: 'models-picker-voice-kind-read-aloud',
  },
]

const VOICE_KIND_TEXTS: Record<VoiceKind, VoiceKindText> = {
  'dictation': {
    icon: 'lucide:mic',
    title: 'Voice input',
    use: 'dictation',
    languageLabel: 'Dictation language',
  },
  'chat': {
    icon: 'lucide:audio-lines',
    title: 'Voice chat',
    use: 'voice chats',
    languageLabel: 'Language you speak',
  },
  'read-aloud': {
    icon: 'lucide:volume-2',
    title: 'Read aloud',
    use: 'reading replies',
    languageLabel: null,
  },
}

const props = withDefaults(defineProps<{
  isOpen: boolean
  selectedModelId: string | null
  selectedGatewayId: GatewayId | null
  filterModel?: (model: Model) => boolean
  filterGatewayModel?: (model: GatewayModel) => boolean
  recommendedModelIds?: string[]
  recommendedFilter?: boolean
  layout?: PickerLayout
  voiceInput?: boolean
  openInVoice?: boolean
  /**
   * The models of the catalog, whatever keys the person has and whatever the
   * organization of the open space allows: a site admin picks for others. No
   * gateways, because a gateway is never a default.
   */
  isCatalogOnly?: boolean
}>(), {
  filterModel: undefined,
  filterGatewayModel: undefined,
  recommendedModelIds: () => [],
  recommendedFilter: false,
  layout: 'popover',
  voiceInput: false,
  openInVoice: false,
  isCatalogOnly: false,
})

const emit = defineEmits<{
  select: [selection: { modelId: string, gatewayId: GatewayId | null }]
  close: [options: { restoreFocus: boolean }]
}>()

const { providers } = getProviders()
const {
  favoriteModels,
  toggleFavoriteModel,
  getFavoriteGatewayModels,
  toggleFavoriteGatewayModel,
  favoriteVoiceModels,
  toggleFavoriteVoiceModel,
  voiceInput: voiceInputSettings,
  setVoiceInput,
} = useUserSetting()
const voiceInputFeature = useFeature(VOICE_INPUT_FEATURE_KEY)
const {
  hasVoiceKey,
  hasDirectVoiceKey,
  selectedModelId: selectedVoiceModelId,
} = useVoiceInputKeys()
const voiceChatFeature = useFeature(VOICE_CHAT_FEATURE_KEY)
const {
  model: usedVoiceChatModel,
  isChained: isVoiceChatChained,
  hasVoiceChatKey,
  chained: chainedVoiceChat,
} = useVoiceCall()
const readAloudFeature = useFeature(READ_ALOUD_FEATURE_KEY)
const { model: usedReadAloudModel } = useReadAloud()
const voiceLanguageId = useId()
const voiceLanguageOptions = getVoiceInputLanguageOptions()
const {
  hasKeyForProvider,
  hasAnyKey,
  areModelKeysOff,
  savedKeyProviderIds,
} = useUserKeys()
const {
  shownFreeModels,
  isFreeUseOver,
  isFreeChatModel,
  getFreeUse,
} = useFreeAccess()
const {
  organization,
  getKeysPath,
  getFeaturesPath,
  getPayer,
  describeMissingKey,
  isOwnKeyInOrganization,
} = useKeyAccess()
const {
  modelLimits: spaceModelLimits,
  offTools: spaceOffTools,
  isGatewayAllowed,
  isModelAllowed,
  isFeatureGroupOff,
  isProviderHidden,
} = useSpacePolicy()
const googleDataRecipient = useGoogleDataRecipientReason()
const { isDesktop } = useDevice()

const pickerMode = shallowRef<PickerMode>(getModeFromSelection())
const isVoiceFilter = shallowRef<boolean>(false)
const pickedVoiceKind = shallowRef<VoiceKind>('dictation')
const voiceHighlightedOptionId = shallowRef<string | null>(null)
const gatewayHighlightedOptionId = shallowRef<string | null>(null)
const gatewayProviderGroups = shallowRef<GatewayProviderGroup[]>([])
const activeGatewayProviderPrefix = shallowRef<string | null>(null)
const isGatewayCatalogPending = shallowRef<boolean>(false)
const gatewayList = useTemplateRef<GatewayListHandle>('gatewayList')
const voiceList = useTemplateRef<GatewayListHandle>('voiceList')
const searchQuery = shallowRef<string>('')
const activeProviderId = shallowRef<string | null>(null)
const isFavoritesOnly = shallowRef<boolean>(false)
const activeCategory = shallowRef<ModelCategory | null>(null)
const isVisionOnly = shallowRef<boolean>(false)
const isRecommendedOnly = shallowRef<boolean>(false)
const activeCapabilityFilters = shallowRef<GatewayCapabilityFilter[]>([])
const detailModelId = shallowRef<string | null>(null)
const highlightedModelId = shallowRef<string | null>(null)
const isLegacyExpanded = shallowRef<boolean>(false)
const isFilterSectionOpen = shallowRef<boolean>(false)
const isSearchFocused = shallowRef<boolean>(false)
const search = useTemplateRef<{ focus: () => void }>('search')
const isSheet = computed<boolean>(() => {
  return props.layout === 'sheet'
})

const resultsContainer = useTemplateRef<HTMLDivElement>('resultsContainer')
const { fadeStyle: resultsFadeStyle } = useScrollEdgeFade(() => {
  return isSheet.value ? resultsContainer.value : null
})

useNearViewportRows(resultsContainer, '.models-picker-row')
const listboxId = useId()
const filterSectionId = useId()
const legacyListId = useId()
const legacyLabelId = useId()

const modelLimits = computed<ModelLimits | null>(() => {
  return props.isCatalogOnly ? null : spaceModelLimits.value
})

const offTools = computed<OffTools>(() => {
  return props.isCatalogOnly ? NO_OFF_TOOLS : spaceOffTools.value
})

function googleDataReasonFor(
  recipient: Parameters<typeof googleDataRecipient.googleDataReasonFor>[0],
): string {
  return props.isCatalogOnly
    ? ''
    : googleDataRecipient.googleDataReasonFor(recipient)
}

/**
 * Without the models that the organization of the open space left out, and
 * without the research models when it turned deep research off. A tool that it
 * turned off is no feature of a model here.
 */
const chatProviders = computed<Providers>(() => {
  const isResearchOff = !props.isCatalogOnly && isFeatureGroupOff('research')

  if (!modelLimits.value && !isResearchOff) {
    return providers
  }

  return providers
    .map((provider) => {
      return {
        ...provider,
        models: provider.models.filter((model) => {
          return isModelAllowed({ modelId: model.id })
            && !(isResearchOff && isDeepResearchModel(model))
        }).map((model) => {
          return {
            ...model,
            tools: withoutOffTools(model.tools, offTools.value),
          }
        }),
      }
    })
    .filter(({ models }) => models.length > 0)
})

/** A gateway keeps its voice models, which are not in the list. */
function isGatewayShown(gatewayId: GatewayId): boolean {
  return isVoiceFilter.value
    ? !isProviderHidden(gatewayId)
    : isGatewayAllowed(gatewayId)
}

const gatewayCatalogs = useGatewayCatalogCache()

/** Without a key of the gateway only the free models can be picked. */
function isGatewayModelShown(model: GatewayModel): boolean {
  const { filterGatewayModel } = props
  const gatewayId = activeGateway.value?.id

  if (
    activeGateway.value?.hasKey === false
    && !isFreeChatModel({ gatewayId, modelId: model.id })
  ) {
    return false
  }

  return isModelAllowed({
    gatewayId,
    modelId: model.id,
    priceTier: resolveGatewayLimitTier(
      model,
      gatewayId ? gatewayCatalogs.value[gatewayId] : undefined,
    ),
    listed: model,
  })
  && (!filterGatewayModel || filterGatewayModel(model))
}

/**
 * `hasKeyForProvider` maps the `GatewayId` through `providerMeta` to the
 * `keys.provider` enum value it is stored under — `vercel` lives in the table
 * as `vercel-gateway`, so the bare id must never reach a key lookup.
 */
const gatewayRailItems = computed(() => {
  if (props.isCatalogOnly) {
    return []
  }

  return enabledGateways.filter(isGatewayShown).map((gatewayId) => {
    return {
      id: gatewayId,
      label: providerMeta[gatewayId]?.label ?? gatewayId,
      hasKey: hasKeyForProvider(gatewayId),
      hasFreeModels: listShownFreeModels(gatewayId).length > 0,
      isFreeUseOver: isEveryModelUsedUp(gatewayId),
    }
  })
})

/** What the site pays for with its key of this provider or gateway. */
function listShownFreeModels(payerId: string): AllowedModelInput[] {
  return props.isCatalogOnly
    ? []
    : shownFreeModels.value.filter((model) => {
      return getModelPayerId(model) === payerId
    })
}

function isEveryModelUsedUp(payerId: string): boolean {
  return listShownFreeModels(payerId).every((model) => {
    return getFreeUse(model)?.isUsedUp
  })
}

/** Without the models whose limit of today is reached. */
const freeModelCounts = computed<Record<string, number>>(() => {
  return Object.fromEntries(providers.map(({ id }) => {
    const freeModels = listShownFreeModels(id).filter((model) => {
      return !getFreeUse(model)?.isUsedUp
    })

    return [id, freeModels.length]
  }))
})

const hasDirectFreeModel = computed<boolean>(() => {
  return providers.some(({ id }) => listShownFreeModels(id).length > 0)
})

function getModelFreeUse({ model }: PickerModel): FreeUse | null {
  return props.isCatalogOnly ? null : getFreeUse({ modelId: model.id })
}

function getModelPayer(entry: PickerModel): string | null {
  const freeUse = getModelFreeUse(entry)

  if (freeUse) {
    return describeFreePayer(freeUse)
  }

  return props.isCatalogOnly ? null : getPayer(entry.providerId)
}

const keylessProviderIds = computed<string[]>(() => {
  if (props.isCatalogOnly) {
    return []
  }

  return providers
    .filter((provider) => {
      return !hasKeyForProvider(provider.id)
    })
    .map((provider) => {
      return provider.id
    })
})

/**
 * Null whenever the picker is browsing the curated catalog, which includes a
 * stored selection pointing at a gateway that is not enabled yet — that falls
 * back to provider mode rather than rendering a rail button nothing can serve.
 */
const activeGateway = computed(() => {
  const mode = pickerMode.value

  if (mode.source !== 'gateway') {
    return null
  }

  return gatewayRailItems.value.find((item) => {
    return item.id === mode.gatewayId
  }) ?? null
})

/**
 * The voice banner on a phone has room only for the short name, so "AI
 * Gateway" is kept for screen readers and wider screens.
 */
const activeGatewayName = computed<{ short: string, suffix: string }>(() => {
  const label = activeGateway.value?.label ?? ''
  const short = label.replace(/ AI Gateway$/, '')

  return { short, suffix: label.slice(short.length) }
})

const voiceKindOptions = computed<SegmentedOption<VoiceKind>[]>(() => {
  const active: Record<VoiceKind, boolean> = {
    'dictation': voiceInputFeature.value.active,
    'chat': voiceChatFeature.value.active,
    'read-aloud': readAloudFeature.value.active,
  }

  return VOICE_KIND_OPTIONS.filter(({ value }) => active[value])
})

/** What the voice models are for. */
const voiceKind = computed<VoiceKind>(() => {
  const isOffered = voiceKindOptions.value.some(({ value }) => {
    return value === pickedVoiceKind.value
  })

  return isOffered
    ? pickedVoiceKind.value
    : voiceKindOptions.value[0]?.value ?? 'dictation'
})

const voiceKindText = computed<VoiceKindText>(() => {
  return VOICE_KIND_TEXTS[voiceKind.value]
})

const selectedVoiceId = computed<string | null>(() => {
  switch (voiceKind.value) {
    case 'chat':
      return isVoiceChatChained.value
        ? CHAINED_VOICE_CHAT_ID
        : usedVoiceChatModel.value?.id ?? null
    case 'read-aloud':
      return usedReadAloudModel.value?.id ?? null
    default:
      return selectedVoiceModelId.value
  }
})

const hasReadAloudKey = computed<boolean>(() => {
  return READ_ALOUD_ROUTE_IDS.some((route) => {
    return savedKeyProviderIds.value?.includes(
      getReadAloudKeyProviderId(route),
    )
  })
})

function hasKeyForVoiceKind(kind: VoiceKind): boolean {
  switch (kind) {
    case 'chat':
      return hasVoiceChatKey.value
    case 'read-aloud':
      return hasReadAloudKey.value
    default:
      return hasVoiceKey.value
  }
}

const isVoiceChipVisible = computed<boolean>(() => {
  return props.voiceInput
    && voiceKindOptions.value.some(({ value }) => hasKeyForVoiceKind(value))
})

/**
 * Voice is a filter over the views the picker already has, not a view of
 * its own: the provider rail, a gateway with its vendor rail, favorites and
 * search all stay, and show voice models instead of chat models.
 */
const isVoiceMode = computed<boolean>(() => {
  return isVoiceFilter.value && isVoiceChipVisible.value
})

/**
 * Turning the filter on or off clears every other filter, like switching
 * between providers and a gateway does, and keeps the provider or gateway
 * view the user is in.
 */
function setVoiceFilter(value: boolean) {
  isVoiceFilter.value = value
  switchMode(pickerMode.value)
}

function toggleVoiceMode() {
  setVoiceFilter(!isVoiceFilter.value)
}

function setVoiceKind(kind: VoiceKind) {
  pickedVoiceKind.value = kind
  switchMode(pickerMode.value)
}

const dictationEntries = computed<TranscriptionModelEntry[]>(() => {
  return isVoiceChipVisible.value
    ? listTranscriptionModels(providers).filter((entry) => {
      return !isProviderHidden(entry.route)
    })
    : []
})

const voiceChatModels = computed<VoiceChatModel[]>(() => {
  return VOICE_CHAT_MODELS.filter((model) => {
    return !isProviderHidden(getVoiceChatRoute(model))
  })
})

const readAloudModels = computed<ReadAloudModel[]>(() => {
  return READ_ALOUD_MODELS.filter(({ route }) => !isProviderHidden(route))
})

const voiceEntries = computed<VoicePickerEntry[]>(() => {
  if (voiceKind.value === 'chat') {
    const entries = voiceChatModels.value.map((model): VoicePickerEntry => {
      return {
        id: model.id,
        modelId: model.apiId,
        name: model.name,
        provider: model.provider,
        route: getVoiceChatRoute(model),
        gateway: model.gateway,
        isLegacy: false,
      }
    })

    return chainedVoiceChat.isOffered.value
      ? [...entries, CHAINED_VOICE_CHAT_ENTRY]
      : entries
  }

  if (voiceKind.value === 'read-aloud') {
    return readAloudModels.value.map((model) => {
      return {
        id: model.id,
        modelId: model.apiId,
        name: model.name,
        provider: getReadAloudVendorId(model),
        route: model.route,
        gateway: isReadAloudGateway(model.route) ? model.route : null,
        isLegacy: false,
      }
    })
  }

  return dictationEntries.value.map((entry) => {
    return {
      id: entry.id,
      modelId: entry.model.id,
      name: entry.model.name,
      provider: entry.provider,
      route: entry.route,
      gateway: entry.gateway,
      isLegacy: isModelLegacy(entry.model),
    }
  })
})

const voiceScopeEntries = computed<VoicePickerEntry[]>(() => {
  const gateway = activeGateway.value

  return voiceEntries.value.filter((entry) => {
    return gateway ? entry.gateway === gateway.id : !entry.gateway
  })
})

const voiceScopeFavoriteIds = computed<string[]>(() => {
  return favoriteVoiceModels.value.filter((entryId) => {
    return voiceScopeEntries.value.some((entry) => {
      return entry.id === entryId
    })
  })
})

const voiceProviderCounts = computed<Record<string, number>>(() => {
  const counts: Record<string, number> = {}

  for (const entry of voiceScopeEntries.value) {
    if (entry.gateway || entry.isLegacy) {
      continue
    }

    counts[entry.route] = (counts[entry.route] ?? 0) + 1
  }

  return counts
})

const railProviders = computed(() => {
  if (!isVoiceMode.value) {
    return chatProviders.value
  }

  return providers.filter((provider) => {
    return !!voiceProviderCounts.value[provider.id]
  })
})

const voiceGatewayProviderGroups = computed<GatewayProviderGroup[]>(() => {
  if (!activeGateway.value) {
    return []
  }

  const counts = new Map<string, number>()

  for (const entry of voiceScopeEntries.value) {
    if (entry.isLegacy) {
      continue
    }

    counts.set(entry.provider, (counts.get(entry.provider) ?? 0) + 1)
  }

  return [...counts].map(([prefix, count]) => {
    return { prefix, count }
  })
})

const activeGatewayProviderGroups = computed<GatewayProviderGroup[]>(() => {
  return isVoiceMode.value
    ? voiceGatewayProviderGroups.value
    : gatewayProviderGroups.value
})

function matchesVoiceSearch(entry: VoicePickerEntry): boolean {
  const term = searchTerm.value

  return entry.name.toLowerCase().includes(term)
    || entry.modelId.toLowerCase().includes(term)
}

/**
 * The same rules as the chat list: a search looks through every model of
 * the view and ignores the rail, otherwise the rail's provider or vendor and
 * the favorites switch narrow the list.
 */
const voiceVisibleIds = computed<string[]>(() => {
  const visible = voiceScopeEntries.value.filter((entry) => {
    if (isSearching.value) {
      return matchesVoiceSearch(entry)
    }

    if (
      isFavoritesOnly.value
      && !voiceScopeFavoriteIds.value.includes(entry.id)
    ) {
      return false
    }

    if (activeGateway.value) {
      return !activeGatewayProviderPrefix.value
        || entry.provider === activeGatewayProviderPrefix.value
    }

    return !activeProviderId.value || entry.route === activeProviderId.value
  })

  return visible.map(entry => entry.id)
})

const dictationVisibleEntries = computed<TranscriptionModelEntry[]>(() => {
  return dictationEntries.value.filter((entry) => {
    return voiceVisibleIds.value.includes(entry.id)
  })
})

const voiceChatVisibleModels = computed<VoiceChatModel[]>(() => {
  return voiceChatModels.value.filter((model) => {
    return voiceVisibleIds.value.includes(model.id)
  })
})

const isChainedOptionVisible = computed<boolean>(() => {
  return voiceVisibleIds.value.includes(CHAINED_VOICE_CHAT_ID)
})

const readAloudVisibleModels = computed<ReadAloudModel[]>(() => {
  return readAloudModels.value.filter((model) => {
    return voiceVisibleIds.value.includes(model.id)
  })
})

/**
 * When a search finds no direct voice model, the empty state names the
 * gateways that have a match (Whisper is gateway-only), so the user does not
 * have to open each gateway to look.
 */
const voiceGatewaySearchMatches = computed<VoiceGatewaySearchMatch[]>(() => {
  if (
    !isVoiceMode.value
    || !isSearching.value
    || activeGateway.value
    || voiceVisibleIds.value.length
  ) {
    return []
  }

  return gatewayRailItems.value
    .map((gateway) => {
      const count = voiceEntries.value.filter((entry) => {
        return entry.gateway === gateway.id && matchesVoiceSearch(entry)
      }).length

      return { id: gateway.id, label: gateway.label, count }
    })
    .filter((match) => {
      return match.count > 0
    })
})

function openVoiceGatewaySearch(gatewayId: GatewayId) {
  const query = searchQuery.value

  switchMode({ source: 'gateway', gatewayId })
  searchQuery.value = query
}

function onVoiceHighlight(optionId: string | null) {
  voiceHighlightedOptionId.value = optionId
}

function onVoiceLanguageChange(event: Event) {
  const value = (event.target as HTMLSelectElement).value

  setVoiceInput({ language: value || null })
}

/** Nothing to show in it: no key, and no free models either. */
const isActiveGatewayKeyless = computed<boolean>(() => {
  const gateway = activeGateway.value

  return gateway?.hasKey === false
    && (isVoiceMode.value || !gateway.hasFreeModels)
})

const activeGatewayPrompt = computed(() => {
  const label = activeGateway.value?.label ?? 'This gateway'

  return {
    title: `${label} models`,
    description: `${describeMissingKey(
      `${label} key`,
      'to browse them here',
    )}.`,
  }
})

/**
 * The `?provider=` link of the key page opens and scrolls to that provider's
 * card, where its "How to get a key" guide lives. A gateway id is also a
 * `providerMeta` id, so the same link shape serves both modes. A member of an
 * organization gets no link, only the advice to ask its owner or admin.
 */
function buildKeyBanner(
  banner: Omit<KeyBanner, 'to'>,
  providerId: string | null,
): KeyBanner {
  const to = getKeysPath({ provider: providerId })

  return {
    ...banner,
    description: to
      ? banner.description
      : 'Ask an owner or admin to add one.',
    to,
  }
}

function getShortProviderLabel({ id, name }: Provider): string {
  return providerMeta[id]?.shortLabel ?? providerMeta[id]?.label ?? name
}

const selectedRailProvider = computed(() => {
  if (!isRailFilterApplied.value || !activeProviderId.value) {
    return null
  }

  return providers.find((provider) => {
    return provider.id === activeProviderId.value
  }) ?? null
})

/** Free models work already, so the key is only for the rest. */
function buildFreeBanner(
  title: string,
  providerId: string | null,
  isUsedUp: boolean,
): KeyBanner {
  const to = getKeysPath({ provider: providerId })

  return {
    isFree: !isUsedUp,
    testId: 'models-picker-free-banner',
    title: isUsedUp ? 'Free use is over for today' : title,
    description: isUsedUp
      ? `Free again at 00:00 UTC.${to ? ' Add a key to go on.' : ''}`
      : `Besidka pays.${to ? ' Add a key for the rest.' : ''}`,
    actionLabel: 'Add key',
    to,
  }
}

const keyBanner = computed<KeyBanner | null>(() => {
  if (props.isCatalogOnly) {
    return null
  }

  const gateway = activeGateway.value

  if (gateway) {
    if (gateway.hasKey !== false) {
      return null
    }

    if (!isActiveGatewayKeyless.value) {
      return buildFreeBanner(
        'These models are free',
        gateway.id,
        isEveryModelUsedUp(gateway.id),
      )
    }

    return buildKeyBanner({
      testId: 'models-picker-gateway-key-banner',
      title: `${gateway.label} needs a key`,
      description: 'Add one to browse its models.',
      actionLabel: 'Add key',
    }, gateway.id)
  }

  if (areModelKeysOff.value && !shownFreeModels.value.length) {
    const to = getFeaturesPath()

    return {
      testId: 'models-picker-off-banner',
      title: 'Every provider with a key is off',
      description: to
        ? 'Turn one on for all members.'
        : 'Ask an owner or admin to turn one on.',
      actionLabel: 'Open features',
      to,
    }
  }

  const provider = selectedRailProvider.value

  if (provider && listShownFreeModels(provider.id).length) {
    return buildFreeBanner(
      `Free ${getShortProviderLabel(provider)} models`,
      provider.id,
      isEveryModelUsedUp(provider.id),
    )
  }

  if (
    !provider
    && shownFreeModels.value.length
    && (!hasAnyKey.value || areModelKeysOff.value)
  ) {
    return buildFreeBanner(
      'Free models are ready',
      null,
      isFreeUseOver.value,
    )
  }

  if (!hasAnyKey.value && !shownFreeModels.value.length) {
    return buildKeyBanner({
      testId: 'models-picker-key-banner',
      title: 'No API keys yet',
      description: organization.value
        ? 'Chats here run on the organization\'s keys. Add one to start.'
        : 'Besidka runs on your own keys. Add one to start.',
      actionLabel: 'Add a key',
    }, provider?.id ?? null)
  }

  if (!provider || hasKeyForProvider(provider.id)) {
    return null
  }

  const label = getShortProviderLabel(provider)

  return buildKeyBanner({
    testId: 'models-picker-provider-key-banner',
    title: `No ${label} key yet`,
    description: 'Add one to use these models.',
    actionLabel: 'Add key',
  }, provider.id)
})

const activeGatewayFavorites = computed<string[]>(() => {
  const gateway = activeGateway.value

  return gateway ? getFavoriteGatewayModels(gateway.id) : []
})

const selectedProviderModelId = computed<string | null>(() => {
  return props.selectedGatewayId === null ? props.selectedModelId : null
})

const selectedGatewayModelId = computed<string | null>(() => {
  const gateway = activeGateway.value

  if (!gateway || props.selectedGatewayId !== gateway.id) {
    return null
  }

  return props.selectedModelId
})

/**
 * `filterModel` runs before every other filter, so a caller-hidden model
 * never reaches the sections, the legacy list or the keyboard highlight.
 */
const allModels = computed<PickerModel[]>(() => {
  const entries = chatProviders.value.flatMap((provider) => {
    return provider.models.map((model) => {
      return {
        model,
        providerId: provider.id,
        providerName: provider.name,
      }
    })
  })
  const { filterModel } = props

  if (!filterModel) {
    return entries
  }

  return entries.filter(({ model }) => {
    return filterModel(model)
  })
})

/**
 * Gateway ids never match the curated ids, so a gateway model is recommended
 * through the direct models flagged here, paired with their provider so the
 * vendor on a gateway id can be compared (`memory-recommended-models.ts`).
 */
const recommendedDirectModels = computed<RecommendedDirectModel[]>(() => {
  if (!props.recommendedModelIds.length) {
    return []
  }

  return providers.flatMap((provider) => {
    return provider.models
      .filter((model) => {
        return props.recommendedModelIds.includes(model.id)
      })
      .map((model) => {
        return { providerId: provider.id, modelId: model.id }
      })
  })
})

const searchTerm = computed<string>(() => {
  return searchQuery.value.trim().toLowerCase()
})

const isSearching = computed<boolean>(() => {
  return searchTerm.value.length > 0
})

const hasFavorites = computed<boolean>(() => {
  if (isVoiceMode.value) {
    return voiceScopeFavoriteIds.value.length > 0
  }

  if (activeGateway.value) {
    return activeGatewayFavorites.value.length > 0
  }

  return favoriteModels.value.length > 0
})

/**
 * Provider mode only. A gateway hands its vendor separation to
 * `GatewayProviderRail.vue`, which carries the favorites filter for that mode
 * so the panel never stacks two rails against the same left edge.
 */
const isRailVisible = computed<boolean>(() => {
  return !isSearching.value && !activeGateway.value
})

const isRailFilterApplied = computed<boolean>(() => {
  if (isSearching.value) {
    return false
  }

  return !!activeProviderId.value || isFavoritesOnly.value
})

/**
 * The keyboard highlight only means something while the search field can
 * take arrow keys and Enter. On a touch sheet a gray row with no focus behind
 * it reads as a second selection, so the sheet shows it only while searching.
 */
const isHighlightVisible = computed<boolean>(() => {
  return !isSheet.value || isSearchFocused.value
})

const hasActiveMenuFilter = computed<boolean>(() => {
  return activeCategory.value !== null
    || isVisionOnly.value
    || activeCapabilityFilters.value.length > 0
})

const hasActiveFilters = computed<boolean>(() => {
  return activeCategory.value !== null
    || isVisionOnly.value
    || isRecommendedOnly.value
    || activeCapabilityFilters.value.length > 0
    || isRailFilterApplied.value
    || !!activeGatewayProviderPrefix.value
})

const customResearchFeature = useFeature('research.custom')

/**
 * A gateway catalog carries none of the curated chat/research/image-generation
 * classification the direct options filter on, so the two modes offer
 * different categories through the same control rather than showing one that
 * can only ever match nothing.
 */
const filterCategoryOptions = computed<ModelCategoryOption[]>(() => {
  const options = activeGateway.value
    ? gatewayModelCategoryOptions
    : hasDirectFreeModel.value
      ? [freeCategoryOption, ...modelCategoryOptions]
      : modelCategoryOptions

  return options.filter(({ value }) => {
    return value !== 'image-generation'
      || !offTools.value.has('image-generation')
  })
})

/**
 * Hides a policy-gated option for a gateway whose send path can never carry
 * that tool (Cloudflare allows neither web search nor image generation) —
 * offering a filter no model could ever match would be a dead control. The
 * same goes for a tool that the organization turned off.
 */
const filterCapabilityOptions
  = computed<GatewayCapabilityFilterOption[]>(() => {
    const gateway = activeGateway.value

    if (!gateway) {
      return []
    }

    return gatewayCapabilityFilterOptions.filter((option) => {
      if (option.value === 'research') {
        return customResearchFeature.value.active
      }

      const tool = GATEWAY_CAPABILITY_FILTER_TOOLS[option.value]

      return !tool || (
        isGatewayToolAllowed(gateway.id, tool)
        && withoutOffTools([tool], offTools.value).length > 0
      )
    })
  })

const isFreeOnly = computed<boolean>(() => {
  return activeCategory.value === 'free'
})

/**
 * A single-provider catalog has nothing to filter by — this only happens
 * when a gateway's real vendor prefixes collapse to one distinct value
 * after `getGatewayModelProviderPrefix()` (Cloudflare vendor extraction was
 * fixed in `shared/utils/gateway-model-id.ts`, so it now reports each
 * `@cf/vendor/...` model's real vendor instead of the shared `@cf`
 * namespace). The favorites filter alone still earns the rail, which is what
 * the provider-mode rail rendered here before the vendors joined it.
 */
const isGatewayProviderRailVisible = computed<boolean>(() => {
  if (
    !activeGateway.value
    || isActiveGatewayKeyless.value
    || isSearching.value
  ) {
    return false
  }

  return activeGatewayProviderGroups.value.length > 1 || hasFavorites.value
})

function matchesActiveCategory(entry: PickerModel): boolean {
  if (activeCategory.value === null) {
    return true
  }

  return isFreeOnly.value
    ? getModelFreeUse(entry) !== null
    : matchesModelCategory(
      entry.model,
      activeCategory.value,
      customResearchFeature.value.active,
    )
}

function matchesActiveFilters(entry: PickerModel): boolean {
  const { model, providerId } = entry
  const matchesSearch = !isSearching.value
    || model.name.toLowerCase().includes(searchTerm.value)

  if (!matchesSearch) {
    return false
  }

  if (!matchesActiveCategory(entry)) {
    return false
  }

  if (isVisionOnly.value && !hasVisionCapability(model)) {
    return false
  }

  if (
    isRecommendedOnly.value
    && !props.recommendedModelIds.includes(model.id)
  ) {
    return false
  }

  if (!isRailFilterApplied.value) {
    return true
  }

  if (isFavoritesOnly.value && !favoriteModels.value.includes(model.id)) {
    return false
  }

  return !activeProviderId.value || providerId === activeProviderId.value
}

const matchingModels = computed<PickerModel[]>(() => {
  return allModels.value.filter(matchesActiveFilters)
})

const filteredModels = computed<PickerModel[]>(() => {
  return matchingModels.value.filter(({ model }) => {
    return !isModelLegacy(model)
  })
})

const legacyModels = computed<PickerModel[]>(() => {
  return matchingModels.value.filter(({ model }) => {
    return isModelLegacy(model)
  })
})

/** A model that the site pays for needs no key (BES-801). */
function isModelKeyMissing({ model, providerId }: PickerModel): boolean {
  return keylessProviderIds.value.includes(providerId)
    && !isFreeChatModel({ modelId: model.id })
}

/**
 * Keyboard navigation and Enter-to-choose run over this list, not over
 * `filteredModels`: a keyless row is rendered but not selectable, so letting
 * the highlight land on one would hand the user an Enter key that silently
 * does nothing. Empty in gateway mode, which keeps the curated catalog out of
 * reach of the arrow keys while a gateway owns the panel — including when a
 * keyless gateway replaces the model list entirely and there is no gateway
 * list handle to delegate to.
 */
const selectableModels = computed<PickerModel[]>(() => {
  if (activeGateway.value || isVoiceMode.value) {
    return []
  }

  return filteredModels.value.filter((entry) => {
    return !isModelKeyMissing(entry)
  })
})

const legacyLabel = computed<string>(() => {
  const count = legacyModels.value.length

  return `${count} legacy ${count === 1 ? 'model' : 'models'}`
})

const sections = computed<PickerSection[]>(() => {
  const favorites = filteredModels.value.filter(({ model }) => {
    return favoriteModels.value.includes(model.id)
  })
  const others = filteredModels.value.filter(({ model }) => {
    return !favoriteModels.value.includes(model.id)
  })

  if (!favorites.length || !others.length) {
    return [{ id: 'all', label: '', entries: [...favorites, ...others] }]
  }

  return [
    { id: 'favorites', label: 'Favorites', entries: favorites },
    { id: 'others', label: 'Other models', entries: others },
  ]
})

const highlightedOptionId = computed<string | undefined>(() => {
  if (isVoiceMode.value) {
    return voiceHighlightedOptionId.value ?? undefined
  }

  if (activeGateway.value) {
    return gatewayHighlightedOptionId.value ?? undefined
  }

  if (!highlightedModelId.value) {
    return undefined
  }

  return `model-option-${highlightedModelId.value}`
})

const emptyMessage = computed<string>(() => {
  if (isVoiceMode.value && !voiceScopeEntries.value.length) {
    return `No ${voiceKindText.value.title.toLowerCase()} models under ${
      activeGateway.value?.label ?? 'these providers'}.`
  }

  if (hasActiveFilters.value) {
    return 'No models match the selected filters.'
  }

  if (modelLimits.value && !allModels.value.length) {
    return gatewayRailItems.value.length
      ? 'The models that you can use here are under a gateway below.'
      : getFeaturesPath()
        ? 'Members have no models here. Choose them in the features of the '
        + 'organization.'
        : 'There are no models here yet. Ask an owner or admin of the '
          + 'organization.'
  }

  return `No models match “${searchQuery.value.trim()}”.`
})

/**
 * Assigns a new empty list only when filters are set: a new array always
 * fires the filter watcher, which moves the highlight to the first model and
 * would undo the selected model's highlight (and its scroll) on every open.
 */
function clearCapabilityFilters() {
  if (!activeCapabilityFilters.value.length) {
    return
  }

  activeCapabilityFilters.value = []
}

/**
 * Runs at the start of every open and on `@after-leave` — a reopen mid-fade
 * never fires `after-leave`. Leaves `gatewayHighlightedOptionId` alone; that
 * belongs to the gateway list's own `resetHighlight()`.
 */
function resetTransientState() {
  searchQuery.value = ''
  activeCategory.value = null
  isVisionOnly.value = false
  isRecommendedOnly.value = false
  clearCapabilityFilters()
  isLegacyExpanded.value = false
  isFilterSectionOpen.value = false
  highlightedModelId.value = null
  closeDetail()
}

function toggleFilterSection() {
  isFilterSectionOpen.value = !isFilterSectionOpen.value
}

function setRecommendedOnly(value: boolean) {
  isRecommendedOnly.value = value
}

function toggleLegacy() {
  closeDetail()
  isLegacyExpanded.value = !isLegacyExpanded.value
}

/**
 * Re-derived on every open rather than once at setup: the picker mounts with
 * the chat input and stays mounted, so a selection made elsewhere would leave
 * setup-time mode state stale.
 */
function getModeFromSelection(): PickerMode {
  const gatewayId = props.selectedGatewayId

  if (gatewayId === null || !enabledGateways.includes(gatewayId)) {
    return { source: 'provider' }
  }

  return { source: 'gateway', gatewayId }
}

/**
 * The gateway branch awaits a tick before `resetHighlight()`: on the first
 * open the list hasn't mounted yet, so its template ref isn't populated
 * until Vue finishes patching the DOM. `focusSearch()` runs fire-and-forget
 * only after the highlight is set, so focus lands once
 * `aria-activedescendant` already names the reopened selection. A panel
 * mounted with `isOpen` already true runs this from setup, so its caller
 * only calls it for each later open.
 */
async function prepareOpen(options: { voice?: boolean } = {}) {
  resetTransientState()
  isVoiceFilter.value = (options.voice ?? props.openInVoice)
    && isVoiceChipVisible.value

  if (isVoiceFilter.value) {
    pickedVoiceKind.value = 'dictation'
  }

  pickerMode.value = isVoiceFilter.value
    ? getVoiceOpenMode()
    : getModeFromSelection()

  if (activeGateway.value) {
    await nextTick()
    gatewayList.value?.resetHighlight()
  } else {
    setHighlight(getInitialHighlight())
  }

  focusSearch()

  if (activeGateway.value) {
    return
  }

  scrollSelectedIntoView()
  await waitForFrame()
  scrollSelectedIntoView()
}

/**
 * Opening shows the selected model, also when it cannot take the highlight
 * because its provider has no key: the highlight then starts at the first
 * model a user can pick, while the list still shows where the current
 * choice is. A selected model that the filters hide falls back to the
 * highlight. The row lands in the middle of the list, clear of the bottom
 * edge fade, and only the list scrolls, never the page or the dialog.
 */
async function scrollSelectedIntoView() {
  await nextTick()

  const element = [selectedProviderModelId.value, highlightedModelId.value]
    .filter((modelId): modelId is string => {
      return !!modelId
    })
    .map((modelId) => {
      return resultsContainer.value?.querySelector<HTMLElement>(
        `[id="model-option-${modelId}"]`,
      )
    })
    .find(Boolean)
  const container = resultsContainer.value

  if (!element || !container) {
    return
  }

  const containerBox = container.getBoundingClientRect()
  const elementBox = element.getBoundingClientRect()

  container.scrollTop += elementBox.top - containerBox.top
    - (containerBox.height - elementBox.height) / 2
}

/**
 * Rows out of view render on touch screens only once they scroll in, so the
 * first scroll to the selected row works from placeholder heights. Scrolling
 * again a frame later lands on the row after the rows near it have rendered.
 */
function waitForFrame(): Promise<void> {
  return new Promise((resolve) => {
    if (typeof requestAnimationFrame !== 'function') {
      resolve()

      return
    }

    requestAnimationFrame(() => {
      resolve()
    })
  })
}

/**
 * The sheet never takes focus into the search: the iOS keyboard would cover
 * most of the list before the user has seen it.
 */
async function focusSearch() {
  await nextTick()

  if (!isDesktop || isSheet.value) {
    return
  }

  search.value?.focus()
}

function switchMode(mode: PickerMode) {
  pickerMode.value = mode
  isGatewayCatalogPending.value = false
  gatewayHighlightedOptionId.value = null
  voiceHighlightedOptionId.value = null
  gatewayProviderGroups.value = []
  activeGatewayProviderPrefix.value = null
  searchQuery.value = ''
  activeCategory.value = null
  isVisionOnly.value = false
  isRecommendedOnly.value = false
  clearCapabilityFilters()
  activeProviderId.value = null
  isFavoritesOnly.value = false
  isLegacyExpanded.value = false
  highlightedModelId.value = null
  closeDetail()

  if (mode.source !== 'provider') {
    return
  }

  setHighlight(getInitialHighlight())
}

/**
 * Opened from the composer's "Choose a model" notice (BES-629): the voice
 * list of the direct providers, or of the first keyed gateway when the user
 * has no direct voice key.
 */
function getVoiceOpenMode(): PickerMode {
  if (hasDirectVoiceKey.value) {
    return { source: 'provider' }
  }

  const gatewayId = gatewayRailItems.value.find((item) => {
    return item.hasKey
  })?.id

  return gatewayId ? { source: 'gateway', gatewayId } : { source: 'provider' }
}

function setProviderMode() {
  switchMode({ source: 'provider' })
}

function toggleGateway(gatewayId: GatewayId) {
  switchMode(
    activeGateway.value?.id === gatewayId
      ? { source: 'provider' }
      : { source: 'gateway', gatewayId },
  )
}

/**
 * A model deprecated after the user picked it still renders in the legacy
 * list, so highlighting it would aim `aria-activedescendant` at an option
 * outside the listbox the search input controls.
 */
function getInitialHighlight(): string | null {
  const selectedId = selectedProviderModelId.value
  const isSelectable = selectableModels.value.some(({ model }) => {
    return model.id === selectedId
  })

  if (isSelectable) {
    return selectedId
  }

  return selectableModels.value[0]?.model.id ?? null
}

function toggleProvider(providerId: string) {
  closeDetail()
  activeProviderId.value = activeProviderId.value === providerId
    ? null
    : providerId
}

function toggleFavoritesOnly() {
  closeDetail()
  isFavoritesOnly.value = !isFavoritesOnly.value
}

function clearFilters() {
  activeCategory.value = null
  isVisionOnly.value = false
  isRecommendedOnly.value = false
  activeCapabilityFilters.value = []
  activeProviderId.value = null
  activeGatewayProviderPrefix.value = null
  isFavoritesOnly.value = false
  searchQuery.value = ''
}

function toggleGatewayProvider(prefix: string) {
  closeDetail()
  activeGatewayProviderPrefix.value
    = activeGatewayProviderPrefix.value === prefix ? null : prefix
}

/**
 * A prefix the narrowed catalog no longer offers — the free filter, the
 * vision filter or a favorites-only view can drop one entirely — would
 * otherwise keep filtering the list down to nothing with no chip left to
 * switch it off.
 */
function onGatewayProviderGroupsChange(groups: GatewayProviderGroup[]) {
  gatewayProviderGroups.value = groups

  const isActiveStillOffered = groups.some((group) => {
    return group.prefix === activeGatewayProviderPrefix.value
  })

  if (isActiveStillOffered) {
    return
  }

  activeGatewayProviderPrefix.value = null
}

function closeDetail() {
  detailModelId.value = null
}

function toggleDetail(modelId: string) {
  detailModelId.value = detailModelId.value === modelId ? null : modelId
}

function selectModel(modelId: string) {
  const entry = allModels.value.find(({ model }) => {
    return model.id === modelId
  })

  if (entry && isModelKeyMissing(entry)) {
    return
  }

  if (entry && googleDataReasonFor({
    providerId: entry.providerId,
    modelId,
  })) {
    return
  }

  emit('select', { modelId, gatewayId: null })
}

function selectGatewayModel(modelId: string) {
  const gateway = activeGateway.value

  if (
    !gateway
    || (gateway.hasKey === false
      && !isFreeChatModel({ gatewayId: gateway.id, modelId }))
  ) {
    return
  }

  if (googleDataReasonFor({ gatewayId: gateway.id, modelId })) {
    return
  }

  emit('select', { modelId, gatewayId: gateway.id })
}

function gatewayGoogleDataReasonFor(modelId: string): string {
  const gateway = activeGateway.value

  return gateway
    ? googleDataReasonFor({ gatewayId: gateway.id, modelId })
    : ''
}

function toggleGatewayFavorite(modelId: string) {
  const gateway = activeGateway.value

  if (!gateway) {
    return
  }

  toggleFavoriteGatewayModel(gateway.id, modelId)
}

function onGatewayHighlight(optionId: string | null) {
  gatewayHighlightedOptionId.value = optionId
}

/**
 * The skeleton rows of a loading gateway catalog start at the top, so the
 * scroll position left by the provider list must not cut them off.
 */
function onGatewayPendingChange(isPending: boolean) {
  isGatewayCatalogPending.value = isPending

  if (isPending && resultsContainer.value) {
    resultsContainer.value.scrollTop = 0
  }
}

async function scrollHighlightedIntoView() {
  await nextTick()

  if (!highlightedModelId.value) {
    return
  }

  const element = resultsContainer.value?.querySelector<HTMLElement>(
    `[id="model-option-${highlightedModelId.value}"]`,
  )

  element?.scrollIntoView?.({ block: 'nearest' })
}

/**
 * Closing the detail keeps the inline detail card from shifting rows out from
 * under the highlight while the user is arrowing through the list.
 */
function setHighlight(modelId: string | null) {
  closeDetail()
  highlightedModelId.value = modelId
  scrollHighlightedIntoView()
}

function highlightFirst() {
  setHighlight(selectableModels.value[0]?.model.id ?? null)
}

function highlightLast() {
  const models = selectableModels.value

  setHighlight(models[models.length - 1]?.model.id ?? null)
}

function moveHighlight(step: number) {
  const models = selectableModels.value

  if (!models.length) {
    return
  }

  const currentIndex = models.findIndex(({ model }) => {
    return model.id === highlightedModelId.value
  })

  const nextIndex = currentIndex === -1
    ? 0
    : (currentIndex + step + models.length) % models.length

  setHighlight(models[nextIndex]?.model.id ?? null)
}

function selectHighlighted() {
  if (!highlightedModelId.value) {
    return
  }

  selectModel(highlightedModelId.value)
}

function moveHighlightInActiveList(step: number) {
  const list = voiceList.value ?? gatewayList.value

  if (list) {
    list.moveHighlight(step)

    return
  }

  moveHighlight(step)
}

function highlightFirstInActiveList() {
  const list = voiceList.value ?? gatewayList.value

  if (list) {
    list.highlightFirst()

    return
  }

  highlightFirst()
}

function highlightLastInActiveList() {
  const list = voiceList.value ?? gatewayList.value

  if (list) {
    list.highlightLast()

    return
  }

  highlightLast()
}

function selectHighlightedInActiveList() {
  const list = voiceList.value ?? gatewayList.value

  if (list) {
    list.selectHighlighted()

    return
  }

  selectHighlighted()
}

function onSearchKeydown(event: KeyboardEvent) {
  if (event.key === 'ArrowDown') {
    event.preventDefault()
    moveHighlightInActiveList(1)

    return
  }

  if (event.key === 'ArrowUp') {
    event.preventDefault()
    moveHighlightInActiveList(-1)

    return
  }

  if (event.key === 'Home') {
    event.preventDefault()
    highlightFirstInActiveList()

    return
  }

  if (event.key === 'End') {
    event.preventDefault()
    highlightLastInActiveList()

    return
  }

  if (event.key === 'Enter') {
    event.preventDefault()
    selectHighlightedInActiveList()
  }
}

if (props.isOpen) {
  prepareOpen()
}

watch(hasFavorites, (value) => {
  if (value) {
    return
  }

  isFavoritesOnly.value = false
})

watch([
  searchTerm,
  activeCategory,
  isVisionOnly,
  isRecommendedOnly,
  activeCapabilityFilters,
  activeProviderId,
  isFavoritesOnly,
], () => {
  closeDetail()

  if (!props.isOpen || activeGateway.value || isVoiceMode.value) {
    return
  }

  highlightedModelId.value = selectableModels.value[0]?.model.id ?? null
})

/**
 * Unwinds one layer of transient state, innermost first. Returns false when
 * there is nothing left, so the caller closes the picker instead.
 */
function handleEscape(): boolean {
  if (detailModelId.value) {
    closeDetail()

    return true
  }

  if (isFilterSectionOpen.value) {
    isFilterSectionOpen.value = false

    return true
  }

  if (searchQuery.value) {
    searchQuery.value = ''

    return true
  }

  return false
}

onKeyStroke('Escape', (event) => {
  if (!props.isOpen || isSheet.value || event.defaultPrevented) {
    return
  }

  if (handleEscape()) {
    return
  }

  emit('close', { restoreFocus: true })
})

defineExpose({
  prepareOpen,
  resetTransientState,
  handleEscape,
})
</script>
