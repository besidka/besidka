<template>
  <span
    v-if="tool.readOnly"
    v-tooltip="'As reported by the server'"
    class="badge badge-soft badge-success badge-sm"
  >
    Read-only
  </span>
  <span
    v-else
    class="badge badge-soft badge-warning badge-sm"
  >
    Changes data
  </span>
  <span
    v-if="tool.alwaysAsk"
    v-tooltip="'Deletes or shares data. Asks until you choose Always allow'"
    class="badge badge-soft badge-error badge-sm"
  >
    Deletes or shares
  </span>
</template>

<script setup lang="ts">
import type { ConnectorReviewTool } from '#shared/types/connectors.d'

defineProps<{
  tool: Pick<ConnectorReviewTool, 'readOnly' | 'alwaysAsk'>
}>()
</script>
