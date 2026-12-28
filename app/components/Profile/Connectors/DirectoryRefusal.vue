<template>
  <p
    v-if="text"
    class="flex items-center gap-1 text-base-content/70"
    data-testid="connector-directory-refusal"
  >
    <Icon
      :name="action === 'blocked' ? 'lucide:ban' : 'lucide:info'"
      size="14"
      class="shrink-0"
      aria-hidden="true"
    />
    {{ text }}
  </p>
</template>

<script setup lang="ts">
import type { ConnectorDirectoryItem } from '#shared/types/connectors.d'
import { getConnectorRefusalText } from '#shared/utils/organization-connectors'

const props = defineProps<{
  item: ConnectorDirectoryItem
  action: DirectoryAction | null
}>()

const { organization } = useConnectorsPage()

const text = computed<string>(() => {
  if (props.action === 'blocked') {
    return 'Blocked by your organization'
  }

  const refusal = props.item.organization?.refusal

  return props.action === 'refused' && refusal
    ? getConnectorRefusalText(
      refusal,
      organization.value?.organizationName ?? 'your organization',
    )
    : ''
})
</script>
