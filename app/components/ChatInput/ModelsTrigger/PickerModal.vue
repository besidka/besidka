<template>
  <Teleport to="body">
    <dialog
      ref="modal"
      data-testid="model-picker-modal"
      class="modal modal-bottom sm:modal-middle"
      :aria-labelledby="headingId"
      @cancel.prevent
      @close="onClosed"
    >
      <div class="modal-box max-w-2xl max-h-[80vh] flex flex-col">
        <div class="mb-4 flex shrink-0 items-center justify-between gap-2">
          <h3
            :id="headingId"
            class="text-xl font-bold"
          >
            {{ heading }}
          </h3>
          <form method="dialog">
            <button
              class="btn btn-sm btn-circle btn-ghost hitslop"
              aria-label="Close"
              data-testid="model-picker-modal-close"
            >
              <Icon name="lucide:x" size="16" />
            </button>
          </form>
        </div>
        <div class="relative flex-1 min-h-0 overflow-hidden">
          <ChatInputModelsTriggerPanel
            v-if="hasBeenOpened"
            ref="panel"
            :is-open="isOpen"
            :selected-model-id="selectedModelId"
            :selected-gateway-id="selectedGatewayId"
            :filter-model="filterModel"
            :filter-gateway-model="filterGatewayModel"
            :recommended-model-ids="recommendedModelIds"
            :recommended-filter="recommendedFilter"
            :is-catalog-only="isCatalogOnly"
            class="!shadow-none"
            @select="onSelect"
            @close="close"
          />
        </div>
      </div>
      <form
        method="dialog"
        class="modal-backdrop"
      >
        <button>Close</button>
      </form>
    </dialog>
  </Teleport>
</template>

<script setup lang="ts">
import type { GatewayId, GatewayModel } from '#shared/types/gateways.d'
import type { Model } from '#shared/types/providers.d'

interface PickedModel {
  modelId: string
  gatewayId: GatewayId | null
}

defineProps<{
  heading: string
  selectedModelId: string | null
  selectedGatewayId: GatewayId | null
  filterModel: (model: Model) => boolean
  filterGatewayModel?: (model: GatewayModel) => boolean
  recommendedModelIds?: string[]
  recommendedFilter?: boolean
  isCatalogOnly?: boolean
}>()

const emit = defineEmits<{
  select: [selection: PickedModel]
  closed: []
}>()

const headingId = useId()
const modal = useTemplateRef<HTMLDialogElement>('modal')
const panel = useTemplateRef<{ prepareOpen: () => void | Promise<void> }>(
  'panel',
)

const hasBeenOpened = shallowRef<boolean>(false)
const isOpen = shallowRef<boolean>(false)

async function open() {
  if (!modal.value || modal.value.open) {
    return
  }

  hasBeenOpened.value = true
  isOpen.value = true

  await nextTick()

  modal.value.showModal()

  await nextTick()

  await panel.value?.prepareOpen()
}

function close() {
  if (modal.value?.open) {
    modal.value.close()
  }
}

function onClosed() {
  if (modal.value?.open) {
    return
  }

  isOpen.value = false
  emit('closed')
}

function onSelect(selection: PickedModel) {
  emit('select', selection)
  close()
}

defineExpose({ open })
</script>
