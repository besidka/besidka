<template>
  <div class="js-tools-content flex flex-col gap-0.5">
    <div
      v-if="state.isDeepResearchModel && state.research"
      class="flex items-center gap-2.5 px-2 py-1.5"
      data-testid="tools-deep-research-note"
    >
      <Icon
        name="lucide:telescope"
        size="16"
        class="shrink-0 text-accent"
      />
      <span class="flex flex-col text-sm">
        <span class="leading-tight">Deep research</span>
        <span class="text-xs leading-tight text-base-content/60">
          {{ state.research.costEstimate }} · {{ state.research.timeEstimate }}
        </span>
      </span>
    </div>
    <div
      v-if="state.isDeepResearchModel && state.research"
      class="h-px mx-2 my-1 bg-base-content/10"
      data-testid="tools-menu-divider"
    />
    <ChatInputToolsMenuSection
      v-if="state.memory.excluded !== null"
      id="memory"
      :label="CHAT_MEMORY_USE_LABEL"
      :is-highlighted="highlightedSection === 'memory'"
    >
      <ChatInputToolsMenuToggleRow
        :label="CHAT_MEMORY_USE_LABEL"
        :icon="CHAT_MEMORY_ICON"
        test-id="new-chat-memory-toggle"
        :extra-described-by="isMemoryNoteOpen ? memoryNoteId : undefined"
        :model-value="!state.memory.excluded"
        @update:model-value="emit('update:use-memory', $event)"
      >
        <template #label-extra>
          <ChatInputToolsMenuInfoButton
            label="About memory"
            :is-open="isMemoryNoteOpen"
            :note-id="memoryNoteId"
            data-testid="new-chat-memory-info"
            @toggle="isMemoryNoteOpen = !isMemoryNoteOpen"
          />
        </template>
      </ChatInputToolsMenuToggleRow>
      <ChatInputToolsMenuInfoNote
        v-show="isMemoryNoteOpen"
        :id="memoryNoteId"
        class="mx-2 mt-1 mb-2 ml-8.5"
        data-testid="new-chat-memory-note"
      >
        {{ state.memory.excluded
          ? CHAT_MEMORY_EXCLUSION_HELPER
          : CHAT_MEMORY_USE_HINT }}
      </ChatInputToolsMenuInfoNote>
    </ChatInputToolsMenuSection>
    <ChatInputToolsMenuCodeExecutionSection
      v-if="state.codeExecution?.visible"
      :is-highlighted="highlightedSection === 'code'"
      :is-enabled="state.codeExecution.enabled"
      :is-blocked="state.codeExecution.blocked === true"
      :provider-id="state.codeExecution.providerId"
      @toggle="emit('toggle-code-execution', $event)"
      @open-permissions="emit('open-chat-tool-permissions')"
    />
    <ChatInputToolsMenuSection
      v-if="isImageRowVisible"
      id="image"
      label="Create image"
      :is-highlighted="highlightedSection === 'image'"
    >
      <ChatInputToolsMenuToggleRow
        label="Create image"
        icon="lucide:image-plus"
        :hint="state.image.required
          ? 'Required for this model'
          : 'Describe it in your message'"
        :aria-label="state.image.required
          ? 'Image creation is required for this model'
          : 'Create image'"
        test-id="tools-image-toggle"
        :model-value="state.image.enabled || state.image.required"
        :disabled="state.image.required"
        @update:model-value="emit('toggle-image-generation')"
      />
    </ChatInputToolsMenuSection>
    <ChatInputToolsMenuDeepResearchSection
      v-if="state.customResearch?.visible"
      :is-highlighted="highlightedSection === 'research'"
      :is-enabled="state.customResearch.enabled"
      :blocked-reason="state.customResearch.blockedReason"
      :is-key-missing="state.customResearch.isKeyMissing"
      :preset="state.customResearch.preset"
      :presets="state.customResearch.presets"
      @toggle="emit('toggle-deep-research', $event)"
      @select-preset="emit('select-research-preset', $event)"
    />
    <div
      v-if="hasDividerAfterTopGroup"
      class="h-px mx-2 my-1 bg-base-content/10"
      data-testid="tools-menu-divider"
    />
    <ChatInputToolsMenuSection
      v-if="isReasoningSectionVisible"
      id="reasoning"
      title="Reasoning"
      :icon-component="REASONING_SECTION_ICON_COMPONENT"
      :is-highlighted="highlightedSection === 'reasoning'"
    >
      <ChatInputToolsMenuReasoningSection
        :mode="state.reasoning.mode === 'always-on'
          ? 'always-on'
          : 'configurable'"
        :reasoning="state.reasoning.level"
        :levels="state.reasoning.levels"
        :can-disable="state.reasoning.canDisable"
        :default-level="state.reasoning.defaultLevel"
        @select-level="emit('select-reasoning-level', $event)"
        @save-default="emit('save-default-reasoning-level', $event)"
      />
    </ChatInputToolsMenuSection>
    <div
      v-if="hasDividerBeforeSearch"
      class="h-px mx-2 my-1 bg-base-content/10"
      data-testid="tools-menu-divider"
    />
    <ChatInputToolsMenuWebSearchSection
      v-if="state.webSearch.visible"
      :is-highlighted="highlightedSection === 'search'"
      :selected="state.webSearch.selected"
      :options="state.webSearch.options"
      :is-tool-calling-supported="state.webSearch.isToolCallingSupported"
      :exa-search-level="state.webSearch.exaSearchLevel"
      :is-auto-available="state.webSearch.isAutoAvailable"
      :is-auto-preferred="state.webSearch.isAutoPreferred"
      :model-id="state.webSearch.modelId"
      :billing-provider-id="state.webSearch.billingProviderId"
      @select-provider="emit('select-web-search-provider', $event)"
      @select-exa-search-level="emit('select-exa-search-level', $event)"
      @toggle-auto="emit('toggle-auto-web-search', $event)"
    />
    <div
      v-if="hasDividerBeforeAdd"
      class="h-px mx-2 my-1 bg-base-content/10"
      data-testid="tools-menu-divider"
    />
    <div
      v-if="freeModelNote"
      class="flex items-start gap-2.5 px-2 py-1.5"
      data-testid="tools-free-model-note"
    >
      <Icon
        name="lucide:gift"
        size="16"
        class="mt-0.5 shrink-0 text-accent"
      />
      <span class="flex min-w-0 flex-col text-sm">
        <span class="leading-tight">Free model</span>
        <span class="text-xs leading-tight text-base-content/60">
          {{ freeModelNote }}
        </span>
      </span>
    </div>
    <div
      v-if="freeModelNote"
      class="h-px mx-2 my-1 bg-base-content/10"
      data-testid="tools-menu-divider"
    />
    <ChatInputToolsMenuSection
      v-if="isAddSectionVisible"
      id="add"
      title="Add"
      icon="lucide:plus"
      :is-highlighted="highlightedSection === 'add'"
    >
      <ChatInputToolsMenuActionRow
        v-if="state.files.visible"
        label="Attach files"
        hint="Upload or pick from your files"
        icon="lucide:paperclip"
        :badge="state.files.count || undefined"
        data-testid="tools-action-attach"
        @click="emit('open-files-upload')"
      />
      <ChatInputToolsMenuActionRowWithInfo
        v-if="state.files.visible && state.googleDrive?.visible"
        :label="GOOGLE_DRIVE_BRAND_NAME"
        :hint="GOOGLE_DRIVE_COPY_LABEL"
        :icon="GOOGLE_DRIVE_ICON"
        :badge="state.googleDrive.importing || undefined"
        :is-pending="state.googleDrive.checking"
        :info-label="GOOGLE_DRIVE_TOOLS_INFO_LABEL"
        test-id="tools-action-google-drive"
        @click="emit('open-google-drive')"
      >
        {{ GOOGLE_DRIVE_TOOLS_HINT }}
      </ChatInputToolsMenuActionRowWithInfo>
      <ChatInputToolsMenuActionRow
        v-if="state.files.visible && state.artifacts.visible"
        label="Add artifact"
        hint="Artifacts from your chats"
        icon="lucide:app-window"
        :badge="state.artifacts.attached.length || undefined"
        data-testid="tools-action-artifacts"
        @click="emit('open-artifact-picker')"
      />
      <ChatInputToolsMenuActionRow
        v-if="state.skills?.visible"
        label="Add skill"
        hint="Skills you made or imported"
        icon="lucide:sparkles"
        :badge="state.skills.selected ? 1 : undefined"
        data-testid="tools-action-skills"
        @click="emit('open-skills-picker')"
      />
      <ChatInputToolsMenuActionRow
        v-if="state.connectors?.visible"
        label="Connectors"
        hint="Let the model use your tools"
        icon="lucide:cable"
        :badge="connectorsBadge"
        data-testid="tools-action-connectors"
        @click="emit('open-connectors-picker')"
      />
      <ChatInputToolsMenuActionRow
        v-if="state.project.visible"
        :label="state.isNewChat ? 'Project' : 'Move to project'"
        icon="lucide:folder"
        :value="state.project.context?.name ?? 'None'"
        has-chevron
        data-testid="tools-project"
        @click="emit('open-project-picker')"
      />
    </ChatInputToolsMenuSection>
  </div>
