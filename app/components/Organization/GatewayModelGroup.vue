<template>
  <OrganizationModelGroup
    v-model:open="isOpen"
    :group-id="gatewayId"
    :label="label"
    :options="options"
    :chosen="chosen"
    :search="search"
    :disabled="disabled"
    :note="note"
    @choose="(keys, isChosen) => emit('choose', keys, isChosen)"
  >
    <template
      v-if="!models && hasKey"
      #status
    >
      <div
        v-if="status !== 'error'"
        class="p-3"
      >
        <div class="skeleton skeleton--default h-12 w-full" />
      </div>
      <OrganizationLoadError
        v-else
        class="p-3"
        :message="`The models of ${label} did not load.`"
        @retry="refresh()"
      />
    </template>
  </OrganizationModelGroup>
</template>
<script setup lang="ts">
import type { GatewayId } from '#shared/types/gateways.d'
import type { OrganizationModelOption } from '~/types/organization-models'
import {
  readAllowedModelKey,
  toAllowedModelKey,
} from '#shared/utils/allowed-models'
import { resolveGatewayPriceTier } from '#shared/utils/gateway-pricing'
import { providerMeta } from '#shared/utils/provider-meta'
import { SPACE_HEADER } from '#shared/utils/spaces'

const props = defineProps<{
  gatewayId: GatewayId
  organizationId: string
  hasKey: boolean
  chosen: ReadonlySet<string>
  search: string
  disabled?: boolean
}>()

const emit = defineEmits<{
  choose: [keys: string[], isChosen: boolean]
}>()

const isOpen = shallowRef<boolean>(false)

const label = computed<string>(() => {
  return providerMeta[props.gatewayId]?.label ?? props.gatewayId
})

const note = computed<string | undefined>(() => {
  return props.hasKey
    ? undefined
    : 'The organization has no key for it, so these models do not work now.'
})

/**
 * The request names the organization of the page, because its key opens the
 * list, and the person may work in another space.
 */
const { data, status, execute, refresh } = useLazyFetch(
  `/api/v1/gateways/${props.gatewayId}/models` as const,
  {
    key: `organization-gateway:${props.organizationId}:${props.gatewayId}`,
    headers: { [SPACE_HEADER]: props.organizationId },
    immediate: false,
    server: false,
  },
)

const models = computed(() => data.value?.models ?? null)

watch(() => isOpen.value || Boolean(props.search), async (isShown) => {
  if (isShown && props.hasKey && !models.value) {
    await execute()
  }
}, { immediate: true })

/** With the chosen models that the gateway no longer lists. */
const options = computed<OrganizationModelOption[]>(() => {
  const listed = (models.value ?? []).map((model) => {
    return {
      key: toAllowedModelKey({
        gatewayId: props.gatewayId,
        modelId: model.id,
      }),
      name: model.name,
      priceTier: resolveGatewayPriceTier(model),
    }
  })
  const listedKeys = new Set(listed.map(({ key }) => key))
  const others = [...props.chosen].flatMap((key) => {
    const { gatewayId, modelId } = readAllowedModelKey(key)

    return gatewayId === props.gatewayId && !listedKeys.has(key)
      ? { key, name: modelId, priceTier: null }
      : []
  })

  return [...others, ...listed]
})
</script>
