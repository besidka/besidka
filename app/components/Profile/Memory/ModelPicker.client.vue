<template>
  <div class="contents">
    <fieldset class="grid gap-3">
      <legend class="mb-2 text-sm font-bold">{{ label }}</legend>
      <div class="rounded-box border border-base-content/15 divide-y divide-base-content/10">
        <label class="flex items-start gap-3 p-3 cursor-pointer">
          <input
            type="radio"
            class="radio radio-sm mt-1"
            :name="groupName"
            :checked="!hasSpecificModel"
            data-testid="memory-model-same-as-chat"
            @change="selectSameAsChat"
          >
          <span class="grid gap-1">
            <span class="font-bold">Same as chat</span>
            <span class="text-sm text-base-content/70">
              Uses whichever model you're chatting with.
            </span>
          </span>
        </label>
        <div class="flex flex-wrap items-center gap-3 p-3">
          <label class="flex items-center gap-3 cursor-pointer">
            <input
              type="radio"
              class="radio radio-sm"
              :name="groupName"
              :checked="hasSpecificModel"
              data-testid="memory-model-specific"
              @change="selectSpecificModel"
            >
            <span class="font-bold">A specific model</span>
          </label>
          <button
            v-if="modelValue"
            type="button"
            class="btn btn-ghost btn-sm gap-2"
            :aria-label="`${label}: ${triggerName}`"
            data-testid="memory-model-trigger"
            @click="openModal"
          >
            <ProviderIcon
              v-if="triggerIconProviderId"
              :provider-id="triggerIconProviderId"
              class="!size-4 shrink-0"
            />
            <span class="truncate max-w-48">{{ triggerName }}</span>
            <Icon
              name="lucide:chevron-down"
              size="16"
              class="shrink-0"
            />
          </button>
        </div>
      </div>
    </fieldset>
    <ChatInputModelsTriggerPickerModal
      ref="modal"
      :heading="label"
      :selected-model-id="modelValue?.model ?? null"
      :selected-gateway-id="modelValue?.gateway ?? null"
      :filter-model="isMemoryModelSelectable"
      :filter-gateway-model="isMemoryGatewayModelSelectable"
      :recommended-model-ids="recommendedModelIds"
      recommended-filter
      @select="onModelSelected"
      @closed="isChoosingModel = false"
    />
  </div>
</template>

<script setup lang="ts">
import type { GatewayId } from '#shared/types/gateways.d'

interface ModelChoice {
  model: string
  gateway: GatewayId | null
}

defineProps<{
  label: string
  recommendedModelIds: string[]
}>()

const modelValue = defineModel<ModelChoice | null>({ required: true })

const groupName = `memory-model-${useId()}`
const modal = useTemplateRef<{ open: () => Promise<void> }>('modal')
const gatewayCatalogCache = useGatewayCatalogCache()

const isChoosingModel = shallowRef<boolean>(false)

const hasSpecificModel = computed<boolean>(() => {
  return !!modelValue.value || isChoosingModel.value
})

const triggerName = computed<string>(() => {
  const choice = modelValue.value

  if (!choice) {
    return ''
  }

  if (!choice.gateway) {
    return getModelName(choice.model)
  }

  const gatewayModels = gatewayCatalogCache.value[choice.gateway] ?? []
  const gatewayModel = gatewayModels.find((candidate) => {
    return candidate.id === choice.model
  })

  return gatewayModel?.name || choice.model
})

const triggerIconProviderId = computed<string | null>(() => {
  const choice = modelValue.value

  if (!choice) {
    return null
  }

  if (choice.gateway) {
    return choice.gateway
  }

  return getModel(choice.model).provider?.id ?? null
})

async function openModal() {
  await modal.value?.open()
}

function selectSameAsChat() {
  isChoosingModel.value = false
  modelValue.value = null
}

async function selectSpecificModel() {
  if (modelValue.value) {
    return
  }

  isChoosingModel.value = true

  await openModal()
}

function onModelSelected(selection: {
  modelId: string
  gatewayId: GatewayId | null
}) {
  modelValue.value = {
    model: selection.modelId,
    gateway: selection.gatewayId,
  }
}
</script>