</template>

<script setup lang="ts">
import type { ResearchPreset } from '#shared/types/research-custom.d'
import type { ReasoningLevel } from '#shared/types/reasoning.d'
import type { ExaSearchLevel } from '#shared/utils/exa-search-level'
import {
  GOOGLE_DRIVE_TOOLS_HINT,
  GOOGLE_DRIVE_TOOLS_INFO_LABEL,
} from '#shared/utils/google-drive-tools'
import { GOOGLE_DRIVE_ICON } from '#shared/utils/google-brand-icons'
import {
  GOOGLE_DRIVE_BRAND_NAME,
  GOOGLE_DRIVE_COPY_LABEL,
} from '#shared/utils/google-drive'
import type {
  ChatInputToolsState,
  ToolsSection,
} from '~/types/chat-input-tools'
import type { WebSearchSelection } from '~/types/web-search'

const props = defineProps<{
  state: ChatInputToolsState
  highlightedSection?: ToolsSection | null
}>()

const emit = defineEmits<{
  'select-web-search-provider': [value: WebSearchSelection]
  'select-exa-search-level': [level: ExaSearchLevel]
  'toggle-auto-web-search': [isOn: boolean]
  'toggle-image-generation': []
  'toggle-code-execution': [isOn: boolean]
  'toggle-deep-research': [isOn: boolean]
  'select-research-preset': [preset: ResearchPreset]
  'open-chat-tool-permissions': []
  'select-reasoning-level': [level: ReasoningLevel]
  'save-default-reasoning-level': [level: ReasoningLevel]
  'open-project-picker': []
  'open-files-upload': []
  'open-artifact-picker': []
  'open-google-drive': []
  'open-skills-picker': []
  'open-connectors-picker': []
  'update:use-memory': [value: boolean]
}>()

