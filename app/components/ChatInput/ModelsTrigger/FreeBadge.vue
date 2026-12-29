<template>
  <span
    v-tooltip:bottom="tip"
    data-testid="model-free-use"
    class="badge badge-xs badge-soft shrink-0 gap-1 font-semibold max-xs:ml-5"
    :class="use.isUsedUp ? 'badge-warning' : 'badge-success'"
    data-tooltip-soft
    :data-tooltip-tone="use.isUsedUp ? 'warning' : 'success'"
  >
    <Icon
      name="lucide:banknote-x"
      size="10"
    />
    {{ use.isUsedUp ? 'Used up today' : 'Free' }}
    <span class="sr-only">{{ tip }}</span>
  </span>
</template>

<script setup lang="ts">
import type { FreeUse } from '~/types/free-models'

const props = defineProps<{ use: FreeUse }>()

const tip = computed<string>(() => describeFreeUse(props.use))
</script>
