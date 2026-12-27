<template>
  <ChatInputToolsMenuSection
    id="research"
    :label="DEEP_RESEARCH_LABEL"
    :is-highlighted="isHighlighted"
  >
    <ChatInputToolsMenuToggleRow
      :label="DEEP_RESEARCH_LABEL"
      :icon="DEEP_RESEARCH_ICON"
      :hint="hint"
      hint-test-id="tools-research-hint"
      :aria-label="DEEP_RESEARCH_LABEL"
      test-id="tools-research-toggle"
      :model-value="!blockedReason && isEnabled"
      :disabled="!!blockedReason"
      @update:model-value="emit('toggle', $event)"
    />
    <NuxtLink
      v-if="isKeyMissing && keysPath"
      :to="keysPath"
      class="flex items-center gap-2 min-h-9 pointer-coarse:min-h-12 px-2 rounded-box text-xs text-warning hover:underline hover:bg-base-200 focus-visible:outline-2 focus-visible:-outline-offset-2 focus-visible:outline-accent"
      data-testid="tools-research-add-key"
    >
      <ProviderIcon
        provider-id="exa"
        class="!size-3.5"
      />
      <span class="grow">Add an Exa key</span>
      <Icon
        name="lucide:arrow-right"
        size="14"
        class="shrink-0"
      />
    </NuxtLink>
    <ChatInputToolsMenuReveal
      :is-open="!blockedReason && isEnabled"
      data-testid="tools-research-sources-reveal"
    >
      <div class="px-2 pt-1 pb-1.5">
        <ChatInputToolsMenuSegmented
          :name="`${groupId}-preset`"
          legend="Sources"
          :options="presets"
          :model-value="preset"
          @update:model-value="emit('select-preset', $event)"
        />
      </div>
    </ChatInputToolsMenuReveal>
  </ChatInputToolsMenuSection>
</template>

<script setup lang="ts">
import type { ResearchPreset } from '#shared/types/research-custom.d'
import type { SegmentedOption } from '~/types/chat-input-tools'
import {
  DEEP_RESEARCH_ICON,
  DEEP_RESEARCH_LABEL,
} from '~/utils/deep-research'

const props = defineProps<{
  isEnabled: boolean
  /** Why the switch cannot be turned on, or an empty string. */
  blockedReason: string
  isKeyMissing: boolean
  preset: ResearchPreset
  presets: SegmentedOption<ResearchPreset>[]
  isHighlighted?: boolean
}>()

const emit = defineEmits<{
  'toggle': [isOn: boolean]
  'select-preset': [preset: ResearchPreset]
}>()

const groupId = useId()
const { getKeysPath } = useKeyAccess()

const keysPath = computed<string | null>(() => getKeysPath({ tab: 'search' }))

const hint = computed<string>(() => {
  return props.blockedReason || 'You see the price before it starts'
})
</script>
