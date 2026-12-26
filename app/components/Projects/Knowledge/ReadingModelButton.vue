<template>
  <div class="flex min-w-0 items-center gap-2">
    <span class="text-sm">Model</span>
    <button
      type="button"
      class="btn btn-ghost btn-sm hitslop min-w-0 gap-2"
      :aria-label="`Model that reads the file: ${model.name}`"
      :disabled="disabled"
      data-testid="knowledge-reading-model"
      @click="openPicker"
    >
      <ProviderIcon
        v-if="model.iconProviderId"
        :provider-id="model.iconProviderId"
        class="!size-4 shrink-0"
      />
      <span class="max-w-48 truncate">{{ model.name }}</span>
      <Icon
        name="lucide:chevron-down"
        size="16"
        class="shrink-0"
      />
    </button>
    <ChatInputModelsTriggerPickerModal
      ref="picker"
      heading="Read with a model"
      :selected-model-id="model.modelId"
      :selected-gateway-id="model.gatewayId"
      :filter-model="isKnowledgeReadingModelSelectable"
      :filter-gateway-model="isKnowledgeReadingGatewayModelSelectable"
      @select="onSelect"
    />
  </div>
</template>

<script setup lang="ts">
import type { GatewayId } from '#shared/types/gateways.d'
import type { ModelSelection } from '#shared/types/model-selection.d'
import type { KnowledgeReadingModel } from '~/types/knowledge-ui.d'

defineProps<{
  model: KnowledgeReadingModel
  disabled?: boolean
}>()

const emit = defineEmits<{
  select: [selection: ModelSelection]
}>()

const picker = useTemplateRef<{ open: () => Promise<void> }>('picker')

async function openPicker() {
  await picker.value?.open()
}

function onSelect(picked: { modelId: string, gatewayId: GatewayId | null }) {
  const { modelId, gatewayId } = picked

  emit('select', gatewayId === null
    ? { source: 'provider', modelId }
    : { source: 'gateway', gatewayId, modelId })
}
</script>