provideRevealGuardRoot()

const { getKeyAdder } = useKeyAccess()

const freeModelNote = computed<string | null>(() => {
  const missing = props.state.missingWithFreeModel ?? []

  if (missing.length === 0) {
    return null
  }

  const list = new Intl.ListFormat('en-US', { type: 'conjunction' })
    .format(missing)
  const advice = getKeyAdder(props.state.webSearch.billingProviderId) === 'own'
    ? 'Add your own key for this provider to use them.'
    : 'Choose another model to use them.'

  return `It works without ${list}. ${advice}`
})

const memoryNoteId = useId()
const isMemoryNoteOpen = shallowRef<boolean>(false)

const isReasoningSectionVisible = computed<boolean>(() => {
  return props.state.reasoning.visible
    && props.state.reasoning.mode !== 'none'
})

const connectorsBadge = computed<number | undefined>(() => {
  return countSelectedConnectors(props.state.connectors) || undefined
})

const isAddSectionVisible = computed<boolean>(() => {
  return props.state.files.visible
    || props.state.googleDrive?.visible === true
    || props.state.skills?.visible === true
    || props.state.connectors?.visible === true
    || props.state.project.visible
})

const hasDividerAfterTopGroup = computed<boolean>(() => {
  return hasTopGroup.value && (
    isReasoningSectionVisible.value
    || props.state.webSearch.visible
    || isAddSectionVisible.value
  )
})

const hasDividerBeforeSearch = computed<boolean>(() => {
  return isReasoningSectionVisible.value && props.state.webSearch.visible
})

const hasDividerBeforeAdd = computed<boolean>(() => {
  return isAddSectionVisible.value && (
    isReasoningSectionVisible.value
    || props.state.webSearch.visible
  )
})

const isImageRowVisible = computed<boolean>(() => {
  return props.state.image.supported
    && !props.state.isDeepResearchModel
    && !props.state.customResearch?.enabled
})

const isCodeExecutionRowVisible = computed<boolean>(() => {
  return props.state.codeExecution?.visible === true
})

const hasTopGroup = computed<boolean>(() => {
  return isImageRowVisible.value
    || isCodeExecutionRowVisible.value
    || props.state.customResearch?.visible === true
    || props.state.memory.excluded !== null
})
</script>
