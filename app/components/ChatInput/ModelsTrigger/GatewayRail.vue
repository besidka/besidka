<template>
  <div
    data-testid="models-picker-gateway-rail"
    class="shrink-0 flex items-center gap-2 px-2 border-t border-base-content/10 bg-base-200/40"
    :class="layout === 'sheet'
      ? 'pt-1.5 pb-[var(--models-sheet-bottom-padding,0.375rem)]'
      : 'py-3 rounded-b-2xl'
    "
  >
    <button
      v-if="showVoice"
      type="button"
      data-testid="models-picker-voice-chip"
      class="btn hitslop shrink-0 gap-1.5 rounded-full"
      :class="[
        layout === 'sheet' ? 'btn-sm' : 'btn-xs',
        isVoiceActive ? 'btn-accent' : 'btn-ghost'
      ]"
      :aria-pressed="isVoiceActive"
      :aria-label="isVoiceActive
        ? 'Show chat models instead of voice models'
        : 'Show voice models'"
      @click="emit('toggleVoice')"
    >
      <Icon
        name="lucide:mic"
        size="14"
        class="shrink-0"
      />
      Voice
    </button>
    <div
      v-if="showVoice && gateways.length"
      data-testid="models-picker-voice-divider"
      class="shrink-0 w-px h-5 bg-base-content/10"
      aria-hidden="true"
    />
    <span
      v-if="gateways.length"
      data-testid="models-picker-gateway-rail-label"
      class="shrink-0 px-1 text-[0.65rem] font-semibold uppercase tracking-wide opacity-50"
    >
      Gateways
    </span>
    <div
      ref="scroller"
      data-testid="models-picker-gateway-rail-scroll"
      class="grow min-w-0 flex items-center gap-1 overflow-x-auto"
      :class="layout === 'sheet'
        ? 'no-scrollbar -my-1.5 py-1.5'
        : 'pointer-coarse:-my-2.5 pointer-coarse:py-2.5'
      "
      :style="scrollerFadeStyle"
    >
      <button
        v-for="gateway in gateways"
        :key="gateway.id"
        type="button"
        :data-testid="`models-picker-gateway-${gateway.id}`"
        class="btn hitslop shrink-0 gap-1.5 rounded-full"
        :class="[
          layout === 'sheet' ? 'btn-sm' : 'btn-xs',
          activeGatewayId === gateway.id ? 'btn-accent' : 'btn-ghost'
        ]"
        :aria-pressed="activeGatewayId === gateway.id"
        :aria-label="getGatewayLabel(gateway)"
        @click="emit('toggleGateway', gateway.id)"
      >
        <ProviderIcon
          :provider-id="gateway.id"
          :label="gateway.label"
          class="!size-3.5 shrink-0"
          :class="{ 'opacity-60': isDimmed(gateway) }"
        />
        <span
          class="truncate"
          :class="{ 'opacity-60': isDimmed(gateway) }"
        >
          {{ gateway.label }}
        </span>
        <Icon
          v-if="gateway.hasFreeModels"
          :data-testid="`models-picker-gateway-${gateway.id}-free`"
          name="lucide:banknote-x"
          size="11"
          class="shrink-0"
          :class="activeGatewayId === gateway.id
            ? 'text-current'
            : gateway.isFreeUseOver ? 'text-warning' : 'text-success'
          "
        />
        <Icon
          v-else-if="gateway.hasKey === false"
          :data-testid="`models-picker-gateway-${gateway.id}-keyless`"
          name="lucide:key-round"
          size="11"
          class="shrink-0"
          :class="activeGatewayId === gateway.id
            ? 'text-current'
            : 'text-warning'
          "
        />
        <span
          v-if="isPending && activeGatewayId === gateway.id"
          data-testid="models-picker-gateway-pending"
          class="loading loading-spinner loading-xs shrink-0"
        />
      </button>
    </div>
  </div>
</template>

<script setup lang="ts">
import type { GatewayId } from '#shared/types/gateways.d'
import type { PickerLayout } from '~/types/models-picker'

interface GatewayRailItem {
  id: GatewayId
  label: string
  hasKey?: boolean
  /** Without a key, but the site pays for some of its models. */
  hasFreeModels?: boolean
  /** The limit of today is reached for all of them. */
  isFreeUseOver?: boolean
}

const props = withDefaults(defineProps<{
  gateways: GatewayRailItem[]
  activeGatewayId: GatewayId | null
  isPending: boolean
  layout?: PickerLayout
  showVoice?: boolean
  isVoiceActive?: boolean
}>(), {
  layout: 'popover',
  showVoice: false,
  isVoiceActive: false,
})

const emit = defineEmits<{
  toggleGateway: [gatewayId: GatewayId]
  toggleVoice: []
}>()

const scroller = useTemplateRef<HTMLDivElement>('scroller')
const { fadeStyle: scrollerFadeStyle } = useScrollEdgeFade(scroller, 'x')

function isDimmed(gateway: GatewayRailItem): boolean {
  return gateway.hasKey === false
    && !gateway.hasFreeModels
    && props.activeGatewayId !== gateway.id
}

function getGatewayLabel(gateway: GatewayRailItem): string {
  if (gateway.hasKey === false && !gateway.hasFreeModels) {
    return `Browse ${gateway.label} models — API key required`
  }

  if (props.activeGatewayId === gateway.id) {
    return `Leave ${gateway.label} and show provider models`
  }

  return gateway.hasFreeModels
    ? `Browse the free ${gateway.label} models`
    : `Browse ${gateway.label} models`
}
</script>
